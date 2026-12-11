"""Friends: search people, friend requests, friend list, friends' stories, privacy."""

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database import get_db
from app.models.user import User
from app.schemas.ai import AIStoryOut
from app.schemas.friends import (
    FriendOut,
    FriendStoriesOut,
    PrivacySettings,
    PrivacyUpdate,
    RequestResultOut,
    RequestsOut,
    SearchResult,
    SendRequest,
    UserPublic,
)
from app.services import ai_service, friend_service
from app.services.friend_service import FriendError

router = APIRouter(prefix="/friends", tags=["Friends"])


def _run(action):
    try:
        return action()
    except FriendError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message)


@router.get("/search", response_model=list[SearchResult])
def search(
    q: str = Query(..., min_length=1, max_length=30, description="Part of a username"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _run(lambda: friend_service.search_users(db, current_user.id, q))


@router.get("", response_model=list[FriendOut])
def my_friends(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return friend_service.list_friends(db, current_user.id)


@router.get("/requests", response_model=RequestsOut)
def my_requests(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return friend_service.list_requests(db, current_user.id)


@router.post("/requests", response_model=RequestResultOut, status_code=status.HTTP_201_CREATED)
def send_request(data: SendRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _run(lambda: friend_service.send_request(db, current_user.id, data.username))


@router.post("/requests/{request_id}/accept", response_model=UserPublic)
def accept(request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return _run(lambda: friend_service.accept_request(db, current_user.id, request_id))


@router.delete("/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
def decline_or_cancel(request_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _run(lambda: friend_service.delete_request(db, current_user.id, request_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/privacy", response_model=PrivacySettings)
def get_privacy(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return PrivacySettings(stories_private=friend_service.get_settings(db, current_user.id))


@router.patch("/privacy", response_model=PrivacySettings)
def set_privacy(data: PrivacyUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    value = _run(lambda: friend_service.set_settings(db, current_user.id, data.stories_private))
    return PrivacySettings(stories_private=value)


@router.delete("/{friend_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove(friend_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _run(lambda: friend_service.remove_friend(db, current_user.id, friend_id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{friend_id}/stories", response_model=FriendStoriesOut)
def friend_stories(
    friend_id: int,
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The stories a FRIEND lets you read (private ones are not listed)."""
    friend, all_hidden, stories = _run(lambda: friend_service.friend_stories(db, current_user.id, friend_id, limit, offset))
    return FriendStoriesOut(friend=UserPublic(id=friend.id, username=friend.username), all_hidden=all_hidden, stories=stories)


@router.get("/{friend_id}/stories/{story_id}", response_model=AIStoryOut)
def friend_story(
    friend_id: int,
    story_id: int,
    reveal: bool = Query(False, description="Include the solution and the ending"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Read ONE story of a friend (read-only; 404 if it is private)."""
    record = _run(lambda: friend_service.friend_story(db, current_user.id, friend_id, story_id))
    return ai_service.to_out(record, reveal=reveal)
