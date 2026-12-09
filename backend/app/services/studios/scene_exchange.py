"""Version external scene work and produce ordinary timeline replacement operations."""

from fractions import Fraction
import json
from pathlib import Path
from uuid import uuid4
from zipfile import ZIP_STORED, ZipFile

from sqlalchemy import select, update

from ...domain.studios.scene_cards import SceneCards
from ...domain.studios.timeline_editor import VisualMotion
from ...models import CreativeDocument, VideoDirectionRevision
from ...providers.studios import scene_exchange_media, timeline_ffmpeg
from ..object_storage import get_object_storage, sha256_file
from . import timeline_compositions, timeline_editor, video_direction
from .compatibility import record_to_contract
from .media_storage import scoped_asset, write_asset

OPERATION = "scene_exchange"
PROJECT_TYPES = {
    "blender": {".blend"}, "cavalry": {".cv", ".cvc", ".zip"},
    "resolve": {".drp", ".drt", ".comp", ".otio", ".zip"},
    "capture": {".zip"}, "other": {".zip"},
}
VIDEO_TYPES = {".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska"}
LIMIT_BYTES = 512 * 1024**2


def scene_basis(record, scene_id, expected_revision=None):
    contract = record_to_contract(record)
    timeline_editor.editable(contract)
    if expected_revision is not None and contract.revision != expected_revision:
        raise ValueError("studio_document_conflict")
    timeline = contract.composition.media_timeline
    if timeline is None:
        raise ValueError("timeline_required")
    card = next((item for item in SceneCards.model_validate(
        contract.composition.narrative.get("sceneCards", {}),
    ).items if str(item.id) == str(scene_id)), None)
    if card is None:
        raise ValueError("scene_exchange_card_not_found")
    picture = [(track, item) for track in timeline.tracks if track.kind in {"video", "overlay"}
               for item in track.clips if item.id in card.timeline_item_ids and item.enabled]
    if not picture:
        raise ValueError("scene_exchange_picture_unlinked")
    ranges = []
    for start, end in sorted((item.timeline.start_frame, item.timeline.start_frame + item.timeline.duration_frames)
                             for _, item in picture):
        if ranges and start <= ranges[-1][1]:
            ranges[-1] = (ranges[-1][0], max(end, ranges[-1][1]))
        else:
            ranges.append((start, end))
    audio = [(track, item) for track in timeline.tracks if track.kind == "audio" for item in track.clips
             if item.enabled and any(start <= item.timeline.start_frame
                                     and item.timeline.start_frame + item.timeline.duration_frames <= end
                                     for start, end in ranges)]
    return contract, card, timeline, (ranges[0][0], ranges[-1][1]), {(track.id, item.id): (track, item)
                                                   for track, item in (*picture, *audio)}


def source_pins(db, record, contract, identifiers):
    assets = video_direction.project_assets(db, record)
    pins = {}
    for identifier in sorted(set(identifiers)):
        if identifier not in assets:
            raise ValueError("scene_exchange_asset_not_in_project")
        asset = scoped_asset(db, record.workspace_id, identifier)
        timeline_editor.verify_assembly_usage(db, contract, asset)
        pins[identifier] = asset.checksum_sha256
    return pins


def tool_transports():
    from .scene_blender import available_image

    blender = available_image()
    blender_transport = "files"
    if blender:
        blender_transport = "isolated_queue" if blender.startswith("spool:") else "local_queue"
    return {"native": "timeline", "blender": blender_transport, "cavalry": "files",
            "resolve": "files", "capture": "files"}


