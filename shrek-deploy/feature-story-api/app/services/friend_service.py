"""Friends, friend requests and who may read whose AI stories.

Rules
  * You find people by username (search never reveals e-mail or role).
  * A request must be accepted by the other person before you are friends.
  * Friends can READ each other's generated stories (never edit, delete or play
    them). A story is hidden from friends when the story is marked private OR its
    owner switched on "hide all my stories".
  * Everything that fails the rules answers 403/404 without saying whether the
    user or the story exists.
"""
from datetime import datetime, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.ai_story import AIStory
from app.models.friendship import Friendship
from app.models.user import User
from app.models.user_settings import UserSettings
from app.schemas.ai import AIStorySummary
from app.schemas.friends import (
    FriendOut,
    FriendRequestOut,
    RequestResultOut,
    RequestsOut,
    SearchResult,
    UserPublic,
    like_pattern,
)
from app.services import ai_service


class FriendError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _pair(a: int, b: int):
    return or_(
        and_(Friendship.requester_id == a, Friendship.addressee_id == b),
        and_(Friendship.requester_id == b, Friendship.addressee_id == a),
    )


def _row(db: Session, a: int, b: int) -> Friendship | None:
    return db.scalar(select(Friendship).where(_pair(a, b)))


def are_friends(db: Session, a: int, b: int) -> bool:
    row = _row(db, a, b)
    return row is not None and row.status == "accepted"


def _commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:                       # two requests at the same moment
        db.rollback()
        raise FriendError("There is already a request or friendship with this user.", 409)
    except SQLAlchemyError:
        db.rollback()
        raise FriendError("Could not save. Please try again.", 500)


def _public(user: User) -> UserPublic:
    return UserPublic(id=user.id, username=user.username)


# ------------------------------------------------------------------ search
def search_users(db: Session, me: int, query: str, limit: int = 10) -> list[SearchResult]:
    query = query.strip()
    if len(query) < 2:
        raise FriendError("Type at least 2 characters.", 422)
    users = db.scalars(
        select(User)
        .where(
            func.lower(User.username).like(like_pattern(query.lower()), escape="\\"),
            User.id != me,
            User.is_active.is_(True),
        )
        # people whose name STARTS with the text first, then alphabetical
        .order_by(func.lower(User.username).like(query.lower().replace("\\", "") + "%").desc(), func.lower(User.username))
        .limit(limit)
    ).all()
    if not users:
        return []
    ids = [u.id for u in users]
    rows = db.scalars(
        select(Friendship).where(
            or_(
                and_(Friendship.requester_id == me, Friendship.addressee_id.in_(ids)),
                and_(Friendship.addressee_id == me, Friendship.requester_id.in_(ids)),
            )
        )
    ).all()
    state: dict[int, str] = {}
    for r in rows:
        other = r.addressee_id if r.requester_id == me else r.requester_id
        if r.status == "accepted":
            state[other] = "friend"
        else:
            state[other] = "request_sent" if r.requester_id == me else "request_received"
    return [SearchResult(id=u.id, username=u.username, relationship=state.get(u.id, "none")) for u in users]


# ---------------------------------------------------------------- requests
def send_request(db: Session, me: int, username: str) -> RequestResultOut:
    target = db.scalar(
        select(User).where(func.lower(User.username) == username.lower(), User.is_active.is_(True))
    )
    if target is None:
        raise FriendError("No user with this username.", 404)
    if target.id == me:
        raise FriendError("You cannot add yourself as a friend.", 400)

    existing = _row(db, me, target.id)
    if existing is not None:
        if existing.status == "accepted":
            raise FriendError("You are already friends.", 409)
        if existing.requester_id == me:
            raise FriendError("You already sent a request to this user.", 409)
        # they asked me first: sending a request back means "yes"
        existing.status = "accepted"
        existing.responded_at = datetime.now(timezone.utc)
        _commit(db)
        return RequestResultOut(status="accepted", friend=_public(target))

    db.add(Friendship(requester_id=me, addressee_id=target.id, status="pending"))
    _commit(db)
    return RequestResultOut(status="pending", friend=_public(target))


