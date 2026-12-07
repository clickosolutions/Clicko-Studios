"""One production balance across direction revisions and external jobs."""

from math import ceil

from sqlalchemy import func, select

from ...models import CreativeDocument, StudioGenerationJob, VideoDirectionRevision
from ...domain.studios.scene_cards import ProductionBudget
from .compatibility import record_to_contract
from .external_policy import committed


def status(db, document, *, exclude_job_id=None):
    saved = record_to_contract(document).composition.narrative.get("productionBudget")
    cap = ProductionBudget.model_validate(saved).cap_microusd if saved is not None else None
    cost, reserved = db.execute(select(
        func.sum(VideoDirectionRevision.cost_microusd), func.sum(VideoDirectionRevision.reserved_microusd),
    ).where(VideoDirectionRevision.document_id == document.id)).one()
    query = select(StudioGenerationJob).where(
        StudioGenerationJob.document_id == document.id,
        StudioGenerationJob.workspace_id == document.workspace_id,
    )
    if exclude_job_id:
        query = query.where(StudioGenerationJob.id != exclude_job_id)
    financial_keys = {"financialReservationUsd", "llmReservationUsd", "testReservationUsd", "providerReportedCostUsd"}
    tracked = (job for job in db.scalars(query) if job.job_type == "external_call"
               or financial_keys.intersection(job.result_payload or {}))
    committed_microusd = (cost or 0) + (reserved or 0) + sum(ceil(committed(job) * 1_000_000) for job in tracked)
    return {"capMicrousd": cap, "committedMicrousd": committed_microusd,
            "remainingMicrousd": None if cap is None else max(0, cap - committed_microusd)}


def ensure_available(db, document, amount_microusd, *, exclude_job_id=None):
    # Call with the editing budget lock held, before persisting the reservation.
    remaining = status(db, document, exclude_job_id=exclude_job_id)["remainingMicrousd"]
    if remaining is not None and amount_microusd > remaining:
        raise ValueError("production_budget_exhausted")


def ensure_job_available(db, job, reservation_usd):
    if not job.document_id:
        return
    document = db.get(CreativeDocument, job.document_id, populate_existing=True)
    if document is None or document.workspace_id != job.workspace_id:
        raise ValueError("production_budget_document_unavailable")
    ensure_available(db, document, ceil(reservation_usd * 1_000_000), exclude_job_id=job.id)