def brief(db, record, scene_id, revision, source_asset_ids=()):
    contract, card, timeline, (start, end), slots = scene_basis(record, scene_id, revision)
    page = contract.composition.pages[0]
    candidates = [{"trackId": track.id, "itemId": item.id, "kind": track.kind,
                   "assetId": item.asset_id, "startFrame": item.timeline.start_frame,
                   "durationFrames": item.timeline.duration_frames, "locked": track.locked or item.locked}
                  for track, item in slots.values()]
    native_ids = {item.asset_id for _, item in slots.values() if item.composition_revision_id}
    native = {identifier: value for identifier, value in timeline_compositions.resolve(db, record, contract).items()
              if identifier in native_ids} if native_ids else {}
    pins = source_pins(db, record, contract, [
        *source_asset_ids, *(item.asset_id for _, item in slots.values() if not item.composition_revision_id),
        *timeline_compositions.asset_checksums(native),
    ])
    return {"documentId": record.id, "sceneId": str(card.id), "expectedRevision": contract.revision,
            "scene": card.model_dump(mode="json", by_alias=True),
            "startFrame": start, "endFrame": end,
            "frameRate": timeline.frame_rate.model_dump(mode="json", by_alias=True),
            "width": page.width, "height": page.height, "audioSampleRate": 48000,
            "tools": tool_transports(),
            "compositions": {key: {"definition": source.scene.model_dump(mode="json", by_alias=True),
                                   "sourceChecksums": source.checksums} for key, source in native.items()},
            "targets": candidates, "sources": pins}


def bundle(db, record, manifest, target):
    total = 0
    with ZipFile(target, "w", ZIP_STORED) as archive:
        files = {}
        for identifier, checksum in manifest["sources"].items():
            asset = scoped_asset(db, record.workspace_id, identifier, checksum)
            with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
                total += path.stat().st_size
                if total > LIMIT_BYTES:
                    raise ValueError("scene_exchange_size_limit")
                if sha256_file(path) != checksum:
                    raise ValueError("direction_material_changed")
                suffix = Path(asset.storage_key).suffix.lower()
                files[identifier] = f"media/{asset.id}{suffix}"
                archive.write(path, files[identifier])
        archive.writestr("cena-clicko.json", json.dumps({**manifest, "files": files}, ensure_ascii=False, indent=2))
        archive.writestr("LEIA-ME.txt", "Os quadros usam o relógio da timeline. O fim é exclusivo. "
                         "Exporte imagem sem áudio ou um ZIP de quadros PNG numerados. "
                         "Exporte cada faixa sonora em WAV 48 kHz. "
                         "A arte deve usar o enquadramento do projeto e preservar folgas de emenda.\n")


def target_slot(slots, target):
    pair = slots.get((target.track_id, target.item_id))
    if pair is None:
        raise ValueError("scene_exchange_target_outside_scene")
    track, item = pair
    if track.locked or item.locked or item.playback_rate != 1:
        raise ValueError("scene_exchange_target_requires_unlocked_normal_speed")
    return pair


def check_original_audio(db, record, track, item):
    if (track.kind == "audio" or item.composition_revision_id
            or not VisualMotion.model_validate(item.transform).original_audio_enabled):
        return
    asset = scoped_asset(db, record.workspace_id, item.asset_id)
    if not (asset.media_type or "").startswith("video/"):
        return
    with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
        if sha256_file(path) != asset.checksum_sha256:
            raise ValueError("direction_material_changed")
        if any(stream["codec_type"] == "audio" for stream in timeline_ffmpeg.probe(path)["streams"]):
            raise ValueError("scene_exchange_separate_original_audio")


def inspect_media(path, target, track, item, fps, page):
    suffix = path.suffix.lower()
    media_type = ("audio/wav" if suffix == ".wav" else None) if track.kind == "audio" else VIDEO_TYPES.get(suffix)
    if not media_type:
        raise ValueError("scene_exchange_media_type")
    info = timeline_ffmpeg.probe(path)
    streams = info["streams"]
    expected = target.source_start_frame + item.timeline.duration_frames
    if track.kind == "audio":
        if (target.alpha or len(streams) != 1 or streams[0]["codec_type"] != "audio"
                or streams[0].get("sample_rate") != "48000" or not streams[0].get("codec_name", "").startswith("pcm_")
                or info["format"].get("format_name") != "wav"):
            raise ValueError("scene_exchange_wav_48khz_required")
    else:
        if len(streams) != 1 or streams[0]["codec_type"] != "video":
            raise ValueError("scene_exchange_picture_only_required")
        stream = streams[0]
        if (stream.get("width"), stream.get("height")) != (page.width, page.height):
            raise ValueError("scene_exchange_picture_size_mismatch")
        try:
            rates = [Fraction(stream[key]) for key in ("r_frame_rate", "avg_frame_rate")
                     if stream.get(key) not in (None, "0/0")]
        except (ValueError, ZeroDivisionError):
            rates = []
        if not rates or any(rate != fps for rate in rates):
            raise ValueError("scene_exchange_frame_rate_mismatch")
        tags = {k.lower(): v for k, v in stream.get("tags", {}).items()}
        alpha = str(tags.get("alpha_mode")) == "1" or stream.get("pix_fmt", "").startswith(
            ("rgba", "bgra", "argb", "abgr", "yuva", "gbrap", "ya"),
        )
        if target.alpha != alpha:
            raise ValueError("scene_exchange_alpha_mismatch")
        if alpha:
            timeline_ffmpeg.alpha_decoder(info)
        if str(stream.get("nb_frames", "")).isdigit() and int(stream["nb_frames"]) < expected:
            raise ValueError("scene_exchange_media_too_short")
    if Fraction(info["format"]["duration"]) + Fraction(1, 1000) < expected / fps:
        raise ValueError("scene_exchange_media_too_short")
    return media_type


