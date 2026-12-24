# Test plan, fixed before opening the test set

Written 2026-12-24, before any score on the Yosemite or north-east incidents was computed.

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
