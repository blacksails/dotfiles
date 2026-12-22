#!/usr/bin/env bash
#
# Ctrl+G external-editor wrapper for pi.
#
# pi invokes this with the path to a temp file that holds the current prompt
# text. We open $VISUAL/$EDITOR on a working copy that also shows the last
# assistant response as plain text below a "scissors" line. Everything
# from the scissors line down is visible while editing but stripped out before
# the text above it is handed back to pi as the prompt.
#
# The context is written by the companion extension
# (~/.config/pi/agent/extensions/ctrl-g-context.ts) to $CTX below.

set -euo pipefail

prompt_file="$1"
ctx="${PI_CTRLG_CONTEXT_FILE:-$HOME/.cache/pi/ctrl-g-last-response.md}"
scissors="# ------------------------ >8 ------------------------"

editor="${VISUAL:-${EDITOR:-nano}}"

# A .md filename lets the editor detect the buffer as Markdown.
work_dir="$(mktemp -d "${TMPDIR:-/tmp}/pi-ctrl-g.XXXXXX")"
trap 'rm -rf "$work_dir"' EXIT
work="$work_dir/prompt.md"

# Put the editable prompt first.
cat "$prompt_file" >"$work"
if [ ! -s "$prompt_file" ]; then
	printf '\n' >>"$work"
fi

# Append the last response as unmodified reference context below the scissors.
has_context=0
if [ -f "$ctx" ] && [ -s "$ctx" ]; then
	has_context=1
	# Avoid mistaking a scissors line already in the prompt for ours.
	while grep -Fxq -- "$scissors" "$prompt_file"; do
		scissors="${scissors}-"
	done
	{
		printf '\n%s\n' "$scissors"
		printf '# Context from last response (ignored, for reference only):\n'
		cat "$ctx"
	} >>"$work"
fi

# Hand the terminal to the editor.
"$editor" "$work" </dev/tty >/dev/tty 2>&1 || true

# Strip everything from the scissors line onward (if context was added),
# then drop trailing blank lines and write the prompt back for pi to use.
awk -v s="$scissors" -v context="$has_context" '
	!context {print; next}
	$0 == s {exit}
	{print}
' "$work" \
	| awk 'BEGIN{n=0} {lines[NR]=$0} END{last=NR; while(last>0 && lines[last] ~ /^[ \t]*$/) last--; for(i=1;i<=last;i++) print lines[i]}' \
	>"$prompt_file"
