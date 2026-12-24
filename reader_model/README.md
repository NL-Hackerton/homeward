# Homeward reader

A small multilingual model that reads missing-person reports and field messages in English, Korean, Japanese and Spanish. It runs in the browser, so the text never leaves the device.

On 257 test messages it names the intent correctly in 95.7 % (rule baseline 72.0 %) and finds spans with an exact F1 of 0.834 (baseline 0.578). All scores are in `results.json`.

## What it returns

| Output | Values |
|---|---|
| Intent, one per message | `report`, `searched` (covered, nothing found), `clue`, `sighting`, `found`, `other` |
| Category, one per message | `hiker`, `dementia`, `child`, `autism`, `hunter`, `despondent`, `unknown` |
| Spans | `AGE`, `LAST_SEEN`, `PLACE`, `ITEM`, `HEADING`, `CONDITION`, `COVERAGE` |

`app/src/engine/reader.ts` runs the tokenizer and the model. `app/src/engine/times.ts` turns spans into a date, an age and a compass heading with rules, not with the model.

Labelling rules that matter when reading the scores:

- `LAST_SEEN` marks only times at which the person was seen or left. The time a clue was found or a return was due is not labelled.
- `PLACE` leaves out articles and relations: in "below Finch Ledge" only "Finch Ledge" is the place.
- `CONDITION` covers injury, medication and missing clothing. A diagnosis that sets the category, such as dementia, is not repeated there.
- `category` is `unknown` unless the text states the category. Age alone does not imply dementia.

## Model

- Base: [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT).
- Layers: the first 8 of 12. On the dev set this did better than 8 layers spread over the original 12.
- Vocabulary: 28,000 of 250,037 pieces. The random Wikipedia sample differs on each download, so a rebuilt vocabulary can differ slightly. It keeps 7,280 single characters and entries (Latin, kana, Hangul, and kanji that Shift JIS covers), then the pieces most frequent in the task data, Tatoeba sentences and Wikipedia samples. That outside text was used only for counting. Pieces that usually straddled a span edge were removed.
- Heads: one linear layer for span tags, and one each for intent and category on the first token joined with the mean.
- Training: 2.5 epochs, batch 64, about 5 minutes on an RTX 4060 Ti that was shared with other jobs. Two seeds were trained and the better one on the dev set was released (seed 2).
- Export: one ONNX graph, 8-bit weights with dynamic activations, and one scale per row of the word table.

| File | Bytes | Compressed (brotli 9) |
|---|---|---|
| `app/public/models/reader.onnx` | 25,974,771 | 23,039,087 |
| `app/public/models/reader.json` (vocabulary and labels) | 472,199 | 113,514 |
| `ort-wasm-simd-threaded.wasm` (ONNX Runtime Web, plain WASM build) | 14,848,852 | 2,390,236 (brotli 11) |

The model files total 26.4 MB, and each is under 25 MiB. The WASM build is the smallest in the package; the WebGPU builds are 17.9 to 29.5 MB. It runs on one thread, so the host needs no cross-origin isolation headers.

Latency under bun on an Apple silicon laptop, one thread: median 31.7 ms and 95th percentile 54.7 ms per test message, 295 ms to load from local disk. Other work was running on the machine. Phones were not measured.

## Data

All text is synthetic. No real incident narrative was used. The sentences and the generator were written with Claude, an AI assistant.

| Set | Messages | Source |
|---|---|---|
| Train | 161,005 | 143,755 from the grammars in `data/g_*.py` and `data/words.py`; 17,250 variants of 575 individually written sentences (`data/authored.*.txt`) |
| Dev | 116 (29 per language) | individually written; used for every choice |
| Test | 257 (65 English, 64 each in the others) | individually written before the generator, fixed before the final training, scored once |

Variants add typing errors, missing spaces and accents, all capitals, missing punctuation, and swapped places, ages and times.

No test message occurs in the training data. Of the 606 test spans, 367 have a text that never occurs as a training span; the model recovers 84.2 % of those exactly and the baseline 31.1 %. For the 239 others the figures are 92.9 % and 84.5 %.

## Results on the test set

The baseline (`baseline.py`) uses keyword rules for intent and category, regular expressions for ages, times and names, and a longest-match dictionary of every span in the training data.

