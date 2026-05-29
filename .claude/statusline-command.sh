#!/usr/bin/env bash
input=$(cat)

# 1. Directory: git repo name if in a git repo, otherwise basename of cwd
repo_name=$(echo "$input" | jq -r '.workspace.repo.name // empty')
if [ -n "$repo_name" ]; then
  dir_part="$repo_name"
else
  cwd=$(echo "$input" | jq -r '.workspace.current_dir // .cwd')
  dir_part=$(basename "$cwd")
fi

# 2. Model display name
model=$(echo "$input" | jq -r '.model.display_name // .model.id // "unknown"')

# 3. Context usage %
used_pct=$(echo "$input" | jq -r '.context_window.used_percentage // empty')
if [ -n "$used_pct" ]; then
  ctx_part=$(printf "ctx:%.0f%%" "$used_pct")
else
  ctx_part="ctx:--"
fi

# 4. Session price estimate
# Pricing per million tokens (approximate, claude-sonnet-4 class):
#   input / cache_read: $0.30/M, cache_write: $1.20/M, output: $1.50/M
total_input=$(echo "$input" | jq -r '.context_window.total_input_tokens // 0')
total_output=$(echo "$input" | jq -r '.context_window.total_output_tokens // 0')
cache_write=$(echo "$input" | jq -r '.context_window.current_usage.cache_creation_input_tokens // 0')
cache_read=$(echo "$input" | jq -r '.context_window.current_usage.cache_read_input_tokens // 0')

cost=$(echo "$total_input $total_output $cache_write $cache_read" | awk '{
  input_tok  = $1
  output_tok = $2
  cw_tok     = $3
  cr_tok     = $4
  # regular input = total_input - cache_write - cache_read
  regular = input_tok - cw_tok - cr_tok
  if (regular < 0) regular = 0
  cost = (regular / 1000000 * 0.30) \
       + (cr_tok   / 1000000 * 0.30) \
       + (cw_tok   / 1000000 * 1.20) \
       + (output_tok / 1000000 * 1.50)
  printf "$%.4f", cost
}')

# 5. 7-day rate-limit % — only when present
week_pct=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty')
if [ -n "$week_pct" ]; then
  week_part=$(printf " | 7d:%.0f%%" "$week_pct")
else
  week_part=""
fi

printf "%s | %s | %s | %s%s\n" "$dir_part" "$model" "$ctx_part" "$cost" "$week_part"
