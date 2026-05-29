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

# 3. Context usage %
used_pct=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
if [ -n "$used_pct" ]; then
  pct_int=$(printf "%.0f" "$used_pct")
  if [ "$pct_int" -ge 80 ]; then
    ctx_part="${BRIGHT_YELLOW}󰾆 ${pct_int}%${RESET}"
  else
    ctx_part="${BRIGHT_GREEN}󰾆 ${pct_int}%${RESET}"
  fi
else
  ctx_part="${DIM}󰾆 --%${RESET}"
fi

# 4. Session cost estimate
# Pricing per million tokens (approximate, Sonnet-class):
#   input / cache_read: $0.30/M, cache_write: $1.20/M, output: $1.50/M
total_input=$(echo "$input" | jq -r '.context_window.total_input_tokens // 0')
total_output=$(echo "$input" | jq -r '.context_window.total_output_tokens // 0')
cache_write=$(echo "$input" | jq -r '.context_window.current_usage.cache_creation_input_tokens // 0')
cache_read=$(echo "$input" | jq -r '.context_window.current_usage.cache_read_input_tokens // 0')

cost=$(echo "$total_input $total_output $cache_write $cache_read" | awk '{
  input_tok  = $1; output_tok = $2; cw_tok = $3; cr_tok = $4
  regular = input_tok - cw_tok - cr_tok
  if (regular < 0) regular = 0
  cost = (regular    / 1000000 * 0.30) \
       + (cr_tok     / 1000000 * 0.30) \
       + (cw_tok     / 1000000 * 1.20) \
       + (output_tok / 1000000 * 1.50)
  printf "$%.4f", cost
}')
cost_part="${BRIGHT_YELLOW}󰆒 ${cost}${RESET}"

# 5. 7-day rate-limit % — only when present
week_pct=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty')
if [ -n "$week_pct" ]; then
  week_part="${SEP}${BRIGHT_RED}󰃭 $(printf "%.0f" "$week_pct")%${RESET}"
else
  week_part=""
fi

printf '%s\n' "${dir_part}${SEP}${model_part}${SEP}${ctx_part}${SEP}${cost_part}${week_part}"
