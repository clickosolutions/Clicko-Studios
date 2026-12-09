"""Exchange a pinned motion cut with another editor, including its source project."""

from fractions import Fraction
from pathlib import Path, PurePosixPath
import json
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_STORED, ZipFile

import opentimelineio as otio

from ...domain.studios.contracts import CreativeDocumentV1
from ...models import CreativeDocument, VideoDirectionRevision
from ...providers.studios import timeline_ffmpeg
from ..object_storage import get_object_storage, sha256_file
from . import timeline_editor
from .media_storage import scoped_asset
from .scene_sound import resolved_timeline_events


def frame_range(start, length, fps):
    return otio.opentime.TimeRange(otio.opentime.RationalTime(start, fps),
                                   otio.opentime.RationalTime(length, fps))


def make_clip(item, media, rate):
    start = item.source.start_microseconds if item.source else 0
    source_start = start * rate / 1_000_000
    source_length = item.timeline.duration_frames
    name = item.label or media["title"]
    reference = otio.schema.ExternalReference(target_url=media["path"])
    output = otio.schema.Clip(name=name, media_reference=reference,
                             source_range=frame_range(source_start, source_length, rate))
    output.metadata["clicko"] = {
        "itemId": item.id, "assetId": item.asset_id, "sourceMicroseconds": start,
        "playbackRate": item.playback_rate, "sourceChecksum": media.get("original", media)["checksum"],
        "motion": item.transform, "keyframes": item.keyframes,
    }
    if item.playback_rate != 1:
        output.effects.append(otio.schema.LinearTimeWarp(time_scalar=item.playback_rate))
    return output


def ranges_with_handles(intervals, duration):
    merged = []
    for start, end in sorted((max(0, a - 4), min(duration, b + 4)) for a, b in intervals):
        if start >= end:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged


def serial_lanes(clips):
    """OTIO tracks are sequential; represent legal overlapping clips as lanes."""
    lanes = []
    for clip in sorted(clips, key=lambda item: item.timeline.start_frame):
        start = clip.timeline.start_frame
        for lane in lanes:
            previous = lane[-1].timeline
            if previous.start_frame + previous.duration_frames <= start:
                lane.append(clip)
                break
        else:
            lanes.append([clip])
    return lanes


