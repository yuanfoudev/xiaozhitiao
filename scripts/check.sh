#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --test
bash scripts/build.sh
rm -f xiaozhitiao.zip
(cd dist && zip -X -r ../xiaozhitiao.zip index.html style.css themes.js layout.js engine.js controls.js pager.js app.js assets)
