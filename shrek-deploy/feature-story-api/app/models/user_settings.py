"""Per-user privacy settings (kept apart so the users table stays unchanged)."""

from sqlalchemy import Boolean, ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class UserSettings(Base):
    __tablename__ = "user_settings"

    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", name="fk_user_settings_user_id", ondelete="CASCADE"), primary_key=True
    )
    # True = none of this user's AI stories can be read by friends
    stories_private: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
