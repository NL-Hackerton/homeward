"""Checkpoint to ONNX. usage: export.py CHECKPOINT.pt DATA_DIR OUT_DIR
Writes reader.json, float/reader.onnx (32 bit) and reader.onnx (8 bit weights, dynamic activations)."""
import json, sys
from pathlib import Path
import numpy as np
import onnx, torch
from onnx import TensorProto, helper, numpy_helper
from onnxruntime.quantization import QuantType, quantize_dynamic
from onnxruntime.quantization.shape_inference import quant_pre_process
from model import Reader
sys.path.insert(0, str(Path(__file__).parent / "data"))
from generate import CATEGORIES, INTENTS, LABELS

ck, data, out = torch.load(sys.argv[1], map_location="cpu"), Path(sys.argv[2]), Path(sys.argv[3])
(out / "float").mkdir(parents=True, exist_ok=True)
v = json.load(open(data / "vocab.json"))
meta = json.dumps({"intents": INTENTS, "categories": CATEGORIES, "labels": list(LABELS.values()), **v}, ensure_ascii=False, separators=(",", ":"))
for d in (out, out / "float"): (d / "reader.json").write_text(meta)
m = Reader(len(v["pieces"]), len(ck["layers"])); m.load_state_dict({k: t.float() for k, t in ck["state"].items()}); m.eval()
flt = out / "float" / "reader.onnx"
torch.onnx.export(m, (torch.randint(4, 1000, (1, 24)),), str(flt), input_names=["ids"], output_names=["tags", "intent", "category"],
                  dynamic_shapes={"ids": {1: torch.export.Dim("n", min=2, max=256)}}, opset_version=18, dynamo=True, external_data=False)
pre = out / "pre.onnx"
quant_pre_process(str(flt), str(pre), skip_symbolic_shape=True)
quantize_dynamic(str(pre), str(out / "reader.onnx"), op_types_to_quantize=["MatMul", "Gemm"], per_channel=True, weight_type=QuantType.QInt8)
pre.unlink()

# The word table gets one scale per row, which keeps rare and frequent pieces equally precise.
g = onnx.load(out / "reader.onnx"); graph = g.graph
table = next(t for t in graph.initializer if list(t.dims) == [len(v["pieces"]), 384])
node = next(n for n in graph.node if n.op_type == "Gather" and n.input[0] == table.name)
w = numpy_helper.to_array(table).astype(np.float32); scale = np.abs(w).max(1, keepdims=True) / 127 + 1e-12
new = [numpy_helper.from_array(np.round(w / scale).astype(np.int8), "word_int8"), numpy_helper.from_array(scale.astype(np.float32), "word_scale")]
at = list(graph.node).index(node); ids, result = node.input[1], node.output[0]
graph.node.remove(node); graph.initializer.remove(table); graph.initializer.extend(new)
for i, n in enumerate([helper.make_node("Gather", ["word_int8", ids], ["word_q"], axis=0), helper.make_node("Cast", ["word_q"], ["word_f"], to=TensorProto.FLOAT),
                       helper.make_node("Gather", ["word_scale", ids], ["word_s"], axis=0), helper.make_node("Mul", ["word_f", "word_s"], [result])]): graph.node.insert(at + i, n)
del graph.value_info[:]
onnx.checker.check_model(g); onnx.save(g, out / "reader.onnx")
print({n.op_type for n in onnx.load(out / "reader.onnx").graph.node})
for f in (flt, out / "reader.onnx", out / "reader.json"): print(f, f.stat().st_size)
