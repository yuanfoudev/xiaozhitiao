#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist
mkdir dist
cp src/{index.html,style.css,themes.js,layout.js,engine.js,controls.js,pager.js,app.js} dist/
cp -R src/assets dist/
