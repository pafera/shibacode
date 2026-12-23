#!/bin/sh
# Usage: scripts/bench.sh <binary> [--out FILE] [--only startup,roundtrip,...] [--check] [--samples N] [--section-timeout SECONDS]
. "$(dirname "$0")/python.sh"
exec "$PYTHON" "$(dirname "$0")/bench/bench.py" "$@"
