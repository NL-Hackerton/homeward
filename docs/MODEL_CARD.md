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

**Primary measure:** log-likelihood gain over rings **+0.283, 95 % interval 0.214 to 0.398**. The interval resamples 71 squares of 5 km, because incidents close together share terrain. By the plan this makes Homeward the default map in the app.

| Group | Searches | Gain over rings (95 % interval) | R, rings to Homeward |
|---|---|---|---|
| All | 226 | +0.283 (0.214 to 0.398) | 0.885 to 0.921 |
| Yosemite | 204 | +0.299 (0.228 to 0.423) | 0.881 to 0.920 |
| North-east (21) and Washington State (1) | 22 | +0.131 (-0.077 to 0.407) | 0.920 to 0.936 |
| Hikers in Yosemite | 124 | +0.333 (0.227 to 0.474) | 0.848 to 0.904 |

For the 22 searches outside Yosemite alone, the interval includes zero: they do not show a reliable gain by themselves.

Homeward gave the find location a higher probability than rings in 145 of 226 searches. In the other 81, rings were better.

Descriptive figures computed after the test, not part of the plan: teams searching from the most to the least likely ground would have reached 45 % of people within the first 5 km² (rings: 38 %) and 59 % within 10 km² (rings: 54 %).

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

## Data

| Set | Searches | Use | Licence |
|---|---|---|---|
| Arizona, MapScore case file | 100 | training and model choice | public repository |
| Yosemite, YOSAR 2000 to 2010 | 204 | test only | CC BY-NC-SA, not redistributed here |
| Hashimoto et al. 2022, cases not in Arizona | 22 | test, and the practice mode | CC BY 4.0 |

Terrain comes from AWS Terrain Tiles, everything else from OpenStreetMap through OpenFreeMap.

## Limits

- Tested in the United States only, mostly on hikers (146 of 226 are recorded as "Hiker").
- **Dementia, children, hunters and others:** distances are the published ones for that group, but the choice of ground was learned from the Arizona cases as a whole. We could not test it for these groups.
- Water is treated as very hard to cross. Drowning and people who used a vehicle are outside the model.
- Fences, private land, weather and snow are not modelled.
- It must not be used to end a search or to rule ground out.

## Repeat it

```sh
cd research_model
python prepare_incidents.py        # downloads and joins the incident tables
python fetch_incidents.py          # downloads the map tiles and builds the grids
sh cv.sh                           # five configurations inside Arizona
python select_model.py             # applies the written rule
python evaluate.py --final --name k2_long --types 2 --epochs 12 --l2 1.0
python export_model.py k2_long 2   # weights for the app
```

`app/test/walk.test.ts` checks that the browser gives the same final map as the evaluated model.
