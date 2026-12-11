"""Schemas for friends, friend requests and privacy settings.

Only the id and the username of other people are ever sent: never e-mail,
role or anything else from the users table."""
import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.ai import AIStorySummary

Relationship = Literal["none", "friend", "request_sent", "request_received"]


class UserPublic(BaseModel):
    id: int
    username: str


class SearchResult(UserPublic):
    relationship: Relationship


class FriendOut(UserPublic):
    since: datetime | None = None


class SendRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=1, max_length=30)

    @field_validator("username")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Enter a username")
        return value


class FriendRequestOut(BaseModel):
    id: int
    user: UserPublic            # the OTHER person
    created_at: datetime


class RequestsOut(BaseModel):
    incoming: list[FriendRequestOut]
    outgoing: list[FriendRequestOut]


class RequestResultOut(BaseModel):
    status: Literal["pending", "accepted"]
    friend: UserPublic


class FriendStoriesOut(BaseModel):
    friend: UserPublic
    all_hidden: bool            # the friend keeps ALL stories private
    stories: list[AIStorySummary]


class PrivacySettings(BaseModel):
    stories_private: bool


class PrivacyUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    stories_private: bool


class StoryPrivacyUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_private: bool


def like_pattern(text: str) -> str:
    """'a_b%' -> '%a\\_b\\%%' so user input can never act as an SQL wildcard."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", text) + "%"
