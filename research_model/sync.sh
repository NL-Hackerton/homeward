#!/bin/sh
# Copies code and finished grids to the training machine given as the first argument.
set -e
cd "$(dirname "$0")"
rsync -a --include='*.py' --include='grids/' --include='grids/*.npz' --exclude='*' ./ "$1"
