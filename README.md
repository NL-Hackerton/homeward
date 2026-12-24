# Homeward

**Paste a missing-person report. Get a map of where to search first.**

[Open the app](https://nl-hackerton.github.io/homeward/) · [Watch the video](https://youtu.be/yUJYMkQa1wo) · [Model card](docs/MODEL_CARD.md) · [Test plan, written before the test](docs/PREREGISTRATION.md)

![Homeward showing where a lost hiker is most likely to be in the Adirondacks](docs/images/hero.jpg)

ForgeHacks December 2026, track: AI for Social Good. No account, no server: the app is a static page and reports are read on your device. Map tiles are downloaded, and a place name is sent to OpenStreetMap search only when you press Find.

**What is new:** Homeward learns how lost people move from where they were really found, is scored on searches it never saw, and runs without a server.

## The problem

A search manager has a few people and a lot of ground. The usual first map is a set of distance rings around the last seen point, drawn from statistics of past searches. Rings ignore the trail, the river and the cliff.

| Distance rings | Homeward |
|---|---|
| ![Even rings around the last seen point](docs/images/rings.jpg) | ![Probability follows trails and streams](docs/images/hero.jpg) |

Same place, same distances. Only the choice of ground differs.

Time matters. In a Virginia study, all 25 people with dementia who were found within 24 hours survived; of 13 found later, 7 did ([Koester & Stooksbury 1995](https://www.dbs-sar.com/SAR_Research/lost_alzheimer.htm)). In Japan, police received 19,039 dementia-related missing reports in 2023 ([nippon.com, National Police Agency data](https://www.nippon.com/en/japan-data/h02052/)).

**Who it is for:** volunteer search and rescue managers and police who must decide where the first teams go. When the expert arrives, a first plan is already there.

## Does it work?

We tested Homeward on real searches it had never seen, against the distance rings it wants to improve on. Both maps use the same published distances, so any difference comes from the choice of ground.

| 226 real searches, never seen in training | Distance rings | Homeward |
|---|---|---|
| Area searched before the find, median | 8.6 km² | **5.8 km²** |
| Area searched before the find, mean | 37.8 km² | **25.7 km²** |
| Better map | 81 searches | **145 searches** |

On average, Homeward gave the place where the person was found **1.33 times the probability** that rings gave it (95 % interval 1.24 to 1.49). This is the measure we had fixed in advance: a log-likelihood gain of +0.283, interval 0.214 to 0.398.

| Where | Searches | Gain over rings (95 % interval) | Median area, rings to Homeward | Homeward better in |
|---|---|---|---|---|
| Yosemite | 204 | +0.299 (0.228 to 0.423) | 8.6 to 5.6 km² | 133 |
| Elsewhere in the US | 22 | +0.131 (-0.077 to 0.407) | 7.7 to 7.5 km² | 12 |

So the gain is shown for Yosemite and **not yet proven elsewhere**: 22 searches are too few. The area counts ground in order from most to least likely and assumes that searched ground is searched perfectly. [All numbers](docs/MODEL_CARD.md).

The test plan, the baseline and what we would claim for each outcome were [written down before the test was opened](docs/PREREGISTRATION.md), including the mistakes a review found in our own evaluation code.

## What you can do with it

1. **Paste a report** in English, Korean, Japanese or Spanish. A model on your device finds who, when, where and health risks. You check them.
2. **See the map.** 16,000 modelled walkers show how probability spreads over real terrain anywhere OpenStreetMap has data.
3. **Compare** it with distance rings in one tap.
4. **Ask why.** Each area shows how many walkers ended there and which trails brought them ([picture](docs/images/why.jpg)).
5. **Send teams.** Homeward cuts the ground into areas a team can recognise and picks them by chance of success, walking time, team size and light; it checks whether it is dark there now. Export GPX and a written handover.
6. **Report back.** "Marcy Brook done twice, nothing found" darkens that ground and moves the probability. "Footprints at Indian Falls" keeps the walks that pass there. Clues can be wrong, so each has a trust you can set.

   ![After two radio messages: searched ground is dark, and teams move towards the clue](docs/images/field.jpg)
7. **Lose signal.** A loaded area is stored on the device and keeps working offline.
8. **Practise** on 22 real past searches and see whether you beat the map.

## How it works

```mermaid
flowchart LR
  R[Report or radio message] --> T[Reader model<br/>on the device]
  T -->|person, time| D[Published distances<br/>and time limit]
  T -->|places, clues| C[Clues and searched ground]
  M[Terrain and map tiles] --> G[256 x 256 grid<br/>100 m cells]
  G --> W[Learned walk<br/>180 steps]
  G --> S[Learned resting ground]
  W --> P[Probability map]
  S --> P
  D --> P
  C --> P
  P --> A[Areas, teams, reasons]
```

**A walk that learns from where people were found.** A person is a probability over 65,536 cells and 8 headings. At every step a small learned policy looks at slope, roads, trails, streams, water, forest, rock and buildings and moves that probability on; some of it comes to rest. After 180 steps the resting probability is the map. Every operation is differentiable, so the error at the place where a real person was found flows back through the entire walk into the policy. It has 81 weights, few enough to read and check.

**Exact clues.** A clue is not a new circle on the map. The walk keeps a separate state for every combination of clues passed so far, so the browser computes exactly which walks pass the footprints, in any order, and weighs the chance that each clue is wrong.

**A reader that stays on the device.** A trimmed and fine-tuned multilingual encoder (26 MB) labels the message and its parts. On 257 hand-written test messages it named the intent correctly in 95.7 % (keyword rules: 72.0 %). Details and failures are in the [reader card](reader_model/README.md).

**Same map in training and in the app.** The training grids and the browser read the same public tiles, and tests check that the browser engine reproduces the training code.

## What it does not do

- It does not replace a trained search manager. Low probability never means nobody is there. Call your emergency number first.
- The terrain model was trained on 100 searches in Arizona and tested in the United States only, mostly on hikers. **It is not yet tested for people with dementia or children**: for them it uses published distances, but we have too few cases to check the map.
- It assumes people were on foot and are found within the 25.6 km map.
- Walking speeds for the time limit are cautious assumptions, not measurements.
- Similar tools exist. [SearchLight](https://github.com/shawn-d123/SearchLight), [Sim2Find](https://github.com/srikar1209/rescuers), [İzsürer](https://github.com/numan-ak/izsurer) and the [WiSAR range-ring tool](https://github.com/jfweleber/WiSAR-Terrain-Aware-Range-Rings) also use terrain or walkers.

## Run it

```sh
cd app
bun install
bun run dev      # http://localhost:5173
bun test         # engine, clue logic, reader and time parsing
bun run build    # static files in app/dist
```

Every step from raw data to the released weights is listed in the [model card](docs/MODEL_CARD.md#repeat-it). Training and evaluation are in [`research_model/`](research_model) and [`reader_model/`](reader_model); each file starts with what it does. The Yosemite incidents are licensed for non-commercial use, so they are downloaded by the script and are not in this repository.

## Built during the hackathon

All code, both trained models, the data pipeline and the video were made after building opened on 20 December 2026. Claude (Anthropic) was used as a coding assistant, wrote the reader's synthetic training sentences and reviewed the code. No AI service is called when the app runs.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), served by [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://openmaptiles.org)
- Terrain: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS, [sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- Training incidents: Arizona cases of [MapScore](https://github.com/ctwardy/mapscore) ("free for distribution")
- Test incidents: YOSAR missing persons 2000 to 2010, Paul J. Doherty and Jared Doke (CC BY-NC-SA 4.0, scored only, not redistributed); [Hashimoto et al. 2022](https://doi.org/10.1038/s41598-022-09502-4) (CC BY 4.0, also used in practice mode)
- Distances: Koester 2008 in [Sava et al. 2015](http://geoinf.psu.edu/publications/2015_TransGIS_Search_Sava.pdf), [US Land SAR Addendum](https://usngi.org/wp-content/uploads/2023/06/Published_Land-SAR-Addendum-1118111.pdf), [Koester 2020](https://journalofsar.com/wp-content/uploads/2020/04/v4-8-Koester-ASD-vTD.pdf.pdf); detection widths: [Koester 2020](https://journalofsar.com/wp-content/uploads/2020/04/v4-7-Koester-POD-Syrotuck.pdf.pdf)
- Software: MapLibre GL JS (BSD-3-Clause), ONNX Runtime Web (MIT), Preact (MIT), pbf and vector-tile (BSD-3-Clause), Barlow typeface (OFL)
- Reader base model: [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT)
- Video: voice by Kokoro 82M (Apache-2.0), music made with Google Flow Music

Code: [MIT](LICENSE).
