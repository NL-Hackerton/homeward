#!/bin/sh
# Cross-validation runs inside Arizona only. One at a time, one log per run.
cd "$(dirname "$0")"
PY=${PY:-python}
run() { name=$1; shift; "$PY" -u evaluate.py --name "$name" "$@" > "cv_$name.log" 2>&1; echo "$name exit $?" >> cv_done.log; }
run k1 --types 1
run k2 --types 2
run k2_strong --types 2 --l2 2.0
run k3 --types 3
run k2_long --types 2 --epochs 12 --l2 1.0
