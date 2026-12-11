
# Shrek: Who Killed the King?

An interactive detective story REST API built with **Python**, **FastAPI**, and **Pydantic**.

Players take the role of Shrek and investigate the mysterious death of King Harold. They can explore story scenes, make decisions, discover clues, accuse suspects, and receive different endings depending on their investigation progress.

## Features

- **Story & Scenes:** Create, retrieve, update, and delete story scenes and choices.
- **Player Progress:** Start and manage player sessions, make story choices, and track progress.
- **Investigation:** Manage suspects and clues, discover evidence, and accuse suspects.
- **Multiple Endings:** Get different story endings based on discovered clues and accusation results.
- **Data Validation:** Pydantic schemas validate incoming requests.
- **Error Handling:** The API returns appropriate HTTP status codes for invalid or conflicting operations.

## Technologies

- Python
- FastAPI
- Pydantic
- PostgreSQL + SQLAlchemy ORM + Alembic (Story module)
- Uvicorn
- Pytest
- Python dictionaries (Investigation and Progress modules, until migrated)

## Database Setup (PostgreSQL) — Windows PowerShell

1. Install dependencies (Python 3.11):
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
2. Create the two databases (enter your password when `psql` asks):
   ```powershell
   psql -U postgres -c "CREATE DATABASE shrek_story_test_db;"
   ```
   (`shrek_story_db` already exists.)
3. Create your `.env` file and put your own password in it (never commit it):
   ```powershell
   copy .env.example .env
   notepad .env
   ```
4. Create the tables and load the original story data:
   ```powershell
   alembic upgrade head
   python -m app.seed
   ```
   `python -m app.seed` is safe to run again; it never duplicates data.
5. Run the API: `uvicorn app.main:app --reload` and open http://127.0.0.1:8000/docs
6. Run the tests: `pytest -v`
   Story tests use `TEST_DATABASE_URL` (a separate database that is wiped on each run).

### Shared database for the team
All modules must use `app/database.py` (`Base`, `engine`, `get_db`). New models go in
`app/models/` and must be imported in `app/models/__init__.py`. Create new migrations with
`alembic revision --autogenerate -m "message"`, then `alembic upgrade head`.

### Notes
- New IDs (`scene_16`, `choice_31`, ...) come from PostgreSQL sequences, so they are unique
  after restarts and concurrent requests, and are never reused.
- `app/data/story_data.py` is kept as the source of the seed data and because the Progress
  module still reads it until Student 3 migrates it to the database.

## Project Structure

```text
oneChoiceAway/
│
├── app/
│   ├── data/
│   │   ├── investigation_data.py
│   │   ├── progress_data.py
│   │   └── story_data.py
│   │
│   ├── routers/
│   │   ├── investigation.py
│   │   ├── progress.py
│   │   └── story.py
│   │
│   ├── schemas/
│   │   ├── investigation.py
│   │   ├── progress.py
│   │   └── story.py
│   │
│   ├── services/
│   │   ├── investigation_service.py
│   │   ├── progress_service.py
│   │   └── story_service.py
│   │
│   ├── models/story.py, database.py, seed.py
│   └── main.py
│
├── tests/
│   ├── test_investigation.py
│   ├── test_progress.py
│   └── test_story_api.py
│
├── alembic/            (migrations)
├── alembic.ini
├── .env.example
├── requirements.txt
└── README.md
```

## Installation

1. Clone the repository:

```bash
git clone <repository-url>
```

2. Navigate to the project directory:

```bash
cd oneChoiceAway
```

3. Create and activate a virtual environment (recommended):

```bash
python -m venv venv
```

Windows PowerShell:

```powershell
.\venv\Scripts\Activate.ps1
```

4. Install dependencies:

```bash
pip install -r requirements.txt
```

## Run the Application

Start the development server:

```bash
uvicorn app.main:app --reload
```

The API will be available at:

`http://127.0.0.1:8000`

Interactive API documentation (Swagger UI):

`http://127.0.0.1:8000/docs`

## Main API Endpoints

All API endpoints use the `/api` prefix.

