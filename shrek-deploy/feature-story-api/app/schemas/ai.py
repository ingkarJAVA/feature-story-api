"""Schemas for the AI story generator.

Two groups:
  * GeneratedStory (+ parts): the STRICT validation of what Gemini returns.
  * *Out models: what the API sends to the player. Until the player asks to
    reveal the solution, the solution, the ending and every clue's "relevance"
    are left out on the SERVER, not just hidden in the page.
"""
import re
from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

Difficulty = Literal["easy", "medium", "hard"]

_TAG_RE = re.compile(r"<[^>]*>")
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_text(value: str) -> str:
    """Defence in depth: drop HTML tags and control characters from AI text."""
    value = _CONTROL_RE.sub("", _TAG_RE.sub("", value))
    return re.sub(r"[ \t]+", " ", value).strip()


# ---------------------------------------------------------------- request
class GenerateStoryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(min_length=10, max_length=500, description="Story idea")
    difficulty: Difficulty = "medium"
    suspect_count: int = Field(default=4, ge=3, le=6)

    @field_validator("difficulty", mode="before")
    @classmethod
    def _lower(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("prompt")
    @classmethod
    def _prompt_not_blank(cls, value: str) -> str:
        value = clean_text(value)
        if len(value) < 10:
            raise ValueError("Describe the story in at least 10 characters")
        return value


# ------------------------------------------- strict model of the AI output
class _Text(BaseModel):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    @field_validator("*", mode="before")
    @classmethod
    def _clean(cls, value):
        return clean_text(value) if isinstance(value, str) else value


class Victim(_Text):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=600)


class Suspect(_Text):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=600)
    motive: str = Field(min_length=1, max_length=500)
    alibi: str = Field(min_length=1, max_length=500)


class Scene(_Text):
    """A location the player can visit while playing the case."""
    title: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=700)


class Clue(_Text):
    description: str = Field(min_length=1, max_length=600)
    relevance: str = Field(min_length=1, max_length=600)
    scene: str = Field(min_length=1, max_length=120)      # title of the location where it is found


class Solution(_Text):
    killer: str = Field(min_length=1, max_length=120)
    explanation: str = Field(min_length=1, max_length=1800)


def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", name).strip().casefold()


def _name_tokens(name: str) -> list[str]:
    return [t for t in re.split(r"[\s.,'\"()-]+", _norm(name)) if len(t) > 2]


class GeneratedStory(_Text):
    title: str = Field(min_length=1, max_length=200)
    introduction: str = Field(min_length=1, max_length=2000)
    setting: str = Field(min_length=1, max_length=800)
    victim: Victim
    scenes: list[Scene] = Field(min_length=3, max_length=6)
    suspects: list[Suspect] = Field(min_length=3, max_length=6)
    clues: list[Clue] = Field(min_length=4, max_length=8)
    solution: Solution
    ending: str = Field(min_length=1, max_length=1500)

    @model_validator(mode="after")
    def _logically_consistent(self):
        names = [_norm(s.name) for s in self.suspects]
        if len(set(names)) != len(names):
            raise ValueError("suspect names must be unique")

        # exactly ONE culprit: the killer must be exactly one listed suspect
        killer = _norm(self.solution.killer)
        matches = [s for s in self.suspects if _norm(s.name) == killer]
        if len(matches) != 1:
            raise ValueError("solution.killer must be exactly one of the suspects")
        self.solution.killer = matches[0].name

        # locations: unique titles, and every clue is found in exactly one of them
        scene_titles = {_norm(sc.title): sc.title for sc in self.scenes}
        if len(scene_titles) != len(self.scenes):
            raise ValueError("scene titles must be unique")
        for clue in self.clues:
            canonical = scene_titles.get(_norm(clue.scene))
            if canonical is None:
                raise ValueError("a clue points to an unknown scene")
            clue.scene = canonical

        # the victim cannot also be a suspect
        if _norm(self.victim.name) in names:
            raise ValueError("the victim cannot be a suspect")

        # the clues must be able to lead to the killer: at least one clue
        # (description or relevance) has to mention the killer
        tokens = _name_tokens(matches[0].name)
        text = " ".join(f"{c.description} {c.relevance}" for c in self.clues).casefold()
        if tokens and not any(t in text for t in tokens):
            raise ValueError("no clue points to the killer")
        return self


# ---------------------------------------------------------------- responses
class SuspectOut(BaseModel):
    name: str
    description: str
    motive: str
    alibi: str


class ClueOut(BaseModel):
    description: str
    relevance: str | None = None      # only filled in after "reveal"


class VictimOut(BaseModel):
    name: str
    description: str


class SolutionOut(BaseModel):
    killer: str
    explanation: str


class AIStoryOut(BaseModel):
    id: int
    title: str
    prompt: str
    difficulty: Difficulty
    suspect_count: int
    created_at: datetime
    introduction: str
    setting: str
    victim: VictimOut
    suspects: list[SuspectOut]
    clues: list[ClueOut]
    solution_revealed: bool
    solution: SolutionOut | None = None
    ending: str | None = None
    playable: bool = False             # True when the story has locations (play mode)
    is_private: bool = False           # True = friends cannot read it


class AIStorySummary(BaseModel):
    id: int
    title: str
    prompt: str
    difficulty: Difficulty
    suspect_count: int
    created_at: datetime
    playable: bool = False
    is_private: bool = False


# ------------------------------------------------------------- play mode
class MoveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scene: int = Field(ge=0, le=20, description="Index of the location to go to")


class AccuseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    suspect: int = Field(ge=0, le=20, description="Index of the suspect to accuse")


class PlaySceneOut(BaseModel):
    index: int
    title: str
    description: str
    clues_here: int            # clues hidden in this location in total
    clues_left: int            # still to be found here


class PlayMoveOut(BaseModel):
    index: int
    title: str
    visited: bool


class PlayClueOut(BaseModel):
    number: int
    description: str
    scene: str
    relevance: str | None = None      # only once the case is closed


class PlaySuspectOut(BaseModel):
    index: int
    name: str
    description: str
    motive: str
    alibi: str


class PlayResultOut(BaseModel):
    correct: bool
    accused: str
    killer: str
    explanation: str
    ending: str


class PlayStateOut(BaseModel):
    story_id: int
    title: str
    introduction: str
    setting: str
    victim: VictimOut
    status: str                         # "active" | "completed"
    scene: PlaySceneOut
    moves: list[PlayMoveOut]
    moves_count: int
    clues: list[PlayClueOut]
    total_clues: int
    suspects: list[PlaySuspectOut]
    min_clues_to_accuse: int
    can_accuse: bool
    message: str | None = None          # what the last action did
    result: PlayResultOut | None = None # only when the case is closed
