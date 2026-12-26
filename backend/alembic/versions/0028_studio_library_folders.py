"""Folders for existing Studios files; no media migration or copies."""

from sqlalchemy import Column, DateTime, ForeignKey, String, UniqueConstraint, inspect

from alembic import op

revision = "0028_studio_library_folders"
down_revision = "0027_studio_llm_connections"
branch_labels = None
depends_on = None


def upgrade():
    if inspect(op.get_bind()).has_table("studio_library_folders"):
        return
    op.create_table(
        "studio_library_folders",
        Column("id", String(36), primary_key=True),
        Column("workspace_id", String(36), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        Column("name", String(80), nullable=False),
        Column("name_key", String(240), nullable=False),
        Column("created_at", DateTime(timezone=True), nullable=False),
        Column("updated_at", DateTime(timezone=True), nullable=False),
        UniqueConstraint("workspace_id", "name_key", name="uq_studio_library_folder_name"),
    )
    op.create_table(
        "studio_library_placements",
        Column("asset_id", String(36), ForeignKey("library_assets.id", ondelete="CASCADE"), primary_key=True),
        Column("folder_id", String(36), ForeignKey("studio_library_folders.id", ondelete="CASCADE"), nullable=False),
    )
    op.create_index("ix_studio_library_placements_folder_id", "studio_library_placements", ["folder_id"])


def downgrade():
    op.drop_table("studio_library_placements")
    op.drop_table("studio_library_folders")