def build_timeline(contract, media, reference_path):
    from ...domain.studios.timeline_transitions import active_transitions, window

    timeline = contract.composition.media_timeline
    page = contract.composition.pages[0]
    ratio = Fraction(timeline.frame_rate.numerator, timeline.frame_rate.denominator)
    fps = float(ratio)
    composition = otio.schema.Timeline(name=contract.title, global_start_time=otio.opentime.RationalTime(0, fps))
    composition.metadata["clicko"] = {
        "documentRevision": contract.revision, "durationFrames": timeline.duration_frames,
        "frameRate": str(ratio), "width": page.width, "height": page.height,
    }
    baked_intervals = [(0, timeline.duration_frames)] if page.layers else []
    unsupported = []
    captions = []
    native_transitions = {}
    for transition, pair in active_transitions(timeline, 0, timeline.duration_frames):
        if (transition.kind == "dissolve" and transition.easing == "linear"
                and pair.left.playback_rate == pair.right.playback_rate == 1
                and not (pair.left.composition_revision_id or pair.right.composition_revision_id)):
            native_transitions[(pair.track.id, pair.left.id, pair.right.id)] = (transition, window(pair, transition))
        else:
            baked_intervals.append(window(pair, transition))
    for track in timeline.tracks:
        if track.kind == "caption":
            for cue in track.cues:
                start = cue.timeline.start_frame
                end = start + cue.timeline.duration_frames
                captions.append((start, end, cue.text))
                baked_intervals.append((start, end))
            continue
        if track.kind not in {"video", "audio", "overlay"}:
            continue
        clips = [item for item in track.clips if item.enabled and not getattr(track, "muted", False)]
        # Preserve priority on tracks where the canonical compositor draws overlapping clips.
        lanes = serial_lanes(clips)
        overlaps = len(lanes) > 1
        masked = any(mask.kind == "mask" and mask.target_track_id == track.id for mask in timeline.tracks)
        for index, lane in enumerate(lanes):
            target = otio.schema.Track(
                name=track.name if index == 0 else f"{track.name} {index + 1}",
                kind=otio.schema.TrackKind.Audio if track.kind == "audio" else otio.schema.TrackKind.Video,
            )
            cursor = 0
            preceding = None
            for item in lane:
                start, length = item.timeline.start_frame, item.timeline.duration_frames
                if start > cursor:
                    target.append(otio.schema.Gap(source_range=frame_range(0, start - cursor, fps)))
                if entry := native_transitions.pop((track.id, preceding, item.id), None):
                    transition, _ = entry
                    target.append(otio.schema.Transition(
                        name=transition.id, transition_type=otio.schema.TransitionTypes.SMPTE_Dissolve,
                        in_offset=otio.opentime.RationalTime(transition.before_frames, fps),
                        out_offset=otio.opentime.RationalTime(transition.after_frames, fps),
                    ))
                clip = make_clip(item, media[item.asset_id], fps)
                if item.composition_revision_id:
                    clip.source_range = frame_range(start, length, fps)
                    clip.metadata["clicko"]["compositionRevisionId"] = str(item.composition_revision_id)
                    baked_intervals.append((start, start + length))
                target.append(clip)
                preceding = item.id
                cursor = start + length
                complex_visual = track.kind != "audio" and (
                    item.keyframes or item.transform or masked or overlaps or track.kind == "overlay"
                    or item.playback_rate != 1
                )
                if complex_visual:
                    baked_intervals.append((start, cursor))
                if media[item.asset_id].get("program"):
                    unsupported.append({"itemId": item.id, "treatment": "scene_program_source_included"})
            if cursor < timeline.duration_frames:
                target.append(otio.schema.Gap(source_range=frame_range(0, timeline.duration_frames - cursor, fps)))
            composition.tracks.append(target)

    baked_intervals.extend(bounds for _, bounds in native_transitions.values())
    reference = otio.schema.ExternalReference(target_url=reference_path)
    review = otio.schema.Track(name="Acabamento de imagem · referência Clicko", kind=otio.schema.TrackKind.Video)
    cursor = 0
    baked = ranges_with_handles(baked_intervals, timeline.duration_frames)
    for start, end in baked:
        if start > cursor:
            review.append(otio.schema.Gap(source_range=frame_range(0, start - cursor, fps)))
        review.append(otio.schema.Clip(name="Composição Clicko", media_reference=reference.clone(),
                                     source_range=frame_range(start, end - start, fps)))
        cursor = end
    if baked or len(composition.tracks) == 0:
        if cursor < timeline.duration_frames:
            review.append(otio.schema.Gap(source_range=frame_range(0, timeline.duration_frames - cursor, fps)))
        composition.tracks.append(review)

    events = resolved_timeline_events(timeline)
    for track in timeline.tracks:
        if track.kind != "marker":
            continue
        for marker in track.markers:
            event = events[marker.id]
            if event["frame"] is not None:
                composition.tracks[0].markers.append(otio.schema.Marker(
                    name=marker.label, marked_range=frame_range(event["frame"], 1, fps),
                    metadata={"clicko": {"markerId": marker.id}},
                ))
    return composition, captions, baked, unsupported


def subtitle_time(frame, fps):
    total = round(frame * 1000 / fps)
    hours, remainder = divmod(total, 3_600_000)
    minutes, remainder = divmod(remainder, 60_000)
    seconds, millis = divmod(remainder, 1000)
    return f"{hours:02}:{minutes:02}:{seconds:02},{millis:03}"


