# Homeward terrain model

Predicts where on a 25.6 km map a missing person on foot is likely to be found. It decides only *where on each distance ring*; how far people go comes from published statistics.

## Result on the test set

226 real searches the model had never seen, scored once on 24 December 2026 after the [plan](PREREGISTRATION.md) and the chosen configuration were committed.

| Map | Log-likelihood | MapScore R | Area searched before the find: median | mean |
|---|---|---|---|---|
| Distance rings (published hiker distances) | -8.630 | 0.885 | 8.6 km² | 37.8 km² |
| Static ground model alone | -8.427 | 0.918 | 7.0 km² | 26.9 km² |
| Learned walk alone | -8.401 | 0.908 | 6.0 km² | 30.1 km² |
| **Homeward (both combined)** | **-8.347** | **0.921** | **5.8 km²** | **25.7 km²** |

**A second rival, added after the test:** `research_model/travel_time.py` draws a map from walking time (Tobler's hiking function, slower off trails, water as a barrier). Of the ways we tried to turn time into a map, the best one in Arizona was scored on the test searches: log-likelihood -8.552, R 0.893, median 7.2 km², mean 34.9 km². It beats rings by 0.078 (0.043 to 0.100). Homeward beats it by 0.205 (0.134 to 0.335) and is the better map in 140 of 226 searches. This comparison was not in the plan.

**Primary measure:** log-likelihood gain over rings **+0.283, 95% interval 0.214 to 0.398**. The interval resamples 71 squares of 5 km, because incidents close together share terrain. By the plan this makes Homeward the default map in the app.

In plain words: on average (geometric mean) the find location got 1.33 times the probability that rings gave it, 95% interval 1.24 to 1.49.

| Group | Searches | Gain over rings (95% interval) | R, rings to Homeward | Median area, km² | Homeward better in |
|---|---|---|---|---|---|
| All | 226 | +0.283 (0.214 to 0.398) | 0.885 to 0.921 | 8.6 to 5.8 | 145 |
| Yosemite | 204 | +0.299 (0.228 to 0.423) | 0.881 to 0.920 | 8.6 to 5.6 | 133 |
| North-east (21) and Washington State (1) | 22 | +0.131 (-0.077 to 0.407) | 0.920 to 0.936 | 7.7 to 7.5 | 12 |
| Hikers in Yosemite | 124 | +0.333 (0.227 to 0.474) | 0.848 to 0.904 | 8.6 to 7.3 | 80 |
| Children, all ages (looked at after the test) | 27 | +0.309 (0.181 to 0.559) | 0.977 to 0.980 | 1.5 to 0.7 | 21 |

For the 22 searches outside Yosemite alone, the interval includes zero: they do not show a reliable gain by themselves.

Descriptive figures computed after the test, not part of the plan: teams searching from the most to the least likely ground would have reached 45% of people within the first 5 km² (rings: 38%) and 59% within 10 km² (rings: 54%).

## How to read these numbers

- "Area searched before the find" ranks map cells by probability and counts the area above the cell of the find. It assumes that searched ground is searched perfectly. Real searches are not like that.
- R runs from -1 to 1; 0 is a map that knows nothing. It is the measure of the MapScore project.
- Finds that were outside the 25.6 km map were left out for every method.
- Map data is from today, the searches are from 2000 to 2010 and earlier. Trails and roads may have changed.

## The model

| Part | Weights | Role |
|---|---|---|
| Walk, two kinds of walker | 70 | 16 terrain features steer each step, 5 weights for turning, 11 features and 2 terms for coming to rest, the share of each kind |
| Static ground | 11 | which ground people are found on |

The walk moves probability over 256 x 256 cells of 100 m and 8 headings for 180 steps. All steps are differentiable, so the loss at the find location trains the policy directly. The final map is the geometric mean of the walk and the static map, put back on the published ring distances.

What it learned, in words: about three quarters of walkers keep their direction, follow trails and roads, drift towards streams and low ground and avoid climbing. About a quarter wander, turn more easily and stay off roads. People come to rest in woods, on trails and at junctions more than elsewhere. These are patterns that fit 100 searches, not proven causes.

## Differences between the app and the test

The test scored the terrain map alone. These parts of the app were not part of it:

- **Time limit.** With a last seen time, the app hides ground that could not have been reached yet. The limit is cautious, and it can be switched off.
- **Distances for each group.** The test used the published hiker distances for all cases. The app uses those of the chosen group and terrain.
- **Clues and searched ground.** They follow probability rules and are covered by unit tests, not by real searches.
- **Drawn walkers.** The 16,000 walkers come from the learned walk and are then redrawn to match the final map. "Walkers ended here" therefore also reflects the static ground model and the published distances.

## Data

| Set | Searches | Use | Licence |
|---|---|---|---|
| Arizona, MapScore case file | 100 | training and model choice | public repository |
| Yosemite, YOSAR 2000 to 2010 | 204 | test only | CC BY-NC-SA, not redistributed here |
| Hashimoto et al. 2022, cases not in Arizona | 22 | test, and the practice mode | CC BY 4.0 |

Terrain comes from AWS Terrain Tiles, everything else from OpenStreetMap through OpenFreeMap.

## Limits

- Tested in the United States only, mostly on hikers (146 of 226 are recorded as "Hiker").
- **Children:** 27 test searches. We looked at this group only after the test, in 10 squares of 5 km, with hiker distances for both maps. Treat it as a first sign.
- **Dementia:** one test search, so the group is untested. The app uses its published distances, but the choice of ground was learned from the Arizona cases as a whole. The same holds for hunters and other small groups.
- Water is treated as very hard to cross. Drowning and people who used a vehicle are outside the model.
- Fences, private land, weather and snow are not modelled.
- It must not be used to end a search or to rule ground out.

## Repeat it

```sh
cd research_model                  # evaluate.py needs an NVIDIA GPU
pip install -r requirements.txt
python prepare_incidents.py        # downloads and joins the incident tables
python fetch_incidents.py          # downloads the map tiles and builds the grids
sh cv.sh                           # five configurations inside Arizona
python select_model.py             # applies the written rule
python evaluate.py --final --name k2_long --types 2 --epochs 12 --l2 1.0
python travel_time.py              # the walking time rival, runs on a CPU
python export_model.py k2_long 2   # weights for the app
```

`evaluate.py` writes to `results/`. The five Arizona runs and the totals of the final test (`final_summary.json`) are in the repository; scores of single Yosemite searches are not, because of the licence of that data.

`app/test/walk.test.ts` checks that the browser gives the same final map as the evaluated model.
