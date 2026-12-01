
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


`python -m uvicorn app.main:app --reload`

`cd C:\oneChoiceAway\frontend
python -m http.server 5500`