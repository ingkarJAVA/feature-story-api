# Shrek: Who Killed the King? - run guide (Windows PowerShell)

## Backend (terminal 1)
```powershell
cd feature-story-api
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env          # then edit .env: DATABASE_URL password, SECRET_KEY, GEMINI_API_KEY
python -c "import secrets; print(secrets.token_hex(32))"     # use as SECRET_KEY
alembic upgrade head                 # creates all tables incl. ai_stories
python -m app.seed
python -m app.seed_investigation
uvicorn app.main:app --reload        # http://127.0.0.1:8000  (docs: /docs)
```
## Frontend (terminal 2)
```powershell
cd frontend
python -m http.server 5500           # open http://127.0.0.1:5500/index.html
```
Do not open the HTML files by double click (CORS blocks file://).
Details of the AI generator and the free-tier limits: `feature-story-api/README.md`.
## Tests
```powershell
cd feature-story-api
pytest -v
```