### Story & Scenes

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/story` | Get story information |
| GET | `/api/scenes` | Get all scenes |
| GET | `/api/scenes/{scene_id}` | Get a scene |
| POST | `/api/scenes` | Create a scene |
| PATCH | `/api/scenes/{scene_id}` | Update a scene |
| DELETE | `/api/scenes/{scene_id}` | Delete a scene |
| GET | `/api/scenes/{scene_id}/choices` | Get choices for a scene |
| POST | `/api/scenes/{scene_id}/choices` | Create a choice |
| PATCH | `/api/choices/{choice_id}` | Update a choice |
| DELETE | `/api/choices/{choice_id}` | Delete a choice |

### Investigation

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/suspects` | Get suspects |
| POST | `/api/suspects` | Create a suspect |
| GET | `/api/suspects/{suspect_id}` | Get a suspect |
| PATCH | `/api/suspects/{suspect_id}` | Update a suspect |
| DELETE | `/api/suspects/{suspect_id}` | Delete a suspect |
| GET | `/api/clues` | Get clues |
| POST | `/api/clues` | Create a clue |
| GET | `/api/clues/{clue_id}` | Get a clue |
| PATCH | `/api/clues/{clue_id}` | Update a clue |
| DELETE | `/api/clues/{clue_id}` | Delete a clue |
| POST | `/api/investigations/{session_id}/discover` | Discover a clue |
| POST | `/api/investigations/{session_id}/accuse` | Accuse a suspect |

### Player Progress & Endings

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/sessions` | Start a player session |
| GET | `/api/sessions/{session_id}` | Get player progress |
| PATCH | `/api/sessions/{session_id}` | Update player information |
| DELETE | `/api/sessions/{session_id}` | Delete a session |
| POST | `/api/sessions/{session_id}/choices` | Submit a story choice |
| GET | `/api/sessions/{session_id}/ending` | Calculate and retrieve the ending |

## Running Tests

Run the complete test suite:

```bash
pytest -v
```

The tests cover API functionality, validation, successful operations, and error scenarios.

## Data Storage

This project uses in-memory Python dictionaries to store story data, clues, suspects, and player sessions.

**Note:** Data is not stored permanently. It is reset when the application process restarts.

## Team Project

Developed as a collaborative REST API project using FastAPI and Python.


## Authentication and Authorization

The application implements secure user authentication and authorization using JWT access tokens, Argon2 password hashing, role-based access control, and resource ownership.

### Authentication Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a new user |
| POST | `/auth/login` | Authenticate and receive a JWT access token |
| GET | `/auth/me` | Retrieve the authenticated user's information |

Protected endpoints require the following HTTP header:

`Authorization: Bearer <access_token>`

### Authorization

The application supports two user roles:

- **User:** Can create game sessions and access, modify, or delete their own sessions.
- **Admin:** Can additionally create, update, and delete shared story content, including scenes, choices, suspects, and clues.

All game sessions are protected by resource ownership. Users, including administrators, cannot access another user's game session.

Public story, scene, choice, suspect, and clue retrieval endpoints remain accessible without authentication.

### HTTP Status Codes

| Status | Description |
|---|---|
| 401 Unauthorized | Missing, invalid, or expired authentication token |
| 403 Forbidden | Insufficient permissions or incorrect resource ownership |
| 404 Not Found | Requested resource does not exist |
| 409 Conflict | Duplicate resource or conflicting operation |
| 422 Unprocessable Entity | Invalid request data |

### Database Migrations

Apply the latest database migrations:

`alembic upgrade head`

Migration 0007 introduces the relationship between users and game sessions through the `user_id` foreign key.

### Testing

The project uses pytest and FastAPI TestClient with a separate PostgreSQL test database.

Configure `TEST_DATABASE_URL` in the local `.env` file before running tests. The test database must be different from the main application database because test fixtures reset its contents.

Run the complete test suite:

`python -m pytest -q`

The test suite covers:

- User registration and password hashing
- Duplicate user prevention
- Login and JWT validation
- Protected endpoints
- Resource ownership
- Role-based authorization
- Unauthorized modification and deletion attempts
- Story and scene management
- Investigation functionality
- Player progress and endings

**Test results: 208 passed, 0 failed.**

## AI Detective Story Generator (Google Gemini, FREE tier only)

Logged-in players describe a mystery, pick a difficulty (Easy / Medium / Hard) and 3-6 suspects,
and the AI writes a brand-new detective story (title, introduction, setting, victim, 4-5 locations,
suspects with motive and alibi, clues, solution, ending). A story can be **read** or **played like the
main game** (play mode): visit locations, search them for clues, study the suspects and accuse the
killer. The solution, the ending and the explanation of each clue stay **hidden on the server**
until the case is closed (or the player asks to reveal them in reading mode).

**Play mode costs no Gemini tokens.** The AI writes the case once; every move, search and accusation
is decided by plain rules in `app/services/ai_play_service.py` and saved in PostgreSQL
(`ai_story_sessions`, one row per player and story). Rules: you start in the first location and can
go to any other; "search" finds the next hidden clue of the CURRENT location; at least 3 clues are
needed before you can accuse; one accusation closes the case (correct = the story's ending, wrong =
"the case goes cold"); "Play again" resets the progress. Stories generated before play mode existed
have no locations and stay read-only: generate a new one to play it.

### Setup (Windows PowerShell)
1. Install dependencies (no new packages: it uses `httpx`, which is already in `requirements.txt`):
   ```powershell
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
2. Get a FREE key: open https://aistudio.google.com/apikey and create a key in a project
   **without billing**. Never enable billing for it: the free tier applies only to projects
   without billing, and this app has no way to check that for you.
