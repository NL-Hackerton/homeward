# Homeward

**Paste a missing-person report. Get a map of where to search first.**

[Open the app](https://nl-hackerton.github.io/homeward/) · [Watch the video](https://youtu.be/UeHEQbASqS0) · [Model card](docs/MODEL_CARD.md) · [Test plan, written before the test](docs/PREREGISTRATION.md)

![Homeward showing where a lost hiker is most likely to be in the Adirondacks](docs/images/hero.jpg)

ForgeHacks December 2026, track: AI for Social Good. There is no account and no server. The app is a static page, and reports are read on your device. Map tiles are downloaded, and a place name is sent to OpenStreetMap search only when you press the Find button.

**What is new:** Homeward learns how lost people move by training on the places where real people were found. It was scored on searches it had never seen, and it runs without a server.

## The problem

A search manager has a few people and a lot of ground. The usual first map is a set of distance rings around the last seen point, drawn from statistics of past searches. Rings ignore the trail, the river and the cliff.

| Distance rings | Homeward |
|---|---|
| ![Even rings around the last seen point](docs/images/rings.jpg) | ![Probability follows trails and streams](docs/images/hero.jpg) |

Same place, same distances. Only the choice of ground differs.

Time matters. Thousands of people are reported lost in the wilderness in the United States every year ([Hashimoto et al. 2022](https://doi.org/10.1038/s41598-022-09502-4)). For the most vulnerable, the first day decides: in a study of 42 searches in Virginia, no one with dementia who was found within 24 hours died. Of those found later, 46% had died ([Koester & Stooksbury 1995](https://www.dbs-sar.com/SAR_Research/WEM_article.htm)). In a [later, larger study](https://www.dbs-sar.com/SAR_Research/lost_alzheimer.htm) there was one death within 24 hours. In Japan, police received 19,039 dementia-related missing reports in 2023 ([nippon.com, National Police Agency data](https://www.nippon.com/en/japan-data/h02052/)).

**Who it is for:** volunteer search and rescue managers and police who must decide where the first teams go. A first plan is ready when the search manager arrives.

## Does it work?

We tested Homeward against distance rings on real searches it had never seen. Both maps use the same published statistics of how far lost people go, so any difference comes from the choice of ground. Below, the "find" is the place where the person was found.

| 226 real searches, never seen in training | Distance rings | Homeward |
|---|---|---|
| Area searched before the find, median | 8.6 km² | **5.8 km²** |
| Area searched before the find, mean | 37.8 km² | **25.7 km²** |
| Better map | 81 searches | **145 searches** |

On average, Homeward gave the place where the person was found **1.33 times the probability** that rings gave it (95% interval 1.24 to 1.49). This is the measure we had fixed in advance: a log-likelihood gain of +0.283, interval 0.214 to 0.398.

After the test we added a second rival: a map from [walking time over the terrain](research_model/travel_time.py) (Tobler's hiking function), with one number fitted in Arizona. Its median area is 7.2 km². Homeward gave the find 1.23 times its probability (95% interval 1.14 to 1.40).

| Where | Searches | Gain over rings (95% interval) | Median area, rings to Homeward | Homeward better in |
|---|---|---|---|---|
| Yosemite | 204 | +0.299 (0.228 to 0.423) | 8.6 to 5.6 km² | 133 |
| Elsewhere in the US | 22 | +0.131 (-0.077 to 0.407) | 7.7 to 7.5 km² | 12 |

So the gain is shown for Yosemite and **not yet proven elsewhere**: 22 searches are too few. The area counts ground in order from most to least likely and assumes that searched ground is searched perfectly. [All numbers](docs/MODEL_CARD.md).

The test plan, the baseline and what we would claim for each outcome were [written down before the test was opened](docs/PREREGISTRATION.md). The plan also lists the mistakes a review found in our own evaluation code.

## What you can do with it

1. **Paste a report** in English, Korean, Japanese or Spanish. A model on your device picks out who, when, where and health risks. You check what it read.
2. **See the map.** 16,000 modelled walkers spread over the real terrain, anywhere OpenStreetMap has data.
3. **Compare the map** with distance rings in one tap.
4. **Ask why.** Each area shows how many walkers ended there and which trails brought them ([picture](docs/images/why.jpg)).
5. **Send teams.** Homeward divides the ground into areas a team can recognise. It picks areas by chance of success, walking time, team size and daylight, and checks whether it is dark there now. You can export GPX tracks and a written handover.
6. **Report back.** "Marcy Brook done twice, nothing found" darkens that ground on the map and moves the probability elsewhere. "Footprints at Indian Falls" shifts the probability towards walks that pass there. A clue can be wrong, so you set how much to trust each one.

   ![After two radio messages: searched ground is dark, and teams move towards the clue](docs/images/field.jpg)
7. **Keep working without a signal.** Once an area is loaded, it is stored on the device and works offline. The running search is kept too if the page closes.
8. **Practise** on 22 real past searches and see whether you beat the map.

## Fits the paperwork teams already use

The handover was compared with a published [SAR 104 team assignment form](https://www.nstsar.org/Sar_Documents/Team_Forms/SAR104-Team_Assignment.pdf) (Nicolet Search Team). We have not yet tried it with a search team.

| Form field | From Homeward | Left to the manager |
|---|---|---|
| Segment, area, map | team area with centre, size and GPX track | segment name |
| Time to search, searchers assigned | hours and people per team, walk in | names, agencies, spacing |
| Previous and present search efforts | field log with times and searched ground | |
| Subject information | age, clothing, condition, last seen with time zone | name, description, name to call |
| Clue handling | place and trust of each clue, updated map | follow-up of the clue |
| Equipment, drop-off, radio plan | | all of it |

## How it works

![From the report and the map tiles to the probability map and team areas, with the training loop](docs/images/diagram.jpg)

**A walk that learns from where people were found.** We treat a person as a probability spread over 65,536 map cells and 8 headings. At each step, a small learned model, the policy, looks at slope, roads, trails, streams, water, forest, rock and buildings, and moves the probability along. Some of the probability comes to rest at each step. After 180 steps, the resting probability is the walk's map. Every step is differentiable. This means the error at each find can be traced back through the whole walk to correct the policy. The walk has 70 weights (learned numbers). A second model with 11 weights learns which ground people are found on, and the final map combines both. With so few weights, we can read and check what was learned.

**Exact clues.** A clue is not a new circle on the map. The walk keeps a separate state for every combination of clues passed so far. The browser can therefore compute exactly which walks pass the clues, in any order, and weigh the chance that each clue is wrong.

**A reader that stays on the device.** A trimmed and fine-tuned multilingual language model (an encoder, 26 MB) labels the message and its parts. We tested it on 257 invented messages, written one by one with Claude before the training generator existed. It recognised the intent of the message in 95.7% of them, against 72.0% for keyword rules. Real messages will be harder. Details and failures are in the [reader card](reader_model/README.md).

**Same map in training and in the app.** The training code and the app read the same public map tiles. Automated checks confirm that the browser gives the same results as the training code.

## What it does not do

- It does not replace a trained search manager. Low probability never means nobody is there. Call your emergency number first.
- The terrain model was trained on 100 searches in Arizona and tested in the United States only, mostly on hikers. The test included 27 searches for children, and Homeward was the better map in 21. We looked at this group only after the test, with hiker distances for both maps, so treat the result as a first sign. **The test included only one person with dementia, so that group is untested.** For people with dementia, the app uses published distances, and the choice of ground is unproven.
- A reported heading or destination is shown and kept for the handover, but the map does not use it.
- It assumes that the person is on foot and is found within the 25.6 km map.
- Walking speeds for the time limit are cautious assumptions, not measurements.
- We do not claim to be the first to walk people over terrain. The closest research is [Hashimoto et al. 2022](https://doi.org/10.1038/s41598-022-09502-4), which mixes six known walking strategies and fits the mix to real incidents. Homeward instead learns how each terrain feature steers every step, by gradient through the whole walk, and is scored on searches from other regions. Similar tools exist too. By their own documentation, [SearchLight](https://github.com/shawn-d123/SearchLight) has not scored its map yet, [Sim2Find](https://github.com/srikar1209/rescuers) covers one town and tests on simulated cases, and [İzsürer](https://github.com/numan-ak/izsurer) needs a database server. The [WiSAR tool](https://github.com/jfweleber/WiSAR-Terrain-Aware-Range-Rings) is the most mature: it was checked on 362 past subjects and draws rings from fixed terrain costs. Homeward learns its terrain weights from finds and updates on clues.

## Run it

```sh
cd app
bun install
bun run dev      # http://localhost:5173
bun test         # engine, clue logic, reader and time parsing
bun run build    # static files in app/dist
```

Every step from raw data to the released weights is listed in the [model card](docs/MODEL_CARD.md#repeat-it). Training and evaluation are in [`research_model/`](research_model) and [`reader_model/`](reader_model); each file starts with a note on what it does. The Yosemite search records are licensed for non-commercial use, so a script downloads them and they are not in this repository.

## Built during the hackathon

All code, both trained models, the data pipeline and the video were made after building opened on 20 December 2026. Claude (Anthropic) was our coding assistant. It also wrote the reader's synthetic training and test messages and reviewed the code. The app itself calls no AI service.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), served by [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://openmaptiles.org)
- Terrain: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS, [sources](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
- Training incidents: Arizona cases of [MapScore](https://github.com/ctwardy/mapscore) ("free for distribution")
- Test incidents: YOSAR missing persons 2000 to 2010, Paul J. Doherty and Jared Doke (CC BY-NC-SA 4.0, scored only, not redistributed); [Hashimoto et al. 2022](https://doi.org/10.1038/s41598-022-09502-4) (CC BY 4.0, also used in practice mode)
- Distances: Koester 2008 in [Sava et al. 2015](http://geoinf.psu.edu/publications/2015_TransGIS_Search_Sava.pdf), [US Land SAR Addendum](https://usngi.org/wp-content/uploads/2023/06/Published_Land-SAR-Addendum-1118111.pdf), [Koester 2020](https://journalofsar.com/wp-content/uploads/2020/04/v4-8-Koester-ASD-vTD.pdf.pdf); detection widths: [Koester 2020](https://journalofsar.com/wp-content/uploads/2020/04/v4-7-Koester-POD-Syrotuck.pdf.pdf)
- Software: MapLibre GL JS (BSD-3-Clause), ONNX Runtime Web (MIT), Preact (MIT), pbf and vector-tile (BSD-3-Clause), Barlow typeface (OFL)
- Reader base model: [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) (MIT)
- Video: voice by Kokoro 82M (Apache-2.0), music made with Google Flow Music
- Time zones: [@photostructure/tz-lookup](https://github.com/photostructure/tz-lookup) (CC0)

Code: [MIT](LICENSE).
