"""Project scene evidence onto an assembly plan without opening or rendering media."""

from fractions import Fraction
from math import ceil

from ...domain.studios.video_assembly import FPS
from ...domain.studios.scene_cards import AssemblyDraft
from . import scene_sound
from .scene_materials import restricted_asset_ids, video_access
from .timeline_markers import align_items


def positions(evidence, clock, draft, checksums):
    if not evidence:
        return {"status": "no_evidence"}
    if checksums.get(evidence.asset_id) != evidence.checksum:
        return {"status": "stale_media"}
    if clock == "cut":
        return {"status": "cut", "startMs": evidence.start_ms, "endMs": evidence.end_ms}
    if not draft:
        return {"status": "no_plan"}
    if any(checksums.get(key) != checksum for key, checksum in draft.checksums.items()):
        return {"status": "stale_plan"}

    assembly = draft.assembly
    timeline = list(assembly.clip_ranges())
    # Both intervals are half-open. A frame belongs to the range when its
    # timestamp, on the assembler's normalized 30 fps clock, is within it.
    source_start = (evidence.start_ms * FPS + 999) // 1000
    source_end = (evidence.end_ms * FPS + 999) // 1000
    occurrences = []
    for index, (clip, (clip_start, _)) in enumerate(zip(assembly.clips, timeline)):
        if clip.asset_id != evidence.asset_id:
            continue
        left = max(source_start, clip.start_frame)
        right = min(source_end, clip.start_frame + clip.duration_frames)
        if left >= right:
            continue
        start = clip_start + left - clip.start_frame
        end = clip_start + right - clip.start_frame
        overlaps = []
        for neighbor in (index - 1, index + 1):
            if not 0 <= neighbor < len(timeline):
                continue
            neighbor_start, neighbor_end = timeline[neighbor]
            overlap_start = max(start, neighbor_start)
            overlap_end = min(end, neighbor_end)
            if overlap_start < overlap_end:
                other = assembly.clips[neighbor]
                overlaps.append({"clipIndex": neighbor, "assetId": other.asset_id,
                                 "startFrame": overlap_start, "endFrame": overlap_end,
                                 "sourceStartFrame": other.start_frame + overlap_start - neighbor_start,
                                 "sourceEndFrame": other.start_frame + overlap_end - neighbor_start})
        occurrences.append({"clipIndex": index, "startFrame": start, "endFrame": end,
                            "sourceStartFrame": left, "sourceEndFrame": right, "overlaps": overlaps})

    return {"status": "mapped" if occurrences else "no_match", "fps": FPS, "occurrences": occurrences}


def timeline_interval(evidence, timeline, track, item):
    if (track.kind not in {"video", "overlay"} or item.asset_id != evidence.asset_id
            or not scene_sound.active_item(track, item)):
        return None
    step = scene_sound.frame_seconds(timeline) * Fraction(str(item.playback_rate))
    origin = scene_sound.source_start(item)
    # Source and timeline windows are half-open, including after retiming.
    first = max(0, ceil((Fraction(evidence.start_ms, 1000) - origin) / step))
    last = min(item.timeline.duration_frames, ceil((Fraction(evidence.end_ms, 1000) - origin) / step))
    if first >= last:
        return None
    start = item.timeline.start_frame
    return {"itemId": item.id, "startFrame": start + first, "endFrame": start + last}


def native_positions(evidence, timeline, items, item_id):
    occurrences = []
    for identifier, (track, item) in items.items():
        if item_id is not None and identifier != item_id:
            continue
        interval = timeline_interval(evidence, timeline, track, item)
        if interval is not None:
            occurrences.append(interval)
    occurrences.sort(key=lambda entry: (entry["startFrame"], entry["itemId"]))
    return {"status": "mapped" if occurrences else "no_match", "occurrences": occurrences,
            "frameRate": timeline.frame_rate.model_dump(by_alias=True)}


def coverage(card, contract, assets, *, timeline=None):
    saved = contract.composition.narrative.get("assemblyDraft")
    draft = AssemblyDraft.model_validate(saved) if saved else None
    checksums = {key: asset.checksum_sha256 for key, asset in assets.items()}
    restricted = restricted_asset_ids(contract)
    items = {}
    if timeline is not None:
        timeline, warnings = align_items(timeline)
        unresolved = {warning["itemId"] for warning in warnings}
        items = {key: value for key, value in scene_sound.timeline_items(timeline).items() if key not in unresolved}
    mapped = {}
    available_roles = set()
    unavailable = []
    continuity_notes_missing = []

    def map_window(shot, window):
        if shot.source.clock == "source" and timeline is not None:
            return native_positions(window, timeline, items, shot.timeline_item_id)
        return positions(window, shot.source.clock, draft, checksums)

    for shot in card.shots:
        identifier = str(shot.id)
        source = shot.source.evidence
        asset = assets.get(source.asset_id)
        if (not asset or checksums.get(source.asset_id) != source.checksum
                or video_access(asset, assets, restricted) != "linked"):
            mapped[identifier] = {"range": {"status": "stale_media"}}
            unavailable.append(identifier)
            continue
        available_roles.add(shot.role)
        if card.shots[0].id != shot.id and not shot.continuity_note:
            continuity_notes_missing.append(identifier)

        window = source.model_copy(update={"start_ms": shot.start_ms, "end_ms": shot.end_ms})
        item = {"range": map_window(shot, window), "sourceHandles": {
            "beforeMs": shot.start_ms - source.start_ms, "afterMs": source.end_ms - shot.end_ms,
        }}
        if shot.reading_window and shot.source.clock == "source":
            reading = source.model_copy(update=shot.reading_window.model_dump())
            item["reading"] = map_window(shot, reading)
        mapped[identifier] = item
    result = {"items": [shot.model_dump(mode="json", by_alias=True) for shot in card.shots], "positions": mapped}
    intent = card.coverage_intent
    if intent is not None:
        result["coverage"] = {"intent": intent.model_dump(by_alias=True),
                              "availableRoles": sorted(available_roles),
                              "missingRoles": [role for role in intent.required_roles if role not in available_roles],
                              "unavailableShotIds": unavailable,
                              "unannotatedJoins": continuity_notes_missing}
    return result
