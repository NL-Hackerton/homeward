"""BERT encoder with a token head and two sentence heads. Parameter names follow the original checkpoint."""
import math
import numpy as np
import torch
from torch import nn

TAGS, INTENT, CATEGORY = 15, 6, 7

class Layer(nn.Module):
    def __init__(self, d=384, h=12, f=1536, p=0.1):
        super().__init__()
        self.h, self.p = h, p
        self.q, self.k, self.v, self.o = (nn.Linear(d, d) for _ in range(4))
        self.n1, self.n2 = nn.LayerNorm(d, 1e-12), nn.LayerNorm(d, 1e-12)
        self.up, self.down = nn.Linear(d, f), nn.Linear(f, d)
        self.drop = nn.Dropout(p)

    def forward(self, x, mask=None):
        d = x.shape[-1]; s = d // self.h
        split = lambda t: t.reshape(x.shape[0], -1, self.h, s).transpose(1, 2)
        q, k, v = split(self.q(x)), split(self.k(x)), split(self.v(x))
        if self.training: a = nn.functional.scaled_dot_product_attention(q, k, v, mask, self.p)
        else:
            w = q @ k.transpose(2, 3) / math.sqrt(s)
            if mask is not None: w = w.masked_fill(~mask, -1e4)
            a = w.softmax(-1) @ v
        x = self.n1(x + self.drop(self.o(a.transpose(1, 2).reshape(x.shape[0], -1, d))))
        return self.n2(x + self.drop(self.down(nn.functional.gelu(self.up(x)))))

class Reader(nn.Module):
    def __init__(self, vocab, layers, positions=256, d=384, p=0.1):
        super().__init__()
        self.word, self.pos = nn.Embedding(vocab, d), nn.Parameter(torch.zeros(positions, d))
        self.norm, self.drop = nn.LayerNorm(d, 1e-12), nn.Dropout(p)
        self.layers = nn.ModuleList(Layer(d, p=p) for _ in range(layers))
        self.tag, self.intent, self.category = nn.Linear(d, TAGS), nn.Linear(2 * d, INTENT), nn.Linear(2 * d, CATEGORY)

    def forward(self, ids, keep=None):
        x = self.drop(self.norm(self.word(ids) + self.pos[: ids.shape[1]]))
        mask = None if keep is None else keep[:, None, None, :]
        for l in self.layers: x = l(x, mask)
        if keep is None: mean = x.mean(1)
        else: mean = (x * keep[..., None]).sum(1) / keep.sum(1, keepdim=True)
        s = self.drop(torch.cat([x[:, 0], mean], -1))
        return self.tag(self.drop(x)), self.intent(s), self.category(s)

    def load_base(self, path, picks):
        """Copy the pretrained encoder, keeping the listed layers."""
        w = {k: torch.from_numpy(v) for k, v in np.load(path).items()}
        g = lambda k: w[k]
        with torch.no_grad():
            self.word.weight.copy_(g("embeddings.word_embeddings.weight"))
            self.pos.copy_(g("embeddings.position_embeddings.weight")[: len(self.pos)] + g("embeddings.token_type_embeddings.weight")[0])
            self.norm.weight.copy_(g("embeddings.LayerNorm.weight")); self.norm.bias.copy_(g("embeddings.LayerNorm.bias"))
            for l, i in zip(self.layers, picks):
                for m, n in ((l.q, "attention.self.query"), (l.k, "attention.self.key"), (l.v, "attention.self.value"), (l.o, "attention.output.dense"), (l.n1, "attention.output.LayerNorm"), (l.up, "intermediate.dense"), (l.down, "output.dense"), (l.n2, "output.LayerNorm")):
                    m.weight.copy_(g(f"encoder.layer.{i}.{n}.weight")); m.bias.copy_(g(f"encoder.layer.{i}.{n}.bias"))
