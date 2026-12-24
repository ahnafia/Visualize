#!/usr/bin/env bash
# Downloads the local speech models. Nothing here needs an account or a key.
#   scripts/fetch-models.sh         -> accurate recognizer (~470 MB) + small fallback (~60 MB)
#   scripts/fetch-models.sh small   -> small recognizer only
#   scripts/fetch-models.sh voices  -> synthetic voices, used only by the speech tests
set -euo pipefail
cd "$(dirname "$0")/../models"
B=https://github.com/k2-fsa/sherpa-onnx/releases/download
get() { local n; n=$(basename "$1"); [ -d "$n" ] && { echo "have $n"; return; }
  echo "fetching $n"; curl -fsSL --retry 3 "$B/$1.tar.bz2" | tar xj; }
case "${1:-all}" in
  small)  get asr-models/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06 ;;
  voices) get tts-models/vits-piper-en_US-lessac-medium; get tts-models/vits-piper-en_GB-alan-medium ;;
  all)    get asr-models/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06
          get asr-models/sherpa-onnx-nemotron-speech-streaming-en-0.6b-int8-2026-01-14 ;;
esac
