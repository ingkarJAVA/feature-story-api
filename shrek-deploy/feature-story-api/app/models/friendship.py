"""Friend requests and friendships between users."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Friendship(Base):
    """One row per pair of users. `pending` = request sent, `accepted` = friends.

    A declined/cancelled request and a removed friend are simply deleted, so the
    pair can send a request again later.
    """

    __tablename__ = "friendships"
    __table_args__ = (
        CheckConstraint("requester_id <> addressee_id", name="ck_friendships_not_self"),
        # at most ONE row per pair, whichever direction the request went
        Index(
            "uq_friendships_pair",
            text("LEAST(requester_id, addressee_id)"),
            text("GREATEST(requester_id, addressee_id)"),
            unique=True,
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    requester_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", name="fk_friendships_requester_id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    addressee_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", name="fk_friendships_addressee_id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="pending", server_default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
