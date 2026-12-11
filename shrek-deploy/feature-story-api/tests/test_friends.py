"""Friends, friend requests, reading friends' stories, and privacy."""
import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.test_ai import BODY, gemini, gemini_ok, make_story, other_user, user  # noqa: F401

client = TestClient(app)


@pytest.fixture
def third(user, make_test_user):
    return make_test_user("donkey")


def send(h, username):
    return client.post("/friends/requests", json={"username": username}, headers=h)


def befriend(a, b):
    """a asks, b accepts."""
    assert send(a["headers"], b["username"]).status_code == 201
    rid = client.get("/friends/requests", headers=b["headers"]).json()["incoming"][0]["id"]
    assert client.post(f"/friends/requests/{rid}/accept", headers=b["headers"]).status_code == 200


def story_of(person, **kw) -> int:
    r = client.post("/ai/generate-story", json={**BODY, **kw}, headers=person["headers"])
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture
def me(user):
    return {**user, "username": "shrek"}


@pytest.fixture
def fiona(other_user):
    return {**other_user, "username": "fiona"}


# ------------------------------------------------------------------- auth
def test_everything_needs_a_token(user):
    for method, path, body in [
        ("get", "/friends", None), ("get", "/friends/search?q=fi", None), ("get", "/friends/requests", None),
        ("post", "/friends/requests", {"username": "fiona"}), ("post", "/friends/requests/1/accept", None),
        ("delete", "/friends/requests/1", None), ("delete", "/friends/1", None),
        ("get", "/friends/1/stories", None), ("get", "/friends/1/stories/1", None),
        ("get", "/friends/privacy", None), ("patch", "/friends/privacy", {"stories_private": True}),
        ("patch", "/ai/my-stories/1/privacy", {"is_private": True}),
    ]:
        r = getattr(client, method)(path, **({"json": body} if body is not None else {}))
        assert r.status_code == 401, (method, path, r.status_code)


# ----------------------------------------------------------------- search
def test_search_finds_people_by_part_of_username(me, fiona, third, make_test_user):
    make_test_user("donna")
    names = lambda q: [u["username"] for u in client.get(f"/friends/search?q={q}", headers=me["headers"]).json()]
    assert names("fio") == ["fiona"]
    assert names("FIO") == ["fiona"]                       # case-insensitive
    assert names("don") == ["donkey", "donna"]             # alphabetical
    assert names("shrek") == []                            # never yourself
    assert names("zzz") == []


def test_search_never_leaks_private_fields(me, fiona):
    result = client.get("/friends/search?q=fiona", headers=me["headers"]).json()[0]
    assert set(result) == {"id", "username", "relationship"}


def test_search_input_rules(me):
    assert client.get("/friends/search?q=a", headers=me["headers"]).status_code == 422     # too short
    assert client.get("/friends/search?q=", headers=me["headers"]).status_code == 422
    assert client.get("/friends/search?q=" + "x" * 31, headers=me["headers"]).status_code == 422


def test_search_wildcards_are_plain_text(me, fiona, third):
    for q in ["%%", "__", "f%a", "\\\\"]:
        assert client.get("/friends/search", params={"q": q}, headers=me["headers"]).json() == [], q


def test_search_shows_relationship(me, fiona, third):
    rel = lambda h, q: client.get(f"/friends/search?q={q}", headers=h).json()[0]["relationship"]
    assert rel(me["headers"], "fiona") == "none"
    send(me["headers"], "fiona")
    assert rel(me["headers"], "fiona") == "request_sent"
    assert rel(fiona["headers"], "shrek") == "request_received"
    befriend(third, me)
    assert rel(me["headers"], "donkey") == "friend"


def test_deactivated_users_are_not_found(me, fiona):
    from app.database import SessionLocal
    from app.models.user import User

    with SessionLocal() as db:
        db.query(User).filter(User.username == "fiona").update({"is_active": False}); db.commit()
    assert client.get("/friends/search?q=fiona", headers=me["headers"]).json() == []
    assert send(me["headers"], "fiona").status_code == 404


