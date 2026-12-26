"""Nested library folders without changing existing rows."""
from sqlalchemy import Column, ForeignKey, String, inspect

from alembic import op

revision = "0029_studio_library_parents"
down_revision = "0028_studio_library_folders"
branch_labels = None
depends_on = None


def upgrade():
    if not inspect(op.get_bind()).has_table("studio_library_parents"):
        op.create_table(
            "studio_library_parents",
            Column("folder_id", String(36), ForeignKey("studio_library_folders.id", ondelete="CASCADE"),
                   primary_key=True),
            Column("parent_id", String(36), ForeignKey("studio_library_folders.id", ondelete="RESTRICT"),
                   nullable=False),
        )
        op.create_index("ix_studio_library_parents_parent_id", "studio_library_parents", ["parent_id"])


def downgrade():
    if op.get_bind().exec_driver_sql("SELECT 1 FROM studio_library_parents LIMIT 1").first():
        raise RuntimeError("Move nested folders to root before downgrading.")
    op.drop_table("studio_library_parents")
