"""Tests for the AI story generator. Gemini is replaced by a fake transport, so
no network, no API key and no quota are used; everything else (JWT, validation,
PostgreSQL, ownership) is the real application."""
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import ai_service

client = TestClient(app)
SECRET_KEY_VALUE = "TEST-SECRET-GEMINI-KEY-123"


# --------------------------------------------------------------- helpers
def make_story(suspects: int = 4, killer_index: int = 1) -> dict:
    names = ["Anna Voss", "Boris Klein", "Clara Mendes", "Dmitri Orlov", "Elena Frost", "Felix Hart"][:suspects]
    killer = names[killer_index]
    return {
        "title": "The Locked Library",
        "introduction": "A storm traps everyone in the old library.",
        "setting": "A manor library, 1923.",
        "victim": {"name": "Lord Ashby", "description": "The wealthy owner."},
        "scenes": [
            {"title": "The Library", "description": "Dusty shelves and a locked window."},
            {"title": "The Garden", "description": "Wet grass and muddy paths."},
            {"title": "The Kitchen", "description": "Cold tea and a missing knife."},
            {"title": "The Cellar", "description": "Barrels, cobwebs and one lamp."},
        ],
        "suspects": [
            {"name": n, "description": f"{n} is a guest.", "motive": f"{n} owed money.", "alibi": f"{n} was in the garden."}
            for n in names
        ],
        "clues": [
            {"description": f"A torn glove marked with the initials of {killer.split()[1]}.", "relevance": "Places the glove owner at the scene."},
            {"description": "The window was locked from inside.", "relevance": "The killer had a key."},
            {"description": "Fresh mud on the carpet.", "relevance": "Someone came in from the garden."},
            {"description": "A burnt letter in the fireplace.", "relevance": "Hides a debt."},
            {"description": "A clock stopped at 9:40.", "relevance": "Time of death."},
            {"description": "A missing key.", "relevance": "Opened the safe."},
        ][: suspects + 2],
        "solution": {"killer": killer, "explanation": "The glove and the key prove it."},
        "ending": "The killer is arrested at dawn.",
    }


def _assign_scenes(story: dict) -> dict:
    titles = [sc["title"] for sc in story["scenes"]]
    for i, clue in enumerate(story["clues"]):
        clue["scene"] = titles[i % len(titles)]
    return story


make_story_plain = make_story


def make_story(suspects: int = 4, killer_index: int = 1) -> dict:      # noqa: F811  (adds locations)
    return _assign_scenes(make_story_plain(suspects, killer_index))


def gemini_ok(story: dict | str) -> httpx.Response:
    text = story if isinstance(story, str) else json.dumps(story)
    return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}]})


def gemini_error(code: int, status: str, message: str = "x") -> httpx.Response:
    return httpx.Response(code, json={"error": {"code": code, "status": status, "message": message}})


