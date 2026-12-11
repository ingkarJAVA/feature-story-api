"""Create ai_story_sessions (play mode for AI stories).

Revision ID: 0009
Revises: 0008
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ai_story_sessions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("story_id", sa.Integer(), sa.ForeignKey("ai_stories.id", name="fk_ai_story_sessions_story_id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", name="fk_ai_story_sessions_user_id", ondelete="CASCADE"), nullable=False),
        sa.Column("current_scene", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("visited", postgresql.JSONB(), nullable=False, server_default=sa.text("'[0]'::jsonb")),
        sa.Column("discovered", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("moves_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("accused_suspect", sa.Integer(), nullable=True),
        sa.Column("accusation_correct", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("story_id", "user_id", name="uq_ai_story_sessions_story_user"),
    )
    op.create_index("ix_ai_story_sessions_story_id", "ai_story_sessions", ["story_id"])
    op.create_index("ix_ai_story_sessions_user_id", "ai_story_sessions", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_ai_story_sessions_user_id", table_name="ai_story_sessions")
    op.drop_index("ix_ai_story_sessions_story_id", table_name="ai_story_sessions")
    op.drop_table("ai_story_sessions")
