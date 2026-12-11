# Browser E2E for the AI generator (developer helper, Linux/macOS)

Not needed for the demo. It starts a FAKE Gemini server (`fake_gemini.py`), the backend
pointed at it (`GEMINI_API_BASE_URL`) and the frontend, then drives Chromium with Playwright:

    e2e/start_servers.sh        # needs PostgreSQL + a working backend .env
    node e2e/ai-e2e.js          # generator page (19 checks)
    node e2e/ai-play-e2e.js     # play mode (16 checks)
    node e2e/friends-e2e.js     # friends + privacy (16 checks)
    # both need Node + the `playwright` package + Chromium

No real Gemini key or quota is used. The portable test suite is `pytest` in feature-story-api.
