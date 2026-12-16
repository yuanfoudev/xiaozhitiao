#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --test
bash scripts/build.sh
rm -f xhs-card-minitool.zip
(cd dist && zip -X -r ../xhs-card-minitool.zip index.html style.css themes.js layout.js app.js assets)
