"""Play mode for AI stories: rules, secrets and ownership (Gemini is faked)."""
import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.test_ai import (  # reuse the fake Gemini helpers
    BODY, gemini, gemini_ok, make_story, other_user, user,
)

client = TestClient(app)
__all__ = ["gemini", "other_user", "user"]


def new_story(headers, **kw) -> int:
    r = client.post("/ai/generate-story", json={**BODY, **kw}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def url(story_id, tail=""):
    return f"/ai/my-stories/{story_id}/play{tail}"


def start(headers, story_id):
    r = client.post(url(story_id), headers=headers)
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def story(gemini, user):
    return new_story(user["headers"])


# -------------------------------------------------------- auth + ownership
def test_play_endpoints_require_authentication(story):
    assert client.post(url(story)).status_code == 401
    assert client.get(url(story)).status_code == 401
    assert client.post(url(story, "/search")).status_code == 401
    assert client.post(url(story, "/move"), json={"scene": 1}).status_code == 401
    assert client.post(url(story, "/accuse"), json={"suspect": 0}).status_code == 401
    assert client.delete(url(story)).status_code == 401


def test_only_the_owner_can_play(story, other_user, user):
    start(user["headers"], story)
    h = other_user["headers"]
    assert client.post(url(story), headers=h).status_code == 404
    assert client.get(url(story), headers=h).status_code == 404
    assert client.post(url(story, "/search"), headers=h).status_code == 404
    assert client.post(url(story, "/move"), json={"scene": 1}, headers=h).status_code == 404
    assert client.post(url(story, "/accuse"), json={"suspect": 0}, headers=h).status_code == 404
    assert client.delete(url(story), headers=h).status_code == 404
    # ...and the owner's progress was not touched
    assert client.get(url(story), headers=user["headers"]).json()["clues"] == []


def test_unknown_story_and_malformed_id(user):
    assert client.post(url(99999), headers=user["headers"]).status_code == 404
    assert client.post(url("abc"), headers=user["headers"]).status_code == 422


def test_get_before_start_is_404(story, user):
    assert client.get(url(story), headers=user["headers"]).status_code == 404


# ------------------------------------------------------------------- start
def test_start_state_and_no_spoilers(story, user):
    state = start(user["headers"], story)
    assert state["status"] == "active" and state["moves_count"] == 0
    assert state["scene"]["title"] == "The Library" and state["scene"]["clues_here"] == 2
    assert [m["title"] for m in state["moves"]] == ["The Garden", "The Kitchen", "The Cellar"]
    assert state["clues"] == [] and state["total_clues"] == 6
    assert len(state["suspects"]) == 4 and state["min_clues_to_accuse"] == 3
    assert state["can_accuse"] is False and state["result"] is None
    text = json.dumps(state)
    assert "arrested at dawn" not in text and "prove it" not in text      # ending / explanation
    assert "Relevance" not in text and "Places the glove owner" not in text


def test_start_is_idempotent_and_resumes(story, user):
    h = user["headers"]
    start(h, story)
    client.post(url(story, "/move"), json={"scene": 2}, headers=h)
    again = start(h, story)
    assert again["scene"]["title"] == "The Kitchen" and again["moves_count"] == 1


def test_old_story_without_locations_is_read_only(gemini, user):
    from app.database import SessionLocal
    from app.models.ai_story import AIStory

    old = make_story()
    old.pop("scenes")
    for c in old["clues"]:
        c.pop("scene")
    with SessionLocal() as db:
        row = AIStory(user_id=user["id"], prompt="old story from before play mode", difficulty="easy",
                      suspect_count=4, title="Old", content=old, model="m")
        db.add(row); db.commit(); db.refresh(row)
        old_id = row.id
    assert client.get(f"/ai/my-stories/{old_id}", headers=user["headers"]).json()["playable"] is False
    r = client.post(url(old_id), headers=user["headers"])
    assert r.status_code == 409 and "Generate a new story" in r.json()["detail"]


# ----------------------------------------------------------- search / move
def test_search_finds_clues_of_the_current_location_only(story, user):
    h = user["headers"]
    start(h, story)
    first = client.post(url(story, "/search"), headers=h).json()
    assert [c["number"] for c in first["clues"]] == [1] and first["scene"]["clues_left"] == 1
    assert "You found a clue" in first["message"]
    second = client.post(url(story, "/search"), headers=h).json()
    assert [c["number"] for c in second["clues"]] == [1, 5] and second["scene"]["clues_left"] == 0
    nothing = client.post(url(story, "/search"), headers=h)
    assert nothing.status_code == 409 and "nothing more" in nothing.json()["detail"]

    client.post(url(story, "/move"), json={"scene": 1}, headers=h)
    garden = client.post(url(story, "/search"), headers=h).json()
    assert [c["number"] for c in garden["clues"]] == [1, 2, 5]      # clue 2 lives in the garden
    assert all(c["relevance"] is None for c in garden["clues"])


def test_move_rules(story, user):
    h = user["headers"]
    start(h, story)
    state = client.post(url(story, "/move"), json={"scene": 3}, headers=h).json()
    assert state["scene"]["title"] == "The Cellar" and state["moves_count"] == 1
    assert {m["title"]: m["visited"] for m in state["moves"]} == {"The Library": True, "The Garden": False, "The Kitchen": False}
    assert client.post(url(story, "/move"), json={"scene": 3}, headers=h).status_code == 409   # already here
    assert client.post(url(story, "/move"), json={"scene": 9}, headers=h).status_code == 422   # no such place
    assert client.post(url(story, "/move"), json={"scene": -1}, headers=h).status_code == 422
    assert client.post(url(story, "/move"), json={"scene": "x"}, headers=h).status_code == 422
    assert client.post(url(story, "/move"), json={"scene": 1, "extra": 1}, headers=h).status_code == 422


# ----------------------------------------------------------------- accuse
def find_three_clues(h, story):
    client.post(url(story, "/search"), headers=h)
    client.post(url(story, "/search"), headers=h)
    client.post(url(story, "/move"), json={"scene": 1}, headers=h)
    return client.post(url(story, "/search"), headers=h).json()


def test_accusation_is_locked_until_three_clues(story, user):
    h = user["headers"]
    start(h, story)
    early = client.post(url(story, "/accuse"), json={"suspect": 1}, headers=h)
    assert early.status_code == 409 and "at least 3" in early.json()["detail"]
    assert client.get(url(story), headers=h).json()["status"] == "active"


def test_correct_accusation_closes_the_case_and_reveals_everything(story, user):
    h = user["headers"]
    start(h, story)
    assert find_three_clues(h, story)["can_accuse"] is True
    state = client.post(url(story, "/accuse"), json={"suspect": 1}, headers=h).json()   # Boris Klein
    assert state["status"] == "completed" and state["can_accuse"] is False
    assert state["result"]["correct"] is True and state["result"]["killer"] == "Boris Klein"
    assert state["result"]["ending"] == "The killer is arrested at dawn."
    assert state["result"]["explanation"] == "The glove and the key prove it."
    assert all(c["relevance"] for c in state["clues"])                   # explanations unlocked
    # the closed case stays closed after a reload
    assert client.get(url(story), headers=h).json()["result"]["correct"] is True


def test_wrong_accusation_ends_without_justice(story, user):
    h = user["headers"]
    start(h, story)
    find_three_clues(h, story)
    state = client.post(url(story, "/accuse"), json={"suspect": 0}, headers=h).json()   # Anna Voss
    assert state["result"]["correct"] is False
    assert state["result"]["accused"] == "Anna Voss" and state["result"]["killer"] == "Boris Klein"
    assert "without justice" in state["result"]["ending"]


def test_closed_case_rejects_further_actions_but_can_restart(story, user):
    h = user["headers"]
    start(h, story)
    find_three_clues(h, story)
    client.post(url(story, "/accuse"), json={"suspect": 1}, headers=h)
    assert client.post(url(story, "/accuse"), json={"suspect": 0}, headers=h).status_code == 409
    assert client.post(url(story, "/search"), headers=h).status_code == 409
    assert client.post(url(story, "/move"), json={"scene": 2}, headers=h).status_code == 409

    assert client.delete(url(story), headers=h).status_code == 204
    fresh = start(h, story)
    assert fresh["status"] == "active" and fresh["clues"] == [] and fresh["moves_count"] == 0
    assert fresh["scene"]["title"] == "The Library"


def test_accuse_input_validation(story, user):
    h = user["headers"]
    start(h, story)
    find_three_clues(h, story)
    assert client.post(url(story, "/accuse"), json={"suspect": 9}, headers=h).status_code == 422
    assert client.post(url(story, "/accuse"), json={"suspect": -1}, headers=h).status_code == 422
    assert client.post(url(story, "/accuse"), json={}, headers=h).status_code == 422
    assert client.get(url(story), headers=h).json()["status"] == "active"


def test_deleting_the_user_story_cascade_is_safe(story, user):
    start(user["headers"], story)
    from app.database import SessionLocal
    from app.models.ai_story import AIStory
    from app.models.ai_story_session import AIStorySession
    from sqlalchemy import select

    with SessionLocal() as db:
        db.delete(db.get(AIStory, story)); db.commit()
        assert db.scalar(select(AIStorySession).where(AIStorySession.story_id == story)) is None


def test_play_mode_costs_no_gemini_calls(story, user, gemini):
    before = len(gemini.fake().requests)
    h = user["headers"]
    start(h, story)
    find_three_clues(h, story)
    client.post(url(story, "/accuse"), json={"suspect": 1}, headers=h)
    assert len(gemini.fake().requests) == before
