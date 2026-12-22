#!/usr/bin/env bash
# Check out the dotfiles; machine setup is a separate, explicit step.
set -euo pipefail

REPO="${DOTFILES_REPO:-https://github.com/blacksails/dotfiles.git}"
GIT_DIR_PATH="${DOTFILES_GIT_DIR:-$HOME/.files}"
BACKUP_ROOT="${DOTFILES_BACKUP_DIR:-$HOME/.dotfiles-backup}"

dotf() {
    git --git-dir="$GIT_DIR_PATH" --work-tree="$HOME" "$@"
}

if ! git --version >/dev/null 2>&1; then
    echo "Git is required. On macOS, install Command Line Tools with xcode-select --install." >&2
    exit 1
fi
if [[ ! -d "$GIT_DIR_PATH" ]]; then
    git clone --bare "$REPO" "$GIT_DIR_PATH"
fi

dotf config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
dotf config status.showUntrackedFiles no

# A bare clone has no index until its first checkout.
if [[ ! -f "$GIT_DIR_PATH/index" ]]; then
    backup_dir=""
    while IFS= read -r -d '' path; do
        conflict="$path"
        ancestor="$path"
        # Move a blocking parent itself, never files reached through its symlink.
        while [[ "$ancestor" == */* ]]; do
            ancestor="${ancestor%/*}"
            if [[ -L "$HOME/$ancestor" || ( -e "$HOME/$ancestor" && ! -d "$HOME/$ancestor" ) ]]; then
                conflict="$ancestor"
            fi
        done
        if [[ -e "$HOME/$conflict" || -L "$HOME/$conflict" ]]; then
            if [[ -z "$backup_dir" ]]; then
                mkdir -p "$BACKUP_ROOT"
                backup_dir=$(mktemp -d "$BACKUP_ROOT/checkout.XXXXXX")
            fi
            mkdir -p "$backup_dir/$(dirname "$conflict")"
            mv -- "$HOME/$conflict" "$backup_dir/$conflict"
            printf 'Backed up %s to %s\n' "$conflict" "$backup_dir"
        fi
    done < <(dotf ls-tree -rz --name-only HEAD)
    dotf checkout
fi

dotf fetch --prune origin
branch=$(dotf symbolic-ref --short HEAD)
dotf branch --set-upstream-to="origin/$branch" "$branch"
dotf merge --ff-only "origin/$branch"

printf '\nDotfiles ready. To install apps, runtimes, and Pi, run ~/scripts/main.sh.\n'
