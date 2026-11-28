#!/usr/bin/env bash
# Saves a secret into .env.local without opening an editor.
#   bash scripts/set-env-key.sh VOYAGE_API_KEY
# The value is typed (or pasted) at a hidden prompt: it is not shown on screen,
# not stored in shell history, and not passed on a command line.
set -euo pipefail

name="${1:-}"
if [[ ! "$name" =~ ^[A-Z][A-Z0-9_]*$ ]]; then
  echo "Usage: bash scripts/set-env-key.sh NAME   (e.g. VOYAGE_API_KEY)" >&2
  exit 1
fi

file="$(cd "$(dirname "$0")/.." && pwd)/.env.local"
touch "$file"

read -rsp "Paste your $name and press Enter (nothing will appear while you paste): " value
echo
value="$(printf '%s' "$value" | tr -d '[:space:]')"
if [[ -z "$value" ]]; then
  echo "Nothing was entered, so .env.local was not changed."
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

echo "Saved $name to .env.local (${#value} characters). Restart the dev server to use it."
