"""Play mode for AI stories: /ai/my-stories/{story_id}/play ..."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.database import get_db
from app.models.ai_story import AIStory
from app.models.user import User
from app.schemas.ai import AccuseRequest, MoveRequest, PlayStateOut
from app.services import ai_play_service as play
from app.services import ai_service

router = APIRouter(prefix="/ai/my-stories/{story_id}/play", tags=["AI Story Play Mode"])


def own_story(story_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)) -> AIStory:
    """404 unless the story exists AND belongs to the logged-in user."""
    record = ai_service.get_story(db, current_user.id, story_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Story not found")
    return record


def _run(action):
    try:
        return action()
    except ai_service.AIError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message)


@router.post("", response_model=PlayStateOut)
def start_or_resume(response: Response, record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    """Start playing this story, or continue where the player stopped."""
    session = _run(lambda: play.start_session(db, record))
    return play.build_state(record, session)


@router.get("", response_model=PlayStateOut)
def current_state(record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    session = play.get_session(db, record)
    if session is None:
        raise HTTPException(status_code=404, detail="You have not started this game yet")
    return play.build_state(record, session)


@router.post("/search", response_model=PlayStateOut)
def search(record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    """Search the current location for the next hidden clue."""
    session, message = _run(lambda: play.search_here(db, record))
    return play.build_state(record, session, message)


@router.post("/move", response_model=PlayStateOut)
def move(data: MoveRequest, record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    session, message = _run(lambda: play.move_to(db, record, data.scene))
    return play.build_state(record, session, message)


@router.post("/accuse", response_model=PlayStateOut)
def accuse(data: AccuseRequest, record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    """Accuse a suspect. This closes the case and reveals the solution."""
    session, message = _run(lambda: play.accuse(db, record, data.suspect))
    return play.build_state(record, session, message)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def restart(record: AIStory = Depends(own_story), db: Session = Depends(get_db)):
    """Throw away the progress so the story can be played again."""
    _run(lambda: play.reset_session(db, record))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
