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
    $VENV_DIR/bin/pip" install --upgrade pip "yt-dlp[default]
    echo "Done. Run ./scripts/ingest.sh --check to verify your environment."
    exit 0
}

case "${1:-}" in
    --setup|--update-ytdlp)
        setup_venv
        ;;
esac

# Allow --help without requiring API keys
is_help=false
is_prod=false
for arg in "$@"; do
    case "$arg" in
        -h|--help) is_help=true ;;
        --prod) is_prod=true ;;
    esac
done

if [[ "$is_help" == false ]]; then
    if [[ "$is_prod" == true ]]; then
        if [[ -z "${INGEST_PROD_API_KEY:-}" ]]; then
            echo "Error: INGEST_PROD_API_KEY is not set in your environment (check zshrc.secrets)." >&2
            exit 1
        fi
        export INGEST_API_KEY="$INGEST_PROD_API_KEY"
    else
        if [[ -z "${INGEST_LOCAL_API_KEY:-}" ]]; then
            echo "Error: INGEST_LOCAL_API_KEY is not set in your environment (check zshrc.secrets)." >&2
            exit 1
        fi
        export INGEST_API_KEY="$INGEST_LOCAL_API_KEY"
    fi
fi

if [[ ! -x "$VENV_DIR/bin/yt-dlp" ]] && ! command -v yt-dlp >/dev/null 2>&1; then
    echo "yt-dlp not found. Run: ./scripts/ingest.sh --setup"
    exit 1
fi

exec node "$CLI" "$@"