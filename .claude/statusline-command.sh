#!/usr/bin/env bash
input=$(cat)

# Standard 16-color ANSI codes (using $'...' so variables hold real escape bytes)
RESET=$'\033[0m'
BOLD=$'\033[1m'
DIM=$'\033[2m'
BRIGHT_CYAN=$'\033[96m'
BRIGHT_MAGENTA=$'\033[95m'
BRIGHT_GREEN=$'\033[92m'
BRIGHT_YELLOW=$'\033[93m'
BRIGHT_RED=$'\033[91m'
DARK_GREY=$'\033[90m'

SEP="${DARK_GREY} │ ${RESET}"

# 1. Directory / repo name
repo_name=$(echo "$input" | jq -r '.workspace.repo.name // empty')
if [ -n "$repo_name" ]; then
  dir_part="${BRIGHT_CYAN}${BOLD} ${repo_name}${RESET}"
else
  cwd=$(echo "$input" | jq -r '.workspace.current_dir // .cwd')
  dir_part="${BRIGHT_CYAN}${BOLD} $(basename "$cwd")${RESET}"
fi

# 2. Model name
model=$(echo "$input" | jq -r '.model.display_name // .model.id // "unknown"')
model_part="${BRIGHT_MAGENTA}󱜙 ${model}${RESET}"

# 3. Context usage % — hidden until the first API response gives us numbers
used_pct=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
if [ -n "$used_pct" ]; then
  pct_int=$(printf "%.0f" "$used_pct")
  if [ "$pct_int" -ge 80 ]; then
    ctx_part="${SEP}${BRIGHT_YELLOW}󰾆 ${pct_int}%${RESET}"
  else
    ctx_part="${SEP}${BRIGHT_GREEN}󰾆 ${pct_int}%${RESET}"
  fi
else
  ctx_part=""
fi

# 4. Session cost — use Claude Code's cumulative client-side estimate (matches /usage).
# Hidden until it is present and non-zero.
cost_usd=$(echo "$input" | jq -r '.cost.total_cost_usd // empty')
cost_part=""
if [ -n "$cost_usd" ] && awk "BEGIN{exit !($cost_usd > 0)}"; then
  cost_fmt=$(printf '$%.2f' "$cost_usd")
  cost_part="${SEP}${BRIGHT_YELLOW}󰆒 ${cost_fmt}${RESET}"
fi

# 5. 7-day rate-limit % — only when present
week_pct=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty')
if [ -n "$week_pct" ]; then
  week_part="${SEP}${BRIGHT_RED}󰃭 $(printf "%.0f" "$week_pct")%${RESET}"
else
  week_part=""
fi

printf '%s\n' "${dir_part}${SEP}${model_part}${ctx_part}${cost_part}${week_part}"
