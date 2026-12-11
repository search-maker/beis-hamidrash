#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then
  echo "Install Node.js 22 LTS or newer from https://nodejs.org and run again."
  read -r -p "Press Enter to close."
  exit 1
fi
npm ci && npm run deploy -- --yes
read -r -p "Press Enter to close."
