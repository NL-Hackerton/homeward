# Test plan, fixed before opening the test set

Written 2026-12-24, before any score on the Yosemite or north-east incidents was computed.

| Step | Time (KST) |
|---|---|
| Plan committed | 16:23 |
| Selection rule committed | 17:59 |
| Corrections after code review committed | 18:33 |
| Configuration chosen and committed | 21:41 |
| Test run started / result file written | 21:43 / 21:53 |

The work was done in a private repository. Its commits were copied here with their original dates, without internal planning notes.

## Data

- Train: Arizona incidents from the MapScore case file. 131 rows, minus duplicates and cases found outside the 25.6 km map, leaves 100.
- Test: 204 Yosemite incidents (YOSAR, 2000 to 2010) and 22 incidents from the supplement of Hashimoto et al. 2022 that are not in the Arizona file.
- Cases found outside the map are excluded for every method: 14 in Arizona, 11 in Yosemite.

## Methods compared

- **Rings**: the field method. Published 25/50/75/95 % distances for hikers in the matching region, spread evenly around each ring.
- **Homeward**: the same distance distribution. The learned walk only decides where on each ring a person is likely to be.

## Choice of model

Any design or hyperparameter is chosen by 5-fold cross-validation inside Arizona, with folds that never share terrain. The test set is scored once with the chosen model.

## Measures

- Primary: mean log-likelihood gain over rings on all test incidents, with a 95 % interval from resampling groups of incidents that share terrain.
- Secondary: MapScore R, and area searched before the find when cells are searched from most to least likely.

## What we will do with each result

| Result | Default map in the app | Claim |
|---|---|---|
| Interval above zero | Homeward | "Beats distance rings on searches it never saw", with numbers |
| Interval includes zero | Equal blend of Homeward and rings | "No reliable difference shown", with numbers |
| Interval below zero | Rings, with terrain as an optional layer | "Did not beat rings", with numbers |

Every result, including per-region results, goes in the README.

## Added 2026-12-24 18:00 KST, still before any test score

- The map under test is the geometric mean of two maps on the same distance distribution: the learned walk, and a static model of which ground people are found on. Cross-validation showed the combination ahead of either part in every configuration finished so far.
- Five configurations are compared in Arizona: `k1`, `k2`, `k2_strong`, `k3`, `k2_long` (`research_model/cv.sh`). The one with the highest mean log-likelihood of the combined map goes to the test. If others are within 0.01 of it, the one among them with the narrowest interval over rings is taken, because the means cannot tell them apart.
- The walk alone and the static model alone are reported next to it as ablations.

## Corrections 2026-12-24 18:40 KST, after code review, still before any test score

A review of the evaluation code found mistakes in how results would have been measured. The first cross-validation runs were discarded and all five configurations are run again.

| Found | Changed to |
|---|---|
| Intervals resampled chains of neighbouring incidents. All 204 Yosemite incidents formed one chain, so its interval would have had zero width. | Intervals resample fixed 5 km squares that hold the planning point: 71 squares in the test set, the largest with 66 incidents. No interval is printed for fewer than 10 squares. |
| Folds separated incidents only 12.8 km apart, although maps are 25.6 km wide. | Incidents with overlapping maps are always in the same fold: 37 separate areas in five folds of 20. |
| The geometric mean of the two maps shifted the distance distribution slightly. | The combined map is put back on the ring distances, so a gain can only come from the choice of ground on each ring. |
| The full weight of rings that are partly outside the square map was pressed into its corners, for the baseline as well. | Each ring counts only with the share of it that lies on the map. |
| The code printed results per region but not the primary result over all test incidents. | The primary result is printed first and labelled. |

The test set of 22 incidents from Hashimoto et al. holds 21 in the north-eastern United States and one in Washington State. Results apply to people found inside the 25.6 km map.

## Chosen configuration, before the test

`research_model/select_model.py` applied the rule above to the corrected cross-validation and chose **`k2_long`**: two walker types, 180 steps, 12 epochs, penalty 1.0. Mean log-likelihood of the combined map in Arizona was -9.379, against -9.551 for the rings (gain 0.171, 95 % interval 0.043 to 0.310, 100 incidents). The four other configurations lay between -9.380 and -9.395.
