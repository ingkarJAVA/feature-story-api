"""AI detective story generator: POST /ai/generate-story, GET /ai/my-stories ..."""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database import get_db
from app.models.user import User
from app.schemas.ai import AIStoryOut, AIStorySummary, GenerateStoryRequest
from app.schemas.friends import StoryPrivacyUpdate
from app.services import ai_service, friend_service

router = APIRouter(prefix="/ai", tags=["AI Story Generator"])


@router.post(
    "/generate-story",
    response_model=AIStoryOut,
    status_code=status.HTTP_201_CREATED,
)
def generate_story(
    data: GenerateStoryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ask Gemini (free tier) for a brand-new detective story and save it.

    The solution, the ending and the clues' relevance are NOT in the answer;
    fetch them with GET /ai/my-stories/{id}?reveal=true.
    """
    try:
        record = ai_service.generate_story(db, current_user.id, data)
    except ai_service.AIError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message)
    return ai_service.to_out(record, reveal=False)


@router.get("/my-stories", response_model=list[AIStorySummary])
def list_my_stories(
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The stories made by the logged-in user, newest first."""
    return ai_service.list_stories(db, current_user.id, limit, offset)


@router.get("/my-stories/{story_id}", response_model=AIStoryOut)
def get_my_story(
    story_id: int,
    reveal: bool = Query(False, description="Include the solution and the ending"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """One of the user's own stories (404 if it is not theirs or does not exist)."""
    record = ai_service.get_story(db, current_user.id, story_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Story not found")
    return ai_service.to_out(record, reveal=reveal)


@router.patch("/my-stories/{story_id}/privacy", response_model=AIStoryOut)
def set_story_privacy(
    story_id: int,
    data: StoryPrivacyUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Make one of YOUR stories private (friends cannot read it) or readable again."""
    try:
        record = friend_service.set_story_privacy(db, current_user.id, story_id, data.is_private)
    except friend_service.FriendError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message)
    return ai_service.to_out(record, reveal=False)
