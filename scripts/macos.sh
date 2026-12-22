#!/usr/bin/env bash

if [[ "$(uname -s)" != Darwin ]]; then
    echo "This machine setup targets macOS." >&2
    exit 1
fi
if ! xcode-select -p >/dev/null 2>&1; then
    echo "Install Command Line Tools with xcode-select --install, then rerun setup." >&2
    exit 1
fi
if ! command -v brew >/dev/null 2>&1; then
    export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi
if ! command -v brew >/dev/null 2>&1; then
    echo "Install Homebrew from https://brew.sh, then rerun setup." >&2
    exit 1
fi

brew bundle install --no-upgrade --file="$script_dir/../Brewfile"
