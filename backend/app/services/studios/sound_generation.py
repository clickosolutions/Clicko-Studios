"""Metered, opt-in generation of effects and instrumental music."""

import hashlib
import json
import math
from datetime import UTC, datetime

import httpx
from sqlalchemy import select

from ...config import get_settings
from ...models import StudioGenerationJob
from .contextual_editing import lock_editing_budget
from .external_policy import billing_scope, reserve_monthly
from .openrouter_media import finish, out
from .production_budget import status

URL = "https://api.elevenlabs.io/v1/sound-generation"
MODEL = "eleven_text_to_sound_v2"
MUSIC_MODEL = "music_v1"
MUSIC_URL = "https://api.elevenlabs.io/v1/music"
PROVIDER = "elevenlabs.sound"
MAX_AUDIO_BYTES = 2 * 1024 * 1024


def quote(record, duration, kind="sound_effect"):
    settings = get_settings()
    if kind == "music":
        if not 3 <= duration <= 120:
            raise ValueError("sound_generation_invalid_duration_or_loop")
        credits = None
        rate = settings.studio_elevenlabs_music_max_usd_per_minute
        amount = rate * math.ceil(duration / 60)
        model = MUSIC_MODEL
    else:
        if not 0.5 <= duration <= 30:
            raise ValueError("sound_generation_invalid_duration_or_loop")
        credits = max(200, math.ceil(duration * 40))
        rate = settings.studio_elevenlabs_sound_max_usd_per_credit
        amount = credits * rate
        model = MODEL
    enabled = bool(not settings.clicko_dev_mode and record.workspace_id in settings.studio_elevenlabs_sound_workspaces
                   and settings.studio_elevenlabs_sound_key and amount > 0)
    return {"available": enabled, "creditsUpperBound": credits,
            "maxCostMicrousd": math.ceil(amount * 1_000_000) if enabled else None,
            "model": model, "kind": kind, "durationSeconds": duration}


def submit_sound(secret, request):
    if request.kind == "music":
        url, timeout = MUSIC_URL, 120
        body = {"model_id": MUSIC_MODEL, "prompt": request.prompt, "force_instrumental": True,
                "music_length_ms": round(request.duration_seconds * 1000)}
    else:
        url, timeout = URL, 40
        body = {"model_id": MODEL, "text": request.prompt, "duration_seconds": request.duration_seconds, "loop": request.loop}
    with httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False) as client, client.stream(
        "POST", url, headers={"xi-api-key": secret}, params={"output_format": "mp3_44100_128"}, json=body,
    ) as response:
        if response.status_code in {401, 403}:
            return None, "rejected", None, None
        response.raise_for_status()
        if response.headers.get("content-type", "").split(";")[0].strip() != "audio/mpeg":
            raise ValueError("sound_generation_invalid_content")
        data = bytearray()
        for chunk in response.iter_bytes():
            if len(data) + len(chunk) > MAX_AUDIO_BYTES:
                raise ValueError("sound_generation_size_limit")
            data.extend(chunk)
        billed = response.headers.get("character-cost", "")
        credits = int(billed) if billed.isascii() and billed.isdecimal() and len(billed) <= 8 else None
        return data, "response_received", response.headers.get("song-id") or response.headers.get("request-id"), credits


def create(db, record, request, user, key):
    payload = request.model_dump(by_alias=True, mode="json")
    # Preserve unique request hashes for effects submitted before music was added.
    identity = {**payload, "documentId": record.id}
    if request.kind == "sound_effect":
        identity.pop("kind")
    digest = hashlib.sha256(json.dumps(identity, sort_keys=True).encode()).hexdigest()
    lock_editing_budget(db, record.workspace_id)
    prior = db.scalar(select(StudioGenerationJob).where(
        StudioGenerationJob.workspace_id == record.workspace_id,
        StudioGenerationJob.job_type == "external_call",
        StudioGenerationJob.idempotency_key == key,
    ))
    if prior:
        if (prior.provider, prior.payload_hash) != (PROVIDER, digest):
            raise ValueError("idempotency_payload_conflict")
        return out(prior)
    db.refresh(record)
    price = quote(record, request.duration_seconds, request.kind)
    if not price["available"]:
        raise ValueError("sound_generation_provider_not_configured")
    if status(db, record)["capMicrousd"] is None:
        raise ValueError("production_budget_required")
    if price["maxCostMicrousd"] > request.max_cost_microusd:
        raise ValueError("sound_generation_quote_exceeds_limit")
    amount = price["maxCostMicrousd"] / 1_000_000
    job = StudioGenerationJob(
        workspace_id=record.workspace_id, document_id=record.id, requested_by=user.id, job_type="external_call",
        provider=PROVIDER, idempotency_key=key, payload_hash=digest, correlation_id="sound-generation:" + record.id,
        status="running", progress=1, max_attempts=1, started_at=datetime.now(UTC),
        request_payload={**payload, "model": price["model"],
                         "billingScope": billing_scope(user, record.workspace_id, db)},
        result_payload={"estimatedCostUsd": amount, "quote": price},
    )
    db.add(job)
    reserve_monthly(db, job, amount, get_settings())
    job.result_payload = {**job.result_payload, "submissionStarted": True, "submissionOutcome": "unknown"}
    db.commit()
    try:
        secret = get_settings().studio_elevenlabs_sound_key.get_secret_value()
        data, outcome, provider_id, credits = submit_sound(secret, request)
        charge = None
        if credits is not None and request.kind == "sound_effect":
            charge = credits * get_settings().studio_elevenlabs_sound_max_usd_per_credit
        job.result_payload = {**job.result_payload, "submissionOutcome": outcome, "providerOperationId": provider_id,
                              "providerReportedCredits": credits, "providerCostUpperBoundUsd": charge}
        if charge is not None and charge > amount:
            # Retain the higher liability and surface a tariff discrepancy.
            job.result_payload = {**job.result_payload, "financialReservationUsd": charge}
            db.commit()
            raise ValueError("sound_generation_provider_cost_conflict")
        if outcome == "rejected":
            job.status, job.error_code = "failed", "sound_generation_provider_refused"
            job.result_payload = {**job.result_payload, "preflightFailure": True}
            db.commit()
        else:
            db.commit()
            finish(db, record, job, data, "audio/mpeg", ".mp3", source="elevenlabs")
    except Exception as error:
        db.rollback()
        job.status = "failed"
        job.error_code = "sound_generation_output_unavailable"
        if str(error) == "sound_generation_provider_cost_conflict":
            job.error_code = str(error)
        elif job.result_payload["submissionOutcome"] == "unknown":
            job.error_code = "sound_generation_outcome_unconfirmed"
        db.commit()
        if not isinstance(error, (ValueError, httpx.HTTPError, OSError)):
            raise
    return out(job)