# ---------------------------------------------------------------- requests
def test_request_accept_flow(me, fiona):
    r = send(me["headers"], "FIONA")                       # username match ignores case
    assert r.status_code == 201 and r.json() == {"status": "pending", "friend": {"id": fiona["id"], "username": "fiona"}}
    assert client.get("/friends", headers=me["headers"]).json() == []            # not friends yet

    out = client.get("/friends/requests", headers=me["headers"]).json()
    assert [x["user"]["username"] for x in out["outgoing"]] == ["fiona"] and out["incoming"] == []
    inc = client.get("/friends/requests", headers=fiona["headers"]).json()
    assert [x["user"]["username"] for x in inc["incoming"]] == ["shrek"]

    rid = inc["incoming"][0]["id"]
    assert client.post(f"/friends/requests/{rid}/accept", headers=me["headers"]).status_code == 404   # the sender cannot accept
    accepted = client.post(f"/friends/requests/{rid}/accept", headers=fiona["headers"])
    assert accepted.status_code == 200 and accepted.json()["username"] == "shrek"

    assert [f["username"] for f in client.get("/friends", headers=me["headers"]).json()] == ["fiona"]
    assert [f["username"] for f in client.get("/friends", headers=fiona["headers"]).json()] == ["shrek"]
    assert client.get("/friends/requests", headers=me["headers"]).json() == {"incoming": [], "outgoing": []}
    assert client.post(f"/friends/requests/{rid}/accept", headers=fiona["headers"]).status_code == 404   # only once


def test_request_validation_and_conflicts(me, fiona):
    assert send(me["headers"], "shrek").status_code == 400            # yourself
    assert send(me["headers"], "nobody_here").status_code == 404
    assert client.post("/friends/requests", json={}, headers=me["headers"]).status_code == 422
    assert client.post("/friends/requests", json={"username": "  "}, headers=me["headers"]).status_code == 422
    assert client.post("/friends/requests", json={"username": "fiona", "x": 1}, headers=me["headers"]).status_code == 422
    assert send(me["headers"], "fiona").status_code == 201
    assert send(me["headers"], "fiona").status_code == 409            # already asked
    befriend_row = client.get("/friends/requests", headers=fiona["headers"]).json()["incoming"][0]["id"]
    client.post(f"/friends/requests/{befriend_row}/accept", headers=fiona["headers"])
    assert send(me["headers"], "fiona").status_code == 409            # already friends
    assert send(fiona["headers"], "shrek").status_code == 409


def test_asking_back_accepts_the_other_request(me, fiona):
    send(me["headers"], "fiona")
    r = send(fiona["headers"], "shrek")
    assert r.status_code == 201 and r.json()["status"] == "accepted"
    assert [f["username"] for f in client.get("/friends", headers=me["headers"]).json()] == ["fiona"]


def test_decline_cancel_and_ask_again(me, fiona):
    send(me["headers"], "fiona")
    rid = client.get("/friends/requests", headers=fiona["headers"]).json()["incoming"][0]["id"]
    assert client.delete(f"/friends/requests/{rid}", headers=fiona["headers"]).status_code == 204     # decline
    assert client.get("/friends/requests", headers=me["headers"]).json()["outgoing"] == []
    assert send(me["headers"], "fiona").status_code == 201                                           # may ask again
    rid = client.get("/friends/requests", headers=me["headers"]).json()["outgoing"][0]["id"]
    assert client.delete(f"/friends/requests/{rid}", headers=me["headers"]).status_code == 204       # cancel
    assert client.delete(f"/friends/requests/{rid}", headers=me["headers"]).status_code == 404


def test_strangers_cannot_touch_other_peoples_requests(me, fiona, third):
    send(me["headers"], "fiona")
    rid = client.get("/friends/requests", headers=fiona["headers"]).json()["incoming"][0]["id"]
    assert client.post(f"/friends/requests/{rid}/accept", headers=third["headers"]).status_code == 404
    assert client.delete(f"/friends/requests/{rid}", headers=third["headers"]).status_code == 404
    assert len(client.get("/friends/requests", headers=fiona["headers"]).json()["incoming"]) == 1