| Released model (8-bit) | All | English | Korean | Japanese | Spanish | Baseline, all |
|---|---|---|---|---|---|---|
| Messages | 257 | 65 | 64 | 64 | 64 | 257 |
| Intent accuracy | 0.957 | 0.939 | 0.969 | 0.969 | 0.953 | 0.720 |
| Category accuracy | 0.949 | 0.923 | 0.953 | 0.969 | 0.953 | 0.914 |
| Span F1, exact | 0.834 | 0.819 | 0.824 | 0.864 | 0.828 | 0.578 |
| Span F1, partial | 0.929 | 0.925 | 0.931 | 0.940 | 0.922 | 0.747 |

95 % bootstrap intervals over messages, model against baseline: intent 0.934 to 0.977 against 0.662 to 0.770; category 0.922 to 0.973 against 0.879 to 0.946; exact F1 0.804 to 0.861 against 0.537 to 0.617. The category intervals overlap, so the gain over keywords there is not established.

| Label | Spans | Exact F1 | Partial F1 | Baseline exact | Baseline partial |
|---|---|---|---|---|---|
| AGE | 79 | 0.975 | 1.000 | 0.867 | 0.907 |
| LAST_SEEN | 112 | 0.957 | 0.965 | 0.761 | 0.903 |
| PLACE | 237 | 0.829 | 0.928 | 0.502 | 0.693 |
| ITEM | 80 | 0.786 | 0.856 | 0.368 | 0.684 |
| HEADING | 28 | 0.857 | 0.964 | 0.704 | 0.741 |
| CONDITION | 46 | 0.580 | 0.880 | 0.250 | 0.469 |
| COVERAGE | 24 | 0.546 | 0.873 | 0.378 | 0.487 |

Exact means the same label and the same characters. Partial means the same label and any overlap.

8-bit against 32-bit weights: the same intent on 255 of 257 messages, the same category on 253 and identical spans on 223. Exact F1 is 0.834 and 0.831.

## Failures from the test set

| Message | Read as | Expected |
|---|---|---|
| farmer called, elderly woman with dementia knocked on his door an hour ago… | `report` | `sighting`. The same message failed in all four languages |
| 男の子いました、無事です。干し草の山で寝てました。… | `report` | `found` |
| podéis suspender la búsqueda, acaba de entrar por la puerta de casa | `other` | `found` |
| false alarm on that jacket, it belongs to one of our volunteers | `clue` | `other` |
| k9 alerted at the old pump house… | category `despondent` | `unknown` |
| He's in his seventies, gets very confused in the evening… | category `unknown` | `dementia` |
| dog is pulling hard north off the fire road | place "north off the fire road" | heading "north", place "fire road" |
| recibido base, granero y silo de los Hervás… | places "granero" and "silo de los Hervás" | only the silo. The barn was left unlabelled in this message in all four languages, an annotation mistake that was not corrected after scoring |

## Limits

- The test set is small and synthetic, and it was written by the same author as the training data. Many messages are translations of each other, so the four languages are not independent samples. Expect lower scores on real calls.
- `found` has only 5 test messages per language. Dev-set work showed that "haven't found him" could be read as found; examples were added and `app/test/reader.test.ts` checks nine such sentences.
- The dev set guided the vocabulary of the generator, so dev scores are optimistic and are not reported here.
- The exact edges of `CONDITION` and `COVERAGE` are unreliable. Show them for confirmation.
- Clock times without am or pm take the most recent past reading.
- Messages over 254 pieces are read in overlapping windows; the intent comes from the first one.
- Other languages, and characters outside the kept set, become unknown pieces.
- The reader fills in a form that a person confirms. It must not close a search or start an action by itself.

## Reproduce

```sh
pip install -r requirements.txt
python corpus.py CACHE                       # base model and the text used for counting pieces
python data/generate.py DATA/train.jsonl     # also rebuilds dev.jsonl and test.jsonl
python prepare.py CACHE DATA 28000
python train.py DATA reader.pt --layers 0,1,2,3,4,5,6,7 --epochs 2.5 --seed 2   # GPU, about 1.3 GB of memory
python export.py reader.pt DATA OUT          # copy OUT/reader.onnx and OUT/reader.json to app/public/models
python fixture.py DATA                       # tokenizer parity fixture for the app tests
bun predict.ts OUT/ data/test.jsonl OUT/test.json
bun predict.ts OUT/float/ data/test.jsonl OUT/float/test.json
python finalize.py DATA OUT
```
