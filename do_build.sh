#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

npm install
npx parcel build src/index.html --no-source-maps --dist-dir dist

cp src/examples.html dist
cp -r images dist

if [ ! -s dist/v1.html ]; then
    curl -fL -o dist/v1.html https://github.com/calebmadrigal/fuzzygraph/releases/download/v1.0.43/FuzzyGraph_v1.0.43.html
fi
if [ ! -s dist/v2.html ]; then
    curl -fL -o dist/v2.html https://github.com/calebmadrigal/fuzzygraph/releases/download/v2.4.0/FuzzyGraph_v2.4.0.html
fi
if [ ! -s dist/v3.html ]; then
    curl -fL -o dist/v3.html https://github.com/calebmadrigal/fuzzygraph/releases/download/v3.0.4/FuzzyGraph_v3.0.4.html
fi

# Keep the final v4 release available for existing v4 share links.
cp versions/v4.html dist/v4.html
cp dist/index.html dist/v5.html

cp images/android-chrome-192x192.png images/android-chrome-512x512.png images/apple-touch-icon.png \
    images/favicon-16x16.png images/favicon-32x32.png images/favicon.ico dist

cp src/manifest.webmanifest dist/
pwa_revision="$(node -e '
    const { createHash } = require("node:crypto");
    const { readFileSync } = require("node:fs");
    const hash = createHash("sha256");
    for (const file of process.argv.slice(1)) hash.update(readFileSync(file));
    process.stdout.write(hash.digest("hex"));
' dist/index.html dist/manifest.webmanifest src/service-worker.js \
   dist/android-chrome-192x192.png dist/android-chrome-512x512.png dist/apple-touch-icon.png)"
sed "s/__BUILD_REVISION__/${pwa_revision}/" src/service-worker.js > dist/service-worker.js
