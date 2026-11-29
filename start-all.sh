#!/bin/sh
set -eu
cd "$(dirname "$0")/backend"
if [ ! -d node_modules ]; then npm ci; fi
exec npm start
