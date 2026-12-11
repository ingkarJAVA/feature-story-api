"""Database model: one player's progress through an AI-generated story (play mode)."""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class AIStorySession(Base):
    """Where the player is in a generated story. One per (story, user)."""

    __tablename__ = "ai_story_sessions"
    __table_args__ = (UniqueConstraint("story_id", "user_id", name="uq_ai_story_sessions_story_user"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    story_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("ai_stories.id", name="fk_ai_story_sessions_story_id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", name="fk_ai_story_sessions_user_id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    current_scene: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    visited: Mapped[list] = mapped_column(JSONB, nullable=False, default=list, server_default=text("'[0]'::jsonb"))
    discovered: Mapped[list] = mapped_column(JSONB, nullable=False, default=list, server_default=text("'[]'::jsonb"))
    moves_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", server_default="active")
    accused_suspect: Mapped[int | None] = mapped_column(Integer, nullable=True)
    accusation_correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
