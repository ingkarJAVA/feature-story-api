#!/usr/bin/env bash
# Runs on the hosting platform: points the frontend at the deployed backend.
set -euo pipefail

if [ -z "${API_BASE_URL:-}" ]; then
  echo "ERROR: set the API_BASE_URL environment variable (your backend URL)." >&2
  exit 1
fi

url="${API_BASE_URL%/}"
sed -i "s#API_BASE_URL: \"[^\"]*\"#API_BASE_URL: \"${url}\"#" js/config.js
grep -q "API_BASE_URL: \"${url}\"" js/config.js
echo "Frontend will call: ${url}"
