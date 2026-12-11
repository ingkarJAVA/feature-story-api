"""Play mode for AI-generated stories.

The AI writes the case ONCE (locations, suspects, clues, solution). Everything
that happens while playing is decided here, by plain rules, so a game costs no
Gemini tokens at all:
  * the player starts in scenes[0] and can go to any other location
  * "search" finds the next hidden clue of the CURRENT location
  * at least 3 clues are needed before accusing; one accusation closes the case
Secrets (clue relevance, killer, explanation, ending) are only sent once closed.
"""
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.models.ai_story import AIStory
from app.models.ai_story_session import AIStorySession
from app.schemas.ai import (
    PlayClueOut,
    PlayMoveOut,
    PlayResultOut,
    PlaySceneOut,
    PlayStateOut,
    PlaySuspectOut,
    VictimOut,
)
from app.services.ai_service import AIError, is_playable

MIN_CLUES_TO_ACCUSE = 3


class PlayError(AIError):
    """A rule of the game was broken (HTTP status chosen by the caller)."""

    def __init__(self, message: str, status_code: int = 409):
        super().__init__(message)
        self.status_code = status_code


def _norm(text: str) -> str:
    return " ".join(text.split()).casefold()


def _clues_in_scene(content: dict, scene_index: int) -> list[int]:
    title = _norm(content["scenes"][scene_index]["title"])
    return [i for i, c in enumerate(content["clues"]) if _norm(c["scene"]) == title]


def _min_clues(content: dict) -> int:
    return min(MIN_CLUES_TO_ACCUSE, len(content["clues"]))


# ------------------------------------------------------------------ sessions
def _require_playable(record: AIStory) -> None:
    if not is_playable(record.content):
        raise PlayError(
            "This story was made before play mode existed and has no locations. "
            "Generate a new story to play it.",
            status_code=409,
        )


def start_session(db: Session, record: AIStory) -> AIStorySession:
    """Create the player's session for this story, or return the existing one."""
    _require_playable(record)
    session = get_session(db, record)
    if session is not None:
        return session
    session = AIStorySession(story_id=record.id, user_id=record.user_id, current_scene=0, visited=[0], discovered=[])
    try:
        db.add(session)
        db.commit()
        db.refresh(session)
    except SQLAlchemyError:
        db.rollback()
        raise AIError("Could not start the game. Please try again.")
    return session


def get_session(db: Session, record: AIStory, for_update: bool = False) -> AIStorySession | None:
    query = select(AIStorySession).where(
        AIStorySession.story_id == record.id, AIStorySession.user_id == record.user_id
    )
    if for_update:
        query = query.with_for_update()
    return db.scalar(query)


def reset_session(db: Session, record: AIStory) -> None:
    session = get_session(db, record)
    if session is not None:
        db.delete(session)
        db.commit()


def _save(db: Session, session: AIStorySession) -> None:
    try:
        db.commit()
        db.refresh(session)
    except SQLAlchemyError:
        db.rollback()
        raise AIError("Could not save your progress. Please try again.")


# --------------------------------------------------------------------- state
def build_state(record: AIStory, session: AIStorySession, message: str | None = None) -> PlayStateOut:
    c = record.content
    closed = session.status == "completed"
    found = set(session.discovered)

    here = _clues_in_scene(c, session.current_scene)
    scene = c["scenes"][session.current_scene]

    result = None
    if closed:
        killer = c["solution"]["killer"]
        accused = c["suspects"][session.accused_suspect]["name"]
        correct = bool(session.accusation_correct)
        result = PlayResultOut(
            correct=correct,
            accused=accused,
            killer=killer,
            explanation=c["solution"]["explanation"],
            ending=c["ending"] if correct else (
                f"You accused {accused}, but the real killer was {killer}. "
                "The case ends without justice."
            ),
        )

    return PlayStateOut(
        story_id=record.id,
        title=record.title,
        introduction=c["introduction"],
        setting=c["setting"],
        victim=VictimOut(**c["victim"]),
        status=session.status,
        scene=PlaySceneOut(
            index=session.current_scene,
            title=scene["title"],
            description=scene["description"],
            clues_here=len(here),
            clues_left=len([i for i in here if i not in found]),
        ),
        moves=[
            PlayMoveOut(index=i, title=s["title"], visited=i in session.visited)
            for i, s in enumerate(c["scenes"])
            if i != session.current_scene
        ],
        moves_count=session.moves_count,
        clues=[
            PlayClueOut(
                number=i + 1,
                description=c["clues"][i]["description"],
                scene=c["clues"][i]["scene"],
                relevance=c["clues"][i]["relevance"] if closed else None,
            )
            for i in sorted(found)
        ],
        total_clues=len(c["clues"]),
        suspects=[
            PlaySuspectOut(index=i, name=s["name"], description=s["description"], motive=s["motive"], alibi=s["alibi"])
            for i, s in enumerate(c["suspects"])
        ],
        min_clues_to_accuse=_min_clues(c),
        can_accuse=(not closed) and len(found) >= _min_clues(c),
        message=message,
        result=result,
    )


# ------------------------------------------------------------------- actions
def _active(session: AIStorySession) -> None:
    if session.status != "active":
        raise PlayError("This case is closed. Start a new game to play it again.")


def search_here(db: Session, record: AIStory) -> tuple[AIStorySession, str]:
    session = get_session(db, record, for_update=True)
    if session is None:
        raise PlayError("Start the game first.", 404)
    _active(session)
    c = record.content
    remaining = [i for i in _clues_in_scene(c, session.current_scene) if i not in session.discovered]
    if not remaining:
        raise PlayError("You search everywhere, but find nothing more here.")
    found = remaining[0]
    session.discovered = sorted([*session.discovered, found])
    _save(db, session)
    return session, f"You found a clue: {c['clues'][found]['description']}"


def move_to(db: Session, record: AIStory, scene_index: int) -> tuple[AIStorySession, str]:
    session = get_session(db, record, for_update=True)
    if session is None:
        raise PlayError("Start the game first.", 404)
    _active(session)
    scenes = record.content["scenes"]
    if scene_index >= len(scenes):
        raise PlayError("There is no such location.", 422)
    if scene_index == session.current_scene:
        raise PlayError("You are already here.")
    session.current_scene = scene_index
    if scene_index not in session.visited:
        session.visited = [*session.visited, scene_index]
    session.moves_count += 1
    _save(db, session)
    return session, f"You go to {scenes[scene_index]['title']}."


def accuse(db: Session, record: AIStory, suspect_index: int) -> tuple[AIStorySession, str]:
    session = get_session(db, record, for_update=True)
    if session is None:
        raise PlayError("Start the game first.", 404)
    _active(session)
    c = record.content
    if suspect_index >= len(c["suspects"]):
        raise PlayError("There is no such suspect.", 422)
    need = _min_clues(c)
    if len(session.discovered) < need:
        raise PlayError(f"You need at least {need} clues before you can accuse anyone.")
    suspect = c["suspects"][suspect_index]
    session.accused_suspect = suspect_index
    session.accusation_correct = _norm(suspect["name"]) == _norm(c["solution"]["killer"])
    session.status = "completed"
    _save(db, session)
    return session, ("Correct!" if session.accusation_correct else "That was the wrong person.")
