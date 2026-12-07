#!/bin/bash
# Clone To — compilar el .dmg de macOS.  Uso (Terminal, dentro de esta carpeta):  bash build-mac.sh
set -euo pipefail
cd "$(dirname "$0")"
npm install
npm test
npm run selftest
npm run dist:mac
echo; echo "Listo. Instalador en: $(pwd)/dist"; ls -lh dist/*.dmg dist/*.zip 2>/dev/null || true