def test_remove_friend_works_from_either_side(me, fiona, third):
    befriend(me, fiona)                                    # me asked, fiona accepted
    assert client.delete(f"/friends/{me['id']}", headers=fiona["headers"]).status_code == 204   # the ACCEPTER removes
    assert client.get("/friends", headers=me["headers"]).json() == []
    assert client.get("/friends", headers=fiona["headers"]).json() == []
    assert client.delete(f"/friends/{me['id']}", headers=fiona["headers"]).status_code == 404   # already gone
    befriend(me, fiona)
    assert client.delete(f"/friends/{fiona['id']}", headers=me["headers"]).status_code == 204   # the ASKER removes
    assert client.delete(f"/friends/{third['id']}", headers=me["headers"]).status_code == 404   # never friends


# ----------------------------------------------------------- reading stories
def test_friends_can_read_but_strangers_cannot(gemini, me, fiona, third):
    mine = story_of(me)
    assert client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).status_code == 403     # not friends
    assert client.get(f"/friends/{me['id']}/stories/{mine}", headers=fiona["headers"]).status_code == 403
    send(fiona["headers"], "shrek")                                                                      # pending is not enough
    assert client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).status_code == 403
    rid = client.get("/friends/requests", headers=me["headers"]).json()["incoming"][0]["id"]
    client.post(f"/friends/requests/{rid}/accept", headers=me["headers"])

    listed = client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).json()
    assert listed["friend"] == {"id": me["id"], "username": "shrek"} and listed["all_hidden"] is False
    assert [s["id"] for s in listed["stories"]] == [mine]
    assert "content" not in listed["stories"][0] and "solution" not in listed["stories"][0]

    full = client.get(f"/friends/{me['id']}/stories/{mine}", headers=fiona["headers"]).json()
    assert full["title"] and len(full["suspects"]) == 4
    assert full["solution"] is None and full["ending"] is None                                           # spoilers stay hidden
    shown = client.get(f"/friends/{me['id']}/stories/{mine}?reveal=true", headers=fiona["headers"]).json()
    assert shown["solution"]["killer"] == "Boris Klein"

    # a third person who is not my friend still gets nothing, and I cannot read "friends" I do not have
    assert client.get(f"/friends/{me['id']}/stories/{mine}", headers=third["headers"]).status_code == 403
    assert client.get(f"/friends/{third['id']}/stories", headers=me["headers"]).status_code == 403
    assert client.get("/friends/99999/stories", headers=me["headers"]).status_code == 403              # unknown id looks the same
    assert client.get(f"/friends/{me['id']}/stories", headers=me["headers"]).status_code == 403        # not "yourself" here


def test_friend_sees_only_that_friends_stories(gemini, me, fiona, third):
    befriend(me, fiona); befriend(third, fiona)
    a = story_of(me); b = story_of(third)
    ids = lambda f: [s["id"] for s in client.get(f"/friends/{f['id']}/stories", headers=fiona["headers"]).json()["stories"]]
    assert ids(me) == [a] and ids(third) == [b]
    # my story id requested through another friend's path is not found
    assert client.get(f"/friends/{third['id']}/stories/{a}", headers=fiona["headers"]).status_code == 404


def test_friend_cannot_change_play_or_delete_my_story(gemini, me, fiona):
    befriend(me, fiona)
    sid = story_of(me)
    assert client.get(f"/ai/my-stories/{sid}", headers=fiona["headers"]).status_code == 404
    assert client.patch(f"/ai/my-stories/{sid}/privacy", json={"is_private": True}, headers=fiona["headers"]).status_code == 404
    assert client.post(f"/ai/my-stories/{sid}/play", headers=fiona["headers"]).status_code == 404
    assert client.get("/ai/my-stories", headers=fiona["headers"]).json() == []


def test_unfriending_closes_the_door(gemini, me, fiona):
    befriend(me, fiona)
    sid = story_of(me)
    assert client.get(f"/friends/{me['id']}/stories/{sid}", headers=fiona["headers"]).status_code == 200
    client.delete(f"/friends/{me['id']}", headers=fiona["headers"])
    assert client.get(f"/friends/{me['id']}/stories/{sid}", headers=fiona["headers"]).status_code == 403
    assert client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).status_code == 403


