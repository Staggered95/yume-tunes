#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV_DIR="$SCRIPT_DIR/.venv"
CLI="$SCRIPT_DIR/ingest/cli.mjs"

setup_venv() {
    command -v python3 >/dev/null 2>&1 || { echo "python3 not found (sudo pacman -S python)"; exit 1; }
    if [[ ! -d "$VENV_DIR" ]]; then
        echo "Creating venv at $VENV_DIR..."
        python3 -m venv "$VENV_DIR"
    fi
    echo "Installing/updating yt-dlp..."
    "$VENV_DIR/bin/pip" install --upgrade pip yt-dlp
    echo "Done. Running preflight check..."
    exec node "$CLI" --check
}

case "${1:-}" in
    --setup|--update-ytdlp)
        setup_venv
        ;;
esac

if [[ ! -x "$VENV_DIR/bin/yt-dlp" ]] && ! command -v yt-dlp >/dev/null 2>&1; then
    echo "yt-dlp not found. Run: ./scripts/ingest.sh --setup"
    exit 1
fi

exec node "$CLI" "$@"