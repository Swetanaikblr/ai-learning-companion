#!/usr/bin/env bash
# Saves a secret into .env.local without opening an editor.
#
#   bash scripts/set-env-key.sh VOYAGE_API_KEY          # paste at a hidden prompt
#   bash scripts/set-env-key.sh VOYAGE_API_KEY --clip   # read the key you just copied (macOS clipboard)
#
# The value is never shown on screen, not stored in shell history, and not
# passed on a command line. Values that don't look like the named key are
# refused, so pasting the wrong thing can't break the app.
set -euo pipefail

name="${1:-}"
if [[ ! "$name" =~ ^[A-Z][A-Z0-9_]*$ ]]; then
  echo "✖ Put the setting's NAME after the script, not the key itself." >&2
  echo "  Example: bash scripts/set-env-key.sh SUPABASE_SECRET_KEY --clip" >&2
  exit 1
fi

file="$(cd "$(dirname "$0")/.." && pwd)/.env.local"
touch "$file"

if [[ "${2:-}" == "--clip" ]]; then
  value="$(pbpaste)"
else
  read -rsp "Paste your $name and press Enter (nothing will appear while you paste): " value
  echo
fi
value="$(printf '%s' "$value" | tr -d '[:space:]')"
if [[ -z "$value" ]]; then
  echo "✖ Nothing was entered, so .env.local was not changed."
  exit 1
fi

# What each known key starts with (an anti-mistake check, not a security check).
case "$name" in
  SUPABASE_SECRET_KEY) prefix='sb_secret_' ;;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) prefix='sb_publishable_' ;;
  ANTHROPIC_API_KEY) prefix='sk-ant-' ;;
  VOYAGE_API_KEY) prefix='pa-' ;;
  GEMINI_API_KEY) prefix='AQ.|AIza' ;;
  GROQ_API_KEY) prefix='gsk_' ;;
  YOUTUBE_API_KEY) prefix='AIza|AQ.' ;;
  *) prefix='' ;;
esac
if [[ -n "$prefix" && ! "$value" =~ ^(${prefix//./\\.}) ]]; then
  echo "✖ That doesn't look like a $name (it should start with ${prefix//|/ or }). Nothing was changed."
  echo "  Copy the key itself first (use the copy icon next to it), then try again."
  exit 1
fi

NAME="$name" VALUE="$value" node -e '
  const fs = require("fs");
  const file = process.argv[1];
  const { NAME, VALUE } = process.env;
  const text = fs.readFileSync(file, "utf8");
  const line = new RegExp("^" + NAME + "=.*$", "m");
  const next = line.test(text)
    ? text.replace(line, () => `${NAME}=${VALUE}`)
    : `${text.replace(/\n*$/, "\n")}${NAME}=${VALUE}\n`;
  fs.writeFileSync(file, next);
' "$file"

echo "✔ Saved $name to .env.local (${#value} characters, starts ${value:0:10}…). Restart the app to use it."