class FakeGemini:
    """Queue of canned answers + a record of the requests that were sent."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        answer = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(answer, Exception):
            raise answer
        return answer


@pytest.fixture
def gemini(monkeypatch):
    """Configure a key and install a fake Gemini; returns a function to set answers."""
    monkeypatch.setenv("GEMINI_API_KEY", SECRET_KEY_VALUE)
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.1-flash-lite")
    monkeypatch.setenv("AI_MAX_STORIES_PER_HOUR", "50")
    holder = {}

    def install(*answers):
        fake = FakeGemini(*answers)
        monkeypatch.setattr(
            ai_service, "_make_client",
            lambda settings: httpx.Client(transport=httpx.MockTransport(fake)),
        )
        holder["fake"] = fake
        return fake

    install(gemini_ok(make_story()))
    install.fake = lambda: holder["fake"]
    return install


@pytest.fixture
def user(player_user):
    return player_user


@pytest.fixture
def other_user(player_user, make_test_user):
    return make_test_user("fiona")


BODY = {"prompt": "A murder at a ski resort during a blizzard", "difficulty": "medium", "suspect_count": 4}


def generate(headers, **override):
    return client.post("/ai/generate-story", json={**BODY, **override}, headers=headers)


# ------------------------------------------------------------------ auth
def test_endpoints_require_authentication(gemini, user):
    assert client.post("/ai/generate-story", json=BODY).status_code == 401
    assert client.get("/ai/my-stories").status_code == 401
    assert client.get("/ai/my-stories/1").status_code == 401


def test_invalid_token_is_rejected(gemini, user):
    r = client.get("/ai/my-stories", headers={"Authorization": "Bearer nonsense"})
    assert r.status_code == 401


# ------------------------------------------------------------ validation
@pytest.mark.parametrize(
    "override",
    [
        {"prompt": "short"},
        {"prompt": ""},
        {"prompt": "x" * 501},
        {"difficulty": "impossible"},
        {"suspect_count": 2},
        {"suspect_count": 7},
        {"suspect_count": "many"},
        {"unknown": "field"},
    ],
)
def test_input_is_validated(gemini, user, override):
    r = generate(user["headers"], **override)
    assert r.status_code == 422
    assert gemini.fake().requests == []          # nothing was sent to Gemini


def test_difficulty_is_case_insensitive(gemini, user):
    assert generate(user["headers"], difficulty="HARD").status_code == 201


# ------------------------------------------------------------- generation
def test_generate_saves_story_and_hides_the_solution(gemini, user):
    r = generate(user["headers"])
    assert r.status_code == 201
    data = r.json()
    assert data["title"] == "The Locked Library"
    assert len(data["suspects"]) == 4 and len(data["clues"]) == 6
    assert data["solution_revealed"] is False
    assert data["playable"] is True
    assert data["solution"] is None and data["ending"] is None
    assert all(c["relevance"] is None for c in data["clues"])
    # the secret must not appear anywhere in the response text
    assert "Boris Klein is the killer" not in r.text and "arrested at dawn" not in r.text
    assert "explanation" not in data


def test_database_persistence_and_owner(gemini, user):
    from app.database import SessionLocal
    from app.models.ai_story import AIStory

    story_id = generate(user["headers"]).json()["id"]
    with SessionLocal() as db:
        row = db.get(AIStory, story_id)
        assert row.user_id == user["id"]
        assert row.difficulty == "medium" and row.suspect_count == 4
        assert row.content["solution"]["killer"] == "Boris Klein"
        assert row.model == "gemini-3.1-flash-lite"


def test_gemini_request_is_small_and_private(gemini, user):
    generate(user["headers"])
    request = gemini.fake().requests[0]
    # key only in the header, never in the URL or the body
    assert request.headers["x-goog-api-key"] == SECRET_KEY_VALUE
    assert SECRET_KEY_VALUE not in str(request.url)
    body = request.content.decode()
    assert SECRET_KEY_VALUE not in body
    # nothing private about the user is sent
    for private in ("shrek", "@example.com", user["headers"]["Authorization"].split()[1], "TestPassword123"):
        assert private not in body
    sent = json.loads(body)
    assert sent["generationConfig"]["maxOutputTokens"] <= 4096
    assert sent["generationConfig"]["responseMimeType"] == "application/json"
    assert "gemini-3.1-flash-lite:generateContent" in str(request.url)
    assert "ski resort" in body                     # the story idea IS sent


def test_html_in_ai_text_is_stripped(gemini, user):
    story = make_story()
    story["title"] = "<script>alert(1)</script>The Locked Library"
    story["introduction"] = "Dark <img src=x onerror=alert(1)> night."
    gemini(gemini_ok(story))
    data = generate(user["headers"]).json()
    assert "<" not in data["title"] and "<" not in data["introduction"]


@pytest.mark.parametrize("count", [3, 5, 6])
def test_other_suspect_counts(gemini, user, count):
    gemini(gemini_ok(make_story(count, killer_index=2)))
    r = generate(user["headers"], suspect_count=count)
    assert r.status_code == 201 and len(r.json()["suspects"]) == count


# ---------------------------------------------------------------- reveal
def test_get_story_and_reveal(gemini, user):
    story_id = generate(user["headers"]).json()["id"]

    hidden = client.get(f"/ai/my-stories/{story_id}", headers=user["headers"])
    assert hidden.status_code == 200
    assert hidden.json()["solution"] is None and hidden.json()["ending"] is None
    assert "Boris Klein" in [s["name"] for s in hidden.json()["suspects"]]

    shown = client.get(f"/ai/my-stories/{story_id}?reveal=true", headers=user["headers"]).json()
    assert shown["solution_revealed"] is True
    assert shown["solution"]["killer"] == "Boris Klein"
    assert shown["ending"] == "The killer is arrested at dawn."
    assert shown["clues"][0]["relevance"]


# ------------------------------------------------------------- ownership
def test_users_only_see_their_own_stories(gemini, user, other_user):
    mine = generate(user["headers"]).json()["id"]
    theirs = generate(other_user["headers"]).json()["id"]

    assert [s["id"] for s in client.get("/ai/my-stories", headers=user["headers"]).json()] == [mine]
    assert [s["id"] for s in client.get("/ai/my-stories", headers=other_user["headers"]).json()] == [theirs]

    for suffix in ("", "?reveal=true"):
        stolen = client.get(f"/ai/my-stories/{theirs}{suffix}", headers=user["headers"])
        assert stolen.status_code == 404                 # not 403: ids of others look "not found"
    assert client.get(f"/ai/my-stories/{mine}", headers=other_user["headers"]).status_code == 404


def test_unknown_and_malformed_story_ids(gemini, user):
    assert client.get("/ai/my-stories/99999", headers=user["headers"]).status_code == 404
    assert client.get("/ai/my-stories/abc", headers=user["headers"]).status_code == 422


def test_list_is_newest_first_and_paginated(gemini, user):
    ids = [generate(user["headers"]).json()["id"] for _ in range(3)]
    listed = client.get("/ai/my-stories", headers=user["headers"]).json()
    assert [s["id"] for s in listed] == ids[::-1]
    assert "solution" not in listed[0] and "content" not in listed[0]
    page = client.get("/ai/my-stories?limit=1&offset=1", headers=user["headers"]).json()
    assert [s["id"] for s in page] == [ids[1]]
    assert client.get("/ai/my-stories?limit=500", headers=user["headers"]).status_code == 422


# ------------------------------------------------------------ error paths
def test_missing_api_key(gemini, user, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    r = generate(user["headers"])
    assert r.status_code == 503 and "GEMINI_API_KEY" in r.json()["detail"]
    assert gemini.fake().requests == []


def test_paid_only_model_is_refused_without_calling_gemini(gemini, user, monkeypatch):
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.1-pro-preview")
    r = generate(user["headers"])
    assert r.status_code == 503 and "free tier" in r.json()["detail"]
    assert gemini.fake().requests == []


def test_quota_exceeded_is_clear_and_not_retried(gemini, user):
    fake = gemini(gemini_error(429, "RESOURCE_EXHAUSTED", "Quota exceeded"))
    r = generate(user["headers"])
    assert r.status_code == 429 and "quota" in r.json()["detail"].lower()
    assert len(fake.requests) == 1


def test_invalid_api_key_never_echoes_the_key(gemini, user):
    gemini(gemini_error(400, "INVALID_ARGUMENT", f"API key not valid {SECRET_KEY_VALUE}"))
    r = generate(user["headers"])
    assert r.status_code == 503 and SECRET_KEY_VALUE not in r.text


def test_model_not_found(gemini, user):
    gemini(gemini_error(404, "NOT_FOUND"))
    r = generate(user["headers"])
    assert r.status_code == 503 and "GEMINI_MODEL" in r.json()["detail"]


def test_gemini_server_error(gemini, user):
    gemini(gemini_error(503, "UNAVAILABLE"))
    assert generate(user["headers"]).status_code == 502


def test_network_error_and_timeout(gemini, user):
    gemini(httpx.ConnectError("no route to host"))
    assert generate(user["headers"]).status_code == 502
    gemini(httpx.ReadTimeout("slow"))
    assert generate(user["headers"]).status_code == 504


def test_blocked_content(gemini, user):
    gemini(httpx.Response(200, json={"promptFeedback": {"blockReason": "SAFETY"}}))
    assert generate(user["headers"]).status_code == 422


def test_truncated_output_is_invalid(gemini, user):
    gemini(httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "{\"title\": \"x"}]}, "finishReason": "MAX_TOKENS"}]}))
    assert generate(user["headers"]).status_code == 502


def test_invalid_json_retries_once_then_fails_and_saves_nothing(gemini, user):
    fake = gemini(gemini_ok("this is not json"))
    r = generate(user["headers"])
    assert r.status_code == 502
    assert len(fake.requests) == 2                       # 1 call + 1 retry, never more
    assert client.get("/ai/my-stories", headers=user["headers"]).json() == []


def test_invalid_then_valid_succeeds_on_retry(gemini, user):
    fake = gemini(gemini_ok("garbage"), gemini_ok(make_story()))
    assert generate(user["headers"]).status_code == 201
    assert len(fake.requests) == 2


def test_markdown_fenced_json_is_accepted(gemini, user):
    gemini(gemini_ok("```json\n" + json.dumps(make_story()) + "\n```"))
    assert generate(user["headers"]).status_code == 201


def _broken(mutator):
    story = make_story()
    mutator(story)
    return story


@pytest.mark.parametrize(
    "mutator",
    [
        lambda s: s["solution"].update(killer="Somebody Else"),                       # killer is not a suspect
        lambda s: s["solution"].update(killer="Anna Voss and Boris Klein"),           # two culprits
        lambda s: s["suspects"][1].update(name=s["suspects"][0]["name"]),             # duplicate names
        lambda s: s["suspects"][0].update(motive=""),                                 # suspect without motive
        lambda s: s.update(suspects=s["suspects"][:3]),                               # wrong suspect count
        lambda s: s.update(clues=s["clues"][:2]),                                     # too few clues
        lambda s: s["victim"].update(name="Anna Voss"),                               # victim is a suspect
        lambda s: s.pop("ending"),                                                    # missing field
        lambda s: s["clues"][0].update(scene="A Place That Does Not Exist"),          # clue in an unknown location
        lambda s: s.update(scenes=s["scenes"][:2]),                                   # too few locations
        lambda s: s["scenes"][1].update(title=s["scenes"][0]["title"]),               # duplicate location names
        lambda s: s.update(clues=[{"description": "A wet umbrella.", "relevance": "Rain."}] * 5),  # no clue points to the killer
    ],
)
def test_logically_inconsistent_stories_are_rejected(gemini, user, mutator):
    gemini(gemini_ok(_broken(mutator)))
    assert generate(user["headers"]).status_code == 502
    assert client.get("/ai/my-stories", headers=user["headers"]).json() == []


def test_database_error_does_not_crash(gemini, user, monkeypatch):
    from sqlalchemy.exc import SQLAlchemyError
    from sqlalchemy.orm import Session

    def boom(self):
        raise SQLAlchemyError("db down")

    monkeypatch.setattr(Session, "commit", boom)
    r = generate(user["headers"])
    assert r.status_code == 502 and "could not be saved" in r.json()["detail"]


# ----------------------------------------------------------- per-user cap
def test_hourly_limit_is_per_user(gemini, user, other_user, monkeypatch):
    monkeypatch.setenv("AI_MAX_STORIES_PER_HOUR", "2")
    assert generate(user["headers"]).status_code == 201
    assert generate(user["headers"]).status_code == 201
    third = generate(user["headers"])
    assert third.status_code == 429 and "per hour" in third.json()["detail"]
    assert len(gemini.fake().requests) == 2              # the 3rd request never reached Gemini
    assert generate(other_user["headers"]).status_code == 201


# ------------------------------------------------------- existing features
def test_existing_api_still_works(gemini, user):
    assert client.get("/").status_code == 200
    assert client.get("/api/story").status_code == 200
    assert client.get("/auth/me", headers=user["headers"]).status_code == 200
    assert client.post("/api/sessions", json={"player_name": "Shrek"}, headers=user["headers"]).status_code == 201