3. Put the key in `.env` (never commit `.env`, never put the key in the frontend):
   ```powershell
   notepad .env
   ```
   ```
   GEMINI_API_KEY=your-key-here
   GEMINI_MODEL=gemini-3.1-flash-lite
   AI_MAX_STORIES_PER_HOUR=5
   ```
   `GEMINI_MODEL` defaults to `gemini-3.1-flash-lite` (listed as free on Google's pricing page).
   Models that Google lists as paid-only (`*-pro*`, `gemini-4-carbon`, `gemini-4-neon`,
   `gemini-4-argon`) are refused by the backend on purpose.
4. Run the migration (creates `ai_stories` and `ai_story_sessions`; no existing table is changed):
   ```powershell
   alembic upgrade head
   ```
5. Start the backend and the frontend (two terminals):
   ```powershell
   uvicorn app.main:app --reload                     # in feature-story-api
   python -m http.server 5500                        # in frontend
   ```
   Open http://127.0.0.1:5500 , sign in and choose **AI Stories** in the menu.

### Endpoints (all need `Authorization: Bearer <JWT>`)
| Method | Path | What it does |
|---|---|---|
| POST | `/ai/generate-story` | Body `{prompt (10-500 chars), difficulty: easy\|medium\|hard, suspect_count: 3-6}`. Creates and saves a story, returns it WITHOUT solution, ending and clue relevance (201). |
| GET | `/ai/my-stories` | The caller's stories, newest first (`?limit=1..50&offset=`). |
| GET | `/ai/my-stories/{id}` | One of the caller's stories. Add `?reveal=true` to include the solution, ending and clue relevance. Somebody else's id returns 404. |

Play mode (same JWT; only the owner of the story, anyone else gets 404):

| Method | Path | What it does |
|---|---|---|
| POST | `/ai/my-stories/{id}/play` | Start playing, or resume where you stopped. Returns the game state. |
| GET | `/ai/my-stories/{id}/play` | Current state (404 if not started). |
| POST | `/ai/my-stories/{id}/play/search` | Search the current location for the next clue. |
| POST | `/ai/my-stories/{id}/play/move` | Body `{scene: index}`: go to another location. |
| POST | `/ai/my-stories/{id}/play/accuse` | Body `{suspect: index}`: accuse (needs 3 clues); closes the case and reveals the solution. |
| DELETE | `/ai/my-stories/{id}/play` | Throw away the progress (204). |

Errors: 401 no/invalid token, 422 invalid input, 429 free Gemini quota used up or hourly cap reached,
503 key missing/rejected or model not free, 502/504 Gemini down, timeout or invalid AI output,
422 content declined by Gemini.

### How to test it
* Automated (no key, no network, no quota; Gemini is replaced by a fake transport):
  ```powershell
  pytest tests/test_ai.py tests/test_ai_play.py -v      # 65 tests
  pytest -v                       # whole project
  ```
* Manually with a real key: sign in, open **AI Stories**, write an idea, press **Generate Story**
  (takes about 5-30 seconds), read the suspects and clues, then press **Play** to investigate it, or **Reveal the solution** to just read the answer. Playing: search the first location, go to others, find 3+ clues, accuse a suspect.
  Swagger (http://127.0.0.1:8000/docs): log in with the green **Authorize** button, then call the endpoints.

### Free-tier limitations
* Google limits the free tier per project (requests per minute and per day) and may change the
  limits and the list of free models at any time; see the "Rate limits" page in Google AI Studio.
  When the quota is used up the API answers `429` with a clear message. There is **no paid fallback**.
* On the free tier Google may use the content you send to improve its products, so the app sends only
  the story idea, the difficulty and the number of suspects: never names, e-mails, passwords or tokens.
  Do not type personal data into the story idea.
* To save quota: one short request per story (output limit 4096 tokens; playing it afterwards uses no tokens), at most one retry and only
  when the AI answer was invalid, and a per-user cap (`AI_MAX_STORIES_PER_HOUR`, default 5).
* AI output is validated (exactly one killer who is one of the suspects, unique names, every suspect
  has a motive, at least one clue mentions the killer). An invalid story is never saved.
* The stories are written in the language of the idea (English, Russian, Kazakh ...) but quality
  varies with the model.

## Friends and story privacy

Players can find each other by username, become friends and **read** each other's generated stories.

How it works
1. **Find people:** `GET /friends/search?q=` (at least 2 characters, part of a username, case-insensitive).
   Only `id`, `username` and the relationship are returned, never e-mail or role.
2. **Send a request** with `POST /friends/requests {username}`. The other person must **accept** it
   (`POST /friends/requests/{id}/accept`), or can decline it. You can cancel your own request. If the other
   person had already asked you, sending a request back accepts theirs.
3. **Friends can read** each other's stories (`GET /friends/{friend_id}/stories`, and one story with
   `GET /friends/{friend_id}/stories/{story_id}`, `?reveal=true` shows the solution). Reading is read-only:
   a friend cannot edit, delete, play or change the privacy of your stories. Not friends, or only a pending
   request, gives `403`. Removing a friend (`DELETE /friends/{user_id}`) closes the door at once.
4. **Privacy** (stories are readable by friends by default; you decide):
   * one story: `PATCH /ai/my-stories/{id}/privacy {is_private: true}` (switch "Private story" on the AI Stories page)
   * all stories: `PATCH /friends/privacy {stories_private: true}` (switch "Hide all my stories from friends"
     on the Friends page; `GET /friends/privacy` reads it)

   A private story is not listed and `404`s exactly like a story that does not exist. The owner always sees
   everything.

| Method | Path | What it does |
|---|---|---|
| GET | `/friends/search?q=` | Find users by part of a username (max 10). |
| POST | `/friends/requests` | Body `{username}`: send a friend request. |
| GET | `/friends/requests` | `{incoming, outgoing}` pending requests. |
| POST | `/friends/requests/{id}/accept` | Accept (only the person who received it). |
| DELETE | `/friends/requests/{id}` | Decline (receiver) or cancel (sender). |
| GET | `/friends` | Your friends. |
| DELETE | `/friends/{user_id}` | Remove a friend. |
| GET | `/friends/{user_id}/stories` | The stories that friend lets you read (+ `all_hidden`). |
| GET | `/friends/{user_id}/stories/{story_id}` | Read one (`?reveal=true`). |
| GET / PATCH | `/friends/privacy` | The "hide all my stories" switch. |
| PATCH | `/ai/my-stories/{id}/privacy` | Make one of your stories private / visible. |

Run the migration (`alembic upgrade head`): it adds the tables `friendships` and `user_settings` and the column
`ai_stories.is_private` (default false). Tests: `pytest tests/test_friends.py -v` (22 tests).
In the browser: **Friends** in the menu (search, requests, friend list, privacy) and **Read stories** next to a friend.

