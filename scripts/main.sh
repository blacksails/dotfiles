#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
cd "$script_dir/.."

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
export XDG_DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"

source "$script_dir/macos.sh"
source "$script_dir/asdf.sh"

export PI_CODING_AGENT_DIR="$XDG_CONFIG_HOME/pi/agent"
export PATH="$HOME/.local/bin:$PI_CODING_AGENT_DIR/bin:$PATH"
if ! command -v pi >/dev/null 2>&1; then
    installer=$(mktemp)
    trap 'rm -f "$installer"' EXIT
    curl -fsSL https://pi.dev/install.sh -o "$installer"
    sh "$installer"
fi
pi --version

printf '\nSetup complete. Start a new shell, then run pi or nvim.\n'
