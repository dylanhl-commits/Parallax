#!/bin/sh
cd "$(dirname "$0")" || exit 1
exec python3 voice/serve.py --ask-key --open --port 0
