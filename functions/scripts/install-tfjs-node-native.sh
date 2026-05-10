#!/usr/bin/env bash
# Re-install @tensorflow/tfjs-node with a Python 3.8+ interpreter for node-gyp.
#
# Google-hosted prebuilt CPU-darwin bindings for 4.22.x often 404; npm then builds
# from source. Node 22's node-gyp needs Python >= 3.8 (not macOS /usr/bin/python3 3.6).
#
# Usage (from repo functions/):
#   npm run install:tfjs-node-native
#
# Or set explicitly:
#   PYTHON=/opt/homebrew/bin/python3.12 npm run install:tfjs-node-native
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

pick_python() {
  if [[ -n "${PYTHON:-}" ]] && command -v "$PYTHON" >/dev/null 2>&1; then
    echo "$PYTHON"
    return
  fi
  local c ver major minor
  for c in python3.13 python3.12 python3.11 python3.10 python3.9; do
    if command -v "$c" >/dev/null 2>&1; then
      ver=$("$c" -c 'import sys; print("%d %d" % sys.version_info[:2])')
      major=${ver%% *}
      minor=${ver#* }
      if [[ "$major" -eq 3 && "$minor" -ge 8 ]]; then
        command -v "$c"
        return
      fi
    fi
  done
  if command -v python3 >/dev/null 2>&1; then
    ver=$(python3 -c 'import sys; print("%d %d" % sys.version_info[:2])')
    major=${ver%% *}
    minor=${ver#* }
    if [[ "$major" -eq 3 && "$minor" -ge 8 ]]; then
      command -v python3
      return
    fi
  fi
  echo "install-tfjs-node-native: need Python 3.8+ on PATH (or set PYTHON=...). Found:" >&2
  command -v python3 && python3 --version >&2 || true
  exit 1
}

export PYTHON="$(pick_python)"
echo "Using PYTHON=$PYTHON ($("$PYTHON" --version 2>&1)) for tfjs-node native build" >&2
export npm_config_python="$PYTHON"

VER=$(node -p "require('./package.json').optionalDependencies['@tensorflow/tfjs-node'] || require('./package.json').dependencies['@tensorflow/tfjs-node'] || '^4.22.0'")

rm -rf node_modules/@tensorflow/tfjs-node
npm install "@tensorflow/tfjs-node@${VER}" --foreground-scripts --no-audit --no-fund

node -e "require('@tensorflow/tfjs-node'); console.log('@tensorflow/tfjs-node native addon loaded OK');" >&2