def list_requests(db: Session, me: int) -> RequestsOut:
    rows = db.scalars(
        select(Friendship)
        .where(Friendship.status == "pending", or_(Friendship.requester_id == me, Friendship.addressee_id == me))
        .order_by(Friendship.created_at.desc(), Friendship.id.desc())
    ).all()
    other_ids = {r.addressee_id if r.requester_id == me else r.requester_id for r in rows}
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(other_ids))).all()} if other_ids else {}
    incoming, outgoing = [], []
    for r in rows:
        mine = r.requester_id == me
        user = users.get(r.addressee_id if mine else r.requester_id)
        if user is None:
            continue
        (outgoing if mine else incoming).append(FriendRequestOut(id=r.id, user=_public(user), created_at=r.created_at))
    return RequestsOut(incoming=incoming, outgoing=outgoing)


def accept_request(db: Session, me: int, request_id: int) -> UserPublic:
    row = db.get(Friendship, request_id)
    # only the person who RECEIVED a pending request can accept it
    if row is None or row.status != "pending" or row.addressee_id != me:
        raise FriendError("Request not found.", 404)
    row.status = "accepted"
    row.responded_at = datetime.now(timezone.utc)
    _commit(db)
    return _public(db.get(User, row.requester_id))


def delete_request(db: Session, me: int, request_id: int) -> None:
    """Decline (addressee) or cancel (requester) a pending request."""
    row = db.get(Friendship, request_id)
    if row is None or row.status != "pending" or me not in (row.requester_id, row.addressee_id):
        raise FriendError("Request not found.", 404)
    db.delete(row)
    _commit(db)


# ----------------------------------------------------------------- friends
def list_friends(db: Session, me: int) -> list[FriendOut]:
    rows = db.scalars(
        select(Friendship).where(
            Friendship.status == "accepted", or_(Friendship.requester_id == me, Friendship.addressee_id == me)
        )
    ).all()
    since = {(r.addressee_id if r.requester_id == me else r.requester_id): r.responded_at or r.created_at for r in rows}
    if not since:
        return []
    users = db.scalars(select(User).where(User.id.in_(since.keys())).order_by(func.lower(User.username))).all()
    return [FriendOut(id=u.id, username=u.username, since=since[u.id]) for u in users]


def remove_friend(db: Session, me: int, friend_id: int) -> None:
    row = _row(db, me, friend_id)
    if row is None or row.status != "accepted":
        raise FriendError("This user is not your friend.", 404)
    db.delete(row)
    _commit(db)


# ---------------------------------------------------------------- privacy
def get_settings(db: Session, me: int) -> bool:
    row = db.get(UserSettings, me)
    return bool(row and row.stories_private)


def set_settings(db: Session, me: int, stories_private: bool) -> bool:
    row = db.get(UserSettings, me)
    if row is None:
        row = UserSettings(user_id=me, stories_private=stories_private)
        db.add(row)
    else:
        row.stories_private = stories_private
    _commit(db)
    return stories_private


def set_story_privacy(db: Session, me: int, story_id: int, is_private: bool) -> AIStory:
    record = ai_service.get_story(db, me, story_id)         # owner only, else 404
    if record is None:
        raise FriendError("Story not found", 404)
    record.is_private = is_private
    _commit(db)
    db.refresh(record)
    return record


# ----------------------------------------------- reading a friend's stories
def _require_friend(db: Session, me: int, friend_id: int) -> User:
    friend = db.get(User, friend_id)
    if friend is None or friend.id == me or not are_friends(db, me, friend_id):
        raise FriendError("You can only read the stories of your friends.", 403)
    return friend


def friend_stories(db: Session, me: int, friend_id: int, limit: int, offset: int):
    friend = _require_friend(db, me, friend_id)
    if get_settings(db, friend.id):
        return friend, True, []
    rows = db.scalars(
        select(AIStory)
        .where(AIStory.user_id == friend.id, AIStory.is_private.is_(False))
        .order_by(AIStory.created_at.desc(), AIStory.id.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    stories = [
        AIStorySummary.model_validate(r, from_attributes=True).model_copy(
            update={"playable": ai_service.is_playable(r.content)}
        )
        for r in rows
    ]
    return friend, False, stories


def friend_story(db: Session, me: int, friend_id: int, story_id: int) -> AIStory:
    friend = _require_friend(db, me, friend_id)
    record = db.scalar(select(AIStory).where(AIStory.id == story_id, AIStory.user_id == friend.id))
    # a private story (or a hidden account) looks exactly like a missing one
    if record is None or record.is_private or get_settings(db, friend.id):
        raise FriendError("Story not found", 404)
    return record
