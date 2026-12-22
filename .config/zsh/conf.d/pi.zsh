# pi coding agent — store config XDG-style instead of ~/.pi/agent
export PI_CODING_AGENT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/pi/agent"

# Update Pi and its packages by default; keep explicit update targets unchanged.
pi() {
    if [[ $# -eq 1 && $1 == update ]]; then
        set -- "$@" --all
    fi
    command pi "$@"
}
