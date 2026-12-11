"""Friends, friend requests and story privacy.

Revision ID: 0010
Revises: 0009
"""

from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "friendships",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("requester_id", sa.Integer(), sa.ForeignKey("users.id", name="fk_friendships_requester_id", ondelete="CASCADE"), nullable=False),
        sa.Column("addressee_id", sa.Integer(), sa.ForeignKey("users.id", name="fk_friendships_addressee_id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("requester_id <> addressee_id", name="ck_friendships_not_self"),
    )
    op.create_index("ix_friendships_requester_id", "friendships", ["requester_id"])
    op.create_index("ix_friendships_addressee_id", "friendships", ["addressee_id"])
    op.create_index(
        "uq_friendships_pair", "friendships",
        [sa.text("LEAST(requester_id, addressee_id)"), sa.text("GREATEST(requester_id, addressee_id)")],
        unique=True,
    )

    op.create_table(
        "user_settings",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", name="fk_user_settings_user_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("stories_private", sa.Boolean(), nullable=False, server_default="false"),
    )

    op.add_column("ai_stories", sa.Column("is_private", sa.Boolean(), nullable=False, server_default="false"))


def downgrade() -> None:
    op.drop_column("ai_stories", "is_private")
    op.drop_table("user_settings")
    op.drop_index("uq_friendships_pair", table_name="friendships")
    op.drop_index("ix_friendships_addressee_id", table_name="friendships")
    op.drop_index("ix_friendships_requester_id", table_name="friendships")
    op.drop_table("friendships")
