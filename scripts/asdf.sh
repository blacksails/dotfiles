#!/usr/bin/env bash

export ASDF_CONFIG_DIR="$XDG_CONFIG_HOME/asdf"
export ASDF_CONFIG_FILE="$ASDF_CONFIG_DIR/asdfrc"
export ASDF_DIR="$XDG_DATA_HOME/asdf"
export ASDF_DATA_DIR="$ASDF_DIR"
export PATH="$ASDF_DATA_DIR/shims:$PATH"

while read -r tool version || [[ -n "$tool" ]]; do
    [[ -n "$tool" && "$tool" != \#* ]] || continue
    if ! asdf plugin list | grep -Fxq -- "$tool"; then
        asdf plugin add "$tool"
    fi
    asdf install "$tool" "$version"
done < "$script_dir/../.tool-versions"
