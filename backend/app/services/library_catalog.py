"""Scope checks shared by uploads and library mutations."""
from fastapi import HTTPException
from sqlalchemy import select, update

from ..models import StudioLibraryFolder, Workspace


def lock_catalog(db, scope):
    # Serialize tree edits, placement changes and duplicate detection in this workspace.
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(StudioLibraryFolder).where(False).values(name=StudioLibraryFolder.name))
    else:
        db.scalar(select(Workspace.id).where(Workspace.id == scope).with_for_update())


def folder_in_scope(db, scope, folder_id):
    if folder_id is not None:
        folder = db.get(StudioLibraryFolder, folder_id)
        if not folder or folder.workspace_id != scope:
            raise HTTPException(404, "Pasta não encontrada.")
