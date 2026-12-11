#!/bin/bash
# Starts: fake Gemini (:9099), backend (:8000, pointed at the fake), frontend (:5500)
cd "$(dirname "$0")/.."
rm -f /tmp/fake_gemini_requests.jsonl
setsid nohup python3 e2e/fake_gemini.py 9099 >/tmp/fake.log 2>&1 < /dev/null &
cd feature-story-api
GEMINI_API_KEY=FAKE-E2E-KEY GEMINI_API_BASE_URL=http://127.0.0.1:9099/v1beta AI_MAX_STORIES_PER_HOUR=50 \
  setsid nohup python3 -m uvicorn app.main:app --port 8000 >/tmp/uvicorn.log 2>&1 < /dev/null &
cd ../frontend
setsid nohup python3 -m http.server 5500 --bind 127.0.0.1 >/tmp/static.log 2>&1 < /dev/null &
sleep 4