def result_row(db, record, scene_id, exchange_id):
    row = db.get(VideoDirectionRevision, exchange_id)
    if (row is None or row.document_id != record.id or row.operation != OPERATION
            or row.status != "succeeded" or row.result["sceneId"] != str(scene_id)):
        raise ValueError("scene_exchange_not_found")
    return row


def history(db, record, scene_id, before=None):
    statement = select(VideoDirectionRevision).where(
        VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.operation == OPERATION,
        VideoDirectionRevision.status == "succeeded",
        VideoDirectionRevision.result["sceneId"].as_string() == str(scene_id),
    )
    if before:
        cursor = result_row(db, record, scene_id, before)
        statement = statement.where((VideoDirectionRevision.created_at < cursor.created_at)
                                    | ((VideoDirectionRevision.created_at == cursor.created_at)
                                       & (VideoDirectionRevision.id < cursor.id)))
    rows = list(db.scalars(statement.order_by(VideoDirectionRevision.created_at.desc(),
                                              VideoDirectionRevision.id.desc()).limit(26)))
    timeline = record_to_contract(record).composition.media_timeline
    current = {(track.id, clip.id): clip.asset_id for track in timeline.tracks
               for clip in getattr(track, "clips", ())} if timeline else {}
    return {"revision": record.revision, "items": [
        {**row.result, "basisChanged": row.document_revision != record.revision,
         "inCurrentCut": bool(row.result["targets"]) and all(
             current.get((entry["trackId"], entry["itemId"])) == entry["assetId"] for entry in row.result["targets"]
         )} for row in rows[:25]
    ], "nextBefore": rows[24].id if len(rows) > 25 else None}