def resolve_alpha_proxy(source, destination, decoder):
    """Keep timing and alpha when supplying an external finishing codec."""
    try:
        subprocess.run([
            timeline_ffmpeg.tool("ffmpeg"), "-nostdin", "-v", "error", "-y",
            "-threads", "2", "-c:v", decoder, "-i", str(source),
            "-map", "0:v:0", "-map", "0:a?", "-fps_mode", "passthrough", "-c:a", "pcm_s24le",
            "-c:v", "prores_ks", "-profile:v", "4", "-pix_fmt", "yuva444p10le", "-alpha_bits", "16",
            "-threads", "2", str(destination),
        ], check=True, capture_output=True, timeout=120, stdin=subprocess.DEVNULL,
           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError("timeline_interchange_resolve_alpha_unavailable") from error


def write_bundle(db, job, target, *, editor=None):
    contract = CreativeDocumentV1.model_validate(job.request_payload["documentSnapshot"])
    from . import timeline_compositions

    rendered = timeline_editor.expanded_snapshot(timeline_editor.preview_snapshot(contract, None))
    record = db.get(CreativeDocument, job.document_id)
    compositions = timeline_compositions.resolve(db, record, rendered)
    composition_sources = dict(compositions)
    refs = {asset.id: asset.checksum for asset in contract.assets}
    identifiers = timeline_editor.validate(rendered, require_content=True)
    # Include linked takes, editable scene sources and stems referenced in the revision.
    from ...domain.studios.professional_editing import ProfessionalSequences
    from .professional_edits import sequence_asset_ids

    if data := contract.composition.narrative.get(timeline_editor.SEQUENCE_KEY):
        sequences = ProfessionalSequences.model_validate(data)
        identifiers |= sequence_asset_ids(sequences)
        for sequence in sequences.sequences:
            composition_sources.update(timeline_compositions.resolve(
                db, record, timeline_editor.with_timeline(contract, sequence.timeline),
            ))
    identifiers.difference_update(composition_sources)
    identifiers.update(timeline_compositions.asset_checksums(composition_sources))
    identities = {key: scoped_asset(db, job.workspace_id, key, refs[key]) for key in identifiers}
    pending = list(identities.values())
    while pending:
        asset = pending.pop()
        timeline_editor.verify_assembly_usage(db, contract, asset)
        meta = asset.object_metadata or {}
        derived = [(item["assetId"], item["checksumSha256"])
                   for item in meta.get("sceneProgram", {}).get("sources", [])]
        derived += [(key, refs.get(key)) for key in meta.get("audioSourceIds", [])]
        if tracked := meta.get("surfaceTrack"):
            derived.append((tracked["sourceAssetId"], tracked["sourceChecksumSha256"]))
        if exchange := meta.get("sceneExchange"):
            derived.extend(exchange["sources"].items())
            if exchange["projectAssetId"]:
                derived.append((exchange["projectAssetId"], exchange.get("projectChecksumSha256")))
        if (meta.get("timelineMix") or {}).get("role") == "master" and meta.get("directionRevisionId"):
            revision = db.get(VideoDirectionRevision, meta["directionRevisionId"])
            if revision and revision.document_id == job.document_id and revision.status == "succeeded":
                derived += [
                    (item["assetId"], refs.get(item["assetId"]))
                    for item in (revision.result or {}).get("media", [])
                    if item.get("role") in {"voice", "music", "effects", "ambience"}
                ]
        for key, checksum in derived:
            if key not in identities:
                source = scoped_asset(db, job.workspace_id, key, checksum)
                identities[key] = source
                pending.append(source)
        if len(identities) > 1000:
            raise ValueError("timeline_interchange_reference_limit")
    outcome = job.result_payload or {}
    master = scoped_asset(db, job.workspace_id, outcome["assetId"], outcome["checksumSha256"])
    media, programs = {}, {}
    ref_path = "referencia-clicko.mp4"
    total = 0
    with ZipFile(target, "w", compression=ZIP_STORED) as bundle:
        def add_file(path, name):
            nonlocal total
            total += path.stat().st_size
            if total > 1024**3:
                raise ValueError("timeline_media_size_limit")
            bundle.write(path, name)

        def add_asset(asset, name, *, picture_proxy=False):
            entry = {"path": name, "checksum": asset.checksum_sha256, "mediaType": asset.media_type}
            with get_object_storage(asset.storage_backend).materialize(asset.storage_key) as path:
                if sha256_file(path) != asset.checksum_sha256:
                    raise ValueError("timeline_material_changed")
                add_file(path, name)
                if picture_proxy and editor == "resolve" and PurePosixPath(name).suffix == ".webm":
                    decoder = timeline_ffmpeg.alpha_decoder(timeline_ffmpeg.probe(path))
                    if decoder:
                        proxy_name = "resolve/" + PurePosixPath(name).with_suffix(".mov").name
                        with TemporaryDirectory(prefix="clicko-resolve-alpha-") as directory:
                            proxy = Path(directory) / "alpha.mov"
                            resolve_alpha_proxy(path, proxy, decoder)
                            add_file(proxy, proxy_name)
                            return {"path": proxy_name, "checksum": sha256_file(proxy),
                                    "mediaType": "video/quicktime", "original": entry}
            return entry

        picture_assets = {clip.asset_id for track in rendered.composition.media_timeline.tracks
                          if track.kind in {"video", "overlay"} for clip in track.clips if clip.enabled}

        for index, (identifier, asset) in enumerate(sorted(identities.items()), 1):
            suffix = PurePosixPath(asset.storage_key).suffix.lower()
            if not re.fullmatch(r"\.[a-z0-9]{1,8}", suffix):
                raise ValueError("timeline_interchange_source_type")
            path = f"media/origem-{index:03}{suffix}"
            meta = asset.object_metadata or {}
            media[identifier] = {**add_asset(asset, path, picture_proxy=identifier in picture_assets),
                                 "title": asset.title, "role": (meta.get("timelineMix") or {}).get("role")}
            if exchange := meta.get("sceneExchange"):
                media[identifier]["sceneExchange"] = exchange
            if program := meta.get("sceneProgram"):
                media[identifier]["program"] = program
                direction_revision_id = meta.get("directionRevisionId")
                revision = db.get(VideoDirectionRevision, direction_revision_id) if direction_revision_id else None
                if revision and revision.document_id == job.document_id:
                    request = revision.input_snapshot.get("request", {})
                    if request.get("program"):
                        programs[identifier] = request["program"]

        add_asset(master, ref_path)
        for identifier in compositions:
            media[identifier] = {"path": ref_path, "title": "Composição Clicko", "checksum": master.checksum_sha256}
        timeline, captions, baked, unsupported = build_timeline(rendered, media, ref_path)
        bundle.writestr("sequencia.otio", otio.adapters.write_to_string(timeline, adapter_name="otio_json"))
        bundle.writestr("plano-clicko.json", json.dumps({
            "schemaVersion": "studio.timeline-interchange.v1", "documentRevision": contract.revision,
            **({"editor": editor} if editor else {}),
            "timeline": contract.composition.media_timeline.model_dump(mode="json", by_alias=True),
            "sequences": contract.composition.narrative.get(timeline_editor.SEQUENCE_KEY),
            "pages": [page.model_dump(mode="json", by_alias=True) for page in contract.composition.pages],
            "media": media, "programs": programs,
            "compositions": {
                identifier: {"definition": layered.scene.model_dump(mode="json", by_alias=True),
                             "sourceChecksums": layered.checksums}
                for identifier, layered in composition_sources.items()
            },
            "reference": {"path": ref_path, "checksum": master.checksum_sha256},
            "bakedPictureRanges": baked, "programClips": unsupported,
        }, ensure_ascii=False, indent=2))
        if captions:
            rate = rendered.composition.media_timeline.frame_rate
            fps = rate.numerator / rate.denominator
            entries = [
                f"{i}\n{subtitle_time(start, fps)} --> {subtitle_time(end, fps)}\n{text}\n"
                for i, (start, end, text) in enumerate(sorted(captions), 1)
            ]
            bundle.writestr("legendas.srt", "\n".join(entries))
        resolve_note = ("A sequência aponta para MOV ProRes 4444 onde havia um WebM transparente. "
                        "Os arquivos originais estão em media/ e no manifesto.\n" if editor == "resolve" else "")
        bundle.writestr("LEIA-ME.txt",
                        "Extraia o ZIP e abra sequencia.otio. Religue as mídias pelo manifesto plano-clicko.json. "
                        "A pista Acabamento de imagem usa trechos do master com quatro quadros de margem. "
                        "Desative essa pista para editar os planos abaixo. Compare o áudio ao master na revisão final.\n"
                        + resolve_note)