# ----------------------------------------------------------------- privacy
def test_private_story_is_hidden_from_friends_but_not_from_the_owner(gemini, me, fiona):
    befriend(me, fiona)
    open_id, secret_id = story_of(me), story_of(me)
    r = client.patch(f"/ai/my-stories/{secret_id}/privacy", json={"is_private": True}, headers=me["headers"])
    assert r.status_code == 200 and r.json()["is_private"] is True

    seen = [s["id"] for s in client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).json()["stories"]]
    assert seen == [open_id]
    assert client.get(f"/friends/{me['id']}/stories/{secret_id}", headers=fiona["headers"]).status_code == 404
    assert client.get(f"/friends/{me['id']}/stories/{secret_id}?reveal=true", headers=fiona["headers"]).status_code == 404
    # it looks exactly like a story that does not exist
    assert client.get(f"/friends/{me['id']}/stories/99999", headers=fiona["headers"]).status_code == 404

    # the owner still sees both and the flag
    mine = {s["id"]: s for s in client.get("/ai/my-stories", headers=me["headers"]).json()}
    assert mine[secret_id]["is_private"] is True and mine[open_id]["is_private"] is False
    assert client.get(f"/ai/my-stories/{secret_id}", headers=me["headers"]).status_code == 200

    client.patch(f"/ai/my-stories/{secret_id}/privacy", json={"is_private": False}, headers=me["headers"])
    assert client.get(f"/friends/{me['id']}/stories/{secret_id}", headers=fiona["headers"]).status_code == 200


def test_hide_all_stories_switch(gemini, me, fiona):
    befriend(me, fiona)
    sid = story_of(me)
    assert client.get("/friends/privacy", headers=me["headers"]).json() == {"stories_private": False}
    assert client.patch("/friends/privacy", json={"stories_private": True}, headers=me["headers"]).json() == {"stories_private": True}
    assert client.get("/friends/privacy", headers=me["headers"]).json() == {"stories_private": True}

    listed = client.get(f"/friends/{me['id']}/stories", headers=fiona["headers"]).json()
    assert listed["all_hidden"] is True and listed["stories"] == []
    assert client.get(f"/friends/{me['id']}/stories/{sid}", headers=fiona["headers"]).status_code == 404
    assert client.get(f"/ai/my-stories/{sid}", headers=me["headers"]).status_code == 200      # owner unaffected

    client.patch("/friends/privacy", json={"stories_private": False}, headers=me["headers"])
    assert client.get(f"/friends/{me['id']}/stories/{sid}", headers=fiona["headers"]).status_code == 200


def test_privacy_input_validation(gemini, me):
    sid = story_of(me)
    assert client.patch("/friends/privacy", json={"stories_private": "maybe"}, headers=me["headers"]).status_code == 422
    assert client.patch("/friends/privacy", json={}, headers=me["headers"]).status_code == 422
    assert client.patch(f"/ai/my-stories/{sid}/privacy", json={"is_private": 5, "x": 1}, headers=me["headers"]).status_code == 422
    assert client.patch("/ai/my-stories/99999/privacy", json={"is_private": True}, headers=me["headers"]).status_code == 404


def test_new_stories_are_visible_to_friends_by_default(gemini, me, fiona):
    befriend(me, fiona)
    sid = story_of(me)
    assert client.get(f"/ai/my-stories/{sid}", headers=me["headers"]).json()["is_private"] is False
    assert client.get(f"/friends/{me['id']}/stories/{sid}", headers=fiona["headers"]).status_code == 200


def test_deleting_a_user_removes_their_friendships(me, fiona):
    befriend(me, fiona)
    from app.database import SessionLocal
    from app.models.friendship import Friendship
    from app.models.user import User
    with SessionLocal() as db:
        db.delete(db.get(User, fiona["id"])); db.commit()
        assert db.query(Friendship).count() == 0
