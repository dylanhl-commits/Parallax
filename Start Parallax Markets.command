#!/bin/sh
cd "$(dirname "$0")" || exit 1
unset OPENAI_API_KEY
exec python3 voice/serve.py --markets-only --open --port 0