def register(db, record, scene_id, request, key, media, source=None, *, source_record=None, cancelled=lambda: False):
    if len(media) != len(request.targets):
        raise ValueError("scene_exchange_files_do_not_match_targets")
    if ((not media and source is None)
            or (source is not None and source.suffix.lower() not in PROJECT_TYPES[request.tool])
            or (source is None and source_record is None and request.tool in {"blender", "cavalry", "resolve"})):
        raise ValueError("scene_exchange_project_source_required")
    paths = [*media, *([source] if source else [])]
    sizes = [path.stat().st_size for path in paths]
    if not all(sizes) or sum(sizes) > LIMIT_BYTES:
        raise ValueError("scene_exchange_size_limit")
    request_key = "exchange:" + timeline_editor.digest(key)
    payload = request.model_dump(mode="json", by_alias=True)
    fingerprint = timeline_editor.digest({"sceneId": str(scene_id), "request": payload,
                                         "files": [(p.suffix.lower(), sha256_file(p)) for p in paths],
                                         "source": source_record.checksum_sha256 if source_record else None})

    def replay():
        previous = db.scalar(select(VideoDirectionRevision).where(
            VideoDirectionRevision.document_id == record.id, VideoDirectionRevision.request_key == request_key,
        ))
        if previous:
            if previous.input_snapshot["digest"] != fingerprint:
                raise ValueError("scene_exchange_idempotency_conflict")
            for result in previous.result["media"]:
                scoped_asset(db, record.workspace_id, result["assetId"], result["checksumSha256"])
            return previous.result
        return None

    if prior := replay():
        return prior
    contract, _, timeline, _, slots = scene_basis(record, scene_id, request.expected_revision)
    if request.parent_exchange_id:
        result_row(db, record, scene_id, request.parent_exchange_id)
    frame_rate = timeline.frame_rate
    fps = Fraction(frame_rate.numerator, frame_rate.denominator)
    pins = source_pins(db, record, contract, request.source_asset_ids)
    checked = []
    page = contract.composition.pages[0]
    for target, path in zip(request.targets, media, strict=True):
        track, item = target_slot(slots, target)
        check_original_audio(db, record, track, item)
        if track.kind != "audio" and path.suffix.lower() == ".zip":
            path = scene_exchange_media.encode_png_sequence(path, fps, page.width, page.height, target.alpha, LIMIT_BYTES)
        checked.append((target, path, track, item, inspect_media(path, target, track, item, fps, page)))
    if sum(path.stat().st_size for _, path, *_ in checked) + (source.stat().st_size if source else 0) > LIMIT_BYTES:
        raise ValueError("scene_exchange_size_limit")

    db.execute(update(CreativeDocument).where(CreativeDocument.id == record.id)
               .values(revision=CreativeDocument.revision))
    db.refresh(record)
    if prior := replay():
        db.commit()
        return prior
    if record.revision != request.expected_revision:
        raise ValueError("studio_document_conflict")
    if pins != source_pins(db, record, contract, pins):
        raise ValueError("direction_material_changed")
    if cancelled():
        raise InterruptedError("scene_exchange_cancelled")

    exchange_id = str(uuid4())
    files = []
    assets, ops, targets = [], [], []
    project = source_record
    try:
        if source is not None:
            project, storage, storage_key = write_asset(
                db, record, source, suffix=source.suffix.lower(), media_type="application/octet-stream",
                source_name="clicko-scene-exchange", title=request.label + " · Projeto editável",
                metadata={"sceneExchangeProject": {"sceneId": str(scene_id), "tool": request.tool}},
            )
            files.append((storage, storage_key))
        if project is not None:
            assets.append({"assetId": project.id, "checksumSha256": project.checksum_sha256, "role": "project"})
        for target, path, track, item, media_type in checked:
            role = "audio" if track.kind == "audio" else "picture"
            provenance = {"sceneId": str(scene_id), "exchangeId": exchange_id, "tool": request.tool,
                          "projectAssetId": project.id if project else None,
                          "projectChecksumSha256": project.checksum_sha256 if project else None, "sources": pins}
            asset, storage, storage_key = write_asset(
                db, record, path, suffix=path.suffix.lower(), media_type=media_type,
                asset_type="audio" if role == "audio" else "video", source_name="clicko-scene-exchange",
                title=request.label, metadata={"sceneExchange": provenance},
            )
            files.append((storage, storage_key))
            assets.append({"assetId": asset.id, "checksumSha256": asset.checksum_sha256, "role": role})
            ops.append({"kind": "replace", "trackId": track.id, "itemId": item.id, "assetId": asset.id,
                        "sourceStartMicroseconds": round(target.source_start_frame * 1_000_000 / fps)})
            targets.append({"trackId": track.id, "itemId": item.id, "startFrame": item.timeline.start_frame,
                            "endFrame": item.timeline.start_frame + item.timeline.duration_frames,
                            "alpha": target.alpha, "assetId": asset.id})
        result = {"exchangeId": exchange_id, "sceneId": str(scene_id), "documentRevision": record.revision,
                  "tool": request.tool, "toolVersion": request.tool_version, "label": request.label,
                  "parentExchangeId": request.parent_exchange_id,
                  "decision": request.decision, "media": assets, "operations": ops, "targets": targets,
                  "sourceChecksums": pins, "costUsd": 0, "state": "ready" if media else "source_only"}
        if cancelled():
            raise InterruptedError("scene_exchange_cancelled")
        db.add(VideoDirectionRevision(id=exchange_id, document_id=record.id, document_revision=record.revision,
                                     request_key=request_key, operation=OPERATION, status="succeeded",
                                     input_snapshot={"digest": fingerprint, "request": payload}, result=result))
        db.commit()
        return result
    except Exception:
        db.rollback()
        for storage, storage_key in files:
            storage.delete(storage_key)
        raise
