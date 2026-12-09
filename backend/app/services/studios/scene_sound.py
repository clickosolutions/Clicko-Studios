"""Resolve editorial events and audio against a revisioned cut."""

import json
from collections import Counter
from fractions import Fraction
from hashlib import sha256
from math import isfinite

from ...domain.studios.scene_cards import AssemblyDraft
from ...domain.studios.video_direction import AudioLayer, DirectionRequest, FPS, TimelineMix
from .editing_resources import analysis_only
from .scene_reference_intake import ensure_project_usage


def native_timeline(contract):
    if contract.composition.narrative.get("editingMode") == "motion":
        return contract.composition.media_timeline
    return None


def timeline_fingerprint(timeline):
    value = timeline.model_dump(mode="json", by_alias=True)
    # An image-only transition and a newly bound mix both leave the cue clock intact.
    value["tracks"] = [track for track in value["tracks"] if track["kind"] != "audio"]
    value.pop("transitions", None)
    return sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def timeline_items(timeline):
    if timeline is None:
        return {}
    return {
        item.id: (track, item)
        for track in timeline.tracks if track.kind in {"video", "overlay", "caption"}
        for item in (track.cues if track.kind == "caption" else track.clips)
    }


def active_item(track, item):
    return not getattr(track, "muted", False) and getattr(item, "enabled", True)


def timeline_events(timeline):
    if timeline is None:
        return {}
    items = timeline_items(timeline)
    markers = [marker for track in timeline.tracks if track.kind == "marker" for marker in track.markers]
    marker_counts = Counter(marker.id for marker in markers)
    events = {}
    for marker in markers:
        frame, issue = marker.frame, marker.anchor_issue
        if marker_counts[marker.id] > 1:
            issue = "marker_ambiguous"
        elif not issue and marker.item_id:
            linked = items.get(marker.item_id)
            if not linked:
                issue = "anchor_missing"
            else:
                track, item = linked
                if not active_item(track, item):
                    issue = "anchor_inactive"
                elif marker.item_frame >= item.timeline.duration_frames:
                    issue = "anchor_trimmed"
                else:
                    frame = item.timeline.start_frame + marker.item_frame
        if not issue and frame >= timeline.duration_frames:
            issue = "outside_timeline"
        events[marker.id] = {"frame": None if issue else frame, "issue": issue}
    return events


def resolved_timeline_events(timeline):
    if timeline is None:
        return {}
    from .timeline_markers import align_items

    aligned, warnings = align_items(timeline)
    events = timeline_events(aligned)
    unresolved = {warning["itemId"] for warning in warnings}
    for track in aligned.tracks:
        if track.kind != "marker":
            continue
        for marker in track.markers:
            if marker.item_id in unresolved and not events[marker.id]["issue"]:
                events[marker.id] = {"frame": None, "issue": "anchor_dependency_unresolved"}
    return events


def timeline_item_positions(timeline, item_ids):
    items = timeline_items(timeline)
    result = {}
    for item_id in item_ids:
        linked = items.get(item_id)
        if not linked:
            result[item_id] = {"status": "item_missing"}
            continue
        track, item = linked
        start = item.timeline.start_frame
        result[item_id] = {"status": "mapped" if active_item(track, item) else "item_inactive",
                           "trackId": track.id, "startFrame": start,
                           "endFrame": start + item.timeline.duration_frames}
    return result


def frame_seconds(timeline):
    return Fraction(timeline.frame_rate.denominator, timeline.frame_rate.numerator)


def source_start(item):
    source = getattr(item, "source", None)
    return Fraction(source.start_microseconds, 1_000_000) if source else Fraction(0)


def rebase_timeline_markers(before, after):
    """Keep a linked event on the same source time during trim or retiming."""
    if before is None:
        return after
    old_items, new_items = timeline_items(before), timeline_items(after)
    previous = {marker.id: marker for track in before.tracks if track.kind == "marker" for marker in track.markers}
    old_frame, new_frame = frame_seconds(before), frame_seconds(after)

    def rebase(marker):
        old = previous.get(marker.id)
        if not old or not marker.item_id or marker.anchor_issue:
            return marker
        if (old.item_id, old.item_frame, old.anchor_issue) != (marker.item_id, marker.item_frame, marker.anchor_issue):
            return marker
        if marker.item_id not in new_items or marker.item_id not in old_items:
            return marker.model_copy(update={"anchor_issue": "anchor_missing"})
        _, source = old_items[marker.item_id]
        _, target = new_items[marker.item_id]
        if getattr(source, "asset_id", None) != getattr(target, "asset_id", None):
            return marker.model_copy(update={"anchor_issue": "anchor_source_changed"})
        old_rate = Fraction(str(getattr(source, "playback_rate", 1)))
        new_rate = Fraction(str(getattr(target, "playback_rate", 1)))
        same_clock = (source_start(source), old_frame, old_rate) == (source_start(target), new_frame, new_rate)
        if same_clock:
            return marker
        source_position = source_start(source) + marker.item_frame * old_frame * old_rate
        distance = source_position - source_start(target)
        target_position = distance / (new_frame * new_rate)
        # A microsecond of tolerance absorbs serialization rounding at the
        # cut boundary without letting a trimmed event jump into the clip.
        local = round(target_position)
        if distance < -Fraction(1, 1_000_000) or not 0 <= local < target.timeline.duration_frames:
            return marker.model_copy(update={"anchor_issue": "anchor_trimmed"})
        return marker.model_copy(update={"item_frame": local})

    tracks = [track.model_copy(update={"markers": [rebase(marker) for marker in track.markers]})
              if track.kind == "marker" else track for track in after.tracks]
    return after.model_copy(update={"tracks": tracks})


def anchor_source(card, anchor):
    shot = next((item for item in card.shots if item.id == anchor.shot_id), None) if anchor.shot_id else None
    if anchor.shot_id and shot is None:
        return None, "shot_missing"
    evidence = shot.source.evidence if shot else card.evidence
    clock = shot.source.clock if shot else card.evidence_clock
    if evidence is None or clock != "source":
        return None, "source_required"
    start_ms, end_ms = (shot.start_ms, shot.end_ms) if shot else (evidence.start_ms, evidence.end_ms)
    if not Fraction(start_ms, 1000) <= anchor_position(anchor) < Fraction(end_ms, 1000):
        return None, "outside_evidence"
    return evidence, None


def anchor_position(anchor):
    if anchor.source_microseconds is not None:
        return Fraction(anchor.source_microseconds, 1_000_000)
    # Existing evidence frames use the legacy 30 fps source convention.
    return Fraction(anchor.source_frame, FPS)


def resolve_layer(layer, card, assembly, checksums, expected_source):
    if layer.event_anchor is not None:
        return None, "timeline_required"
    anchor = layer.anchor
    if anchor is None:
        return layer.offset_frames, None
    evidence, issue = anchor_source(card, anchor)
    if issue:
        return None, issue
    if (checksums.get(evidence.asset_id) != evidence.checksum or expected_source
            and (evidence.asset_id, evidence.checksum) != (expected_source.asset_id, expected_source.checksum)):
        return None, "source_changed"
    position = anchor_position(anchor) * FPS
    frame = round(position)
    occurrences = [
        start + min(frame - clip.start_frame, clip.duration_frames - 1)
        for clip, (start, _) in zip(assembly.clips, assembly.clip_ranges(), strict=True)
        if clip.asset_id == evidence.asset_id and clip.start_frame <= position < clip.start_frame + clip.duration_frames
    ]
    if not occurrences:
        return None, "anchor_trimmed"
    if len(occurrences) > 1:
        return None, "anchor_ambiguous"
    # An anchored offset is a delay from the marked source frame. Absolute
    # layers, such as a film-wide music bed, keep their assembly offset.
    return occurrences[0] + layer.offset_frames, None


def project(card, assembly, checksums):
    results = []
    for index, layer in enumerate(card.sound.layers):
        expected = card.sound.source_checksums.get(layer.asset_id)
        if layer.asset_id not in checksums or (expected and checksums[layer.asset_id] != expected):
            frame, error = None, "audio_changed"
        else:
            frame, error = resolve_layer(layer, card, assembly, checksums, card.sound.anchor_sources.get(index))
        if frame is not None and frame >= assembly.duration_frames:
            frame, error = None, "outside_assembly"
        results.append({"layerIndex": index, "frame": frame, "issue": error})
    return results


def project_timeline(card, timeline, checksums):
    events = resolved_timeline_events(timeline)
    locations = []
    for index, layer in enumerate(card.sound.layers):
        expected = card.sound.source_checksums.get(layer.asset_id)
        anchor = layer.event_anchor
        frame, issue = layer.offset_frames, None
        if not checksums.get(layer.asset_id) or (expected and checksums[layer.asset_id] != expected):
            frame, issue = None, "audio_changed"
        elif anchor:
            event = events.get(anchor.marker_id)
            if event is None or event["issue"]:
                frame, issue = None, event["issue"] if event else "marker_missing"
            else:
                frame = event["frame"] + anchor.offset_frames
        elif layer.anchor:
            frame, issue = resolve_timeline_source(
                card, layer, timeline, checksums, card.sound.anchor_sources.get(index),
            )
        if frame is not None and not 0 <= frame < timeline.duration_frames:
            frame, issue = None, "outside_timeline"
        location = {"layerIndex": index, "frame": frame, "issue": issue}
        if anchor:
            location["markerId"] = anchor.marker_id
        locations.append(location)
    return locations


def resolve_timeline_source(card, layer, timeline, checksums, expected_source):
    evidence, issue = anchor_source(card, layer.anchor)
    if issue:
        return None, issue
    if (checksums.get(evidence.asset_id) != evidence.checksum or expected_source
            and (evidence.asset_id, evidence.checksum) != (expected_source.asset_id, expected_source.checksum)):
        return None, "source_changed"
    position = anchor_position(layer.anchor)
    occurrences = []
    for track, item in timeline_items(timeline).values():
        if getattr(item, "asset_id", None) != evidence.asset_id or not active_item(track, item):
            continue
        step = frame_seconds(timeline) * Fraction(str(item.playback_rate))
        local = (position - source_start(item)) / step
        if 0 <= local < item.timeline.duration_frames:
            occurrences.append(item.timeline.start_frame + min(round(local), item.timeline.duration_frames - 1))
    if not occurrences:
        return None, "anchor_trimmed"
    if len(occurrences) > 1:
        return None, "anchor_ambiguous"
    return occurrences[0] + layer.offset_frames, None


def sound_locations(card, contract, checksums):
    timeline = native_timeline(contract)
    if timeline is not None:
        return project_timeline(card, timeline, checksums)
    saved = contract.composition.narrative.get("assemblyDraft")
    return project(card, AssemblyDraft.model_validate(saved).assembly, checksums) if saved else []


def voice_take_available(contract, assets, identifier):
    asset = assets.get(identifier)
    if not asset or not (asset.media_type or "").startswith("audio/") or not asset.checksum_sha256:
        return False
    refs = {asset.id: asset.rights_status for asset in contract.assets}
    queue = [identifier]
    seen = set()
    while queue:
        asset_id = queue.pop()
        if asset_id in seen:
            continue
        seen.add(asset_id)
        source = assets.get(asset_id)
        if not source or refs.get(asset_id) == "restricted" or analysis_only(source):
            return False
        metadata = source.object_metadata or {}
        if metadata.get("rightsStatus") == "restricted":
            return False
        try:
            ensure_project_usage(contract, source)
        except ValueError:
            return False
        queue.extend(metadata.get("audioSourceIds") or [])
    return True


def voice_takes(card, contract, assets):
    comparisons = []
    for index, line in enumerate(card.sound.voice_lines):
        takes = []
        for identifier in line.take_asset_ids:
            asset = assets.get(identifier)
            if (not voice_take_available(contract, assets, identifier) or
                    card.sound.source_checksums.get(identifier) != asset.checksum_sha256):
                takes.append({"assetId": identifier, "issue": "audio_changed"})
                continue
            metrics = (asset.object_metadata or {}).get("audioInspection") or {}
            takes.append({"assetId": identifier, "selected": identifier == line.selected_take_asset_id,
                          "integratedLufs": metrics.get("integratedLufs"), "truePeakDbtp": metrics.get("truePeakDbtp"),
                          "silenceIntervals": metrics.get("silenceIntervals")})
        measured = [
            take for take in takes
            if all(isinstance(take.get(key), (int, float)) and isfinite(take[key])
                   for key in ("integratedLufs", "truePeakDbtp"))
        ]
        if len(measured) == len(takes) and measured:
            # Use one listening target without changing the sources or exceeding -1 dBTP.
            target = min(-20.0, *(take["integratedLufs"] - take["truePeakDbtp"] - 1 for take in measured))
            for take in measured:
                take["playbackGainDb"] = round(target - take["integratedLufs"], 2)
            comparisons.append({"lineIndex": index, "targetLufs": target, "takes": takes})
        elif takes:
            comparisons.append({"lineIndex": index, "targetLufs": None, "takes": takes})
    return comparisons


def sequence_audio_fingerprint(timeline, roles):
    if not roles:
        return None
    tracks = {track.id: track.model_dump(mode="json", by_alias=True) for track in timeline.tracks if track.id in roles}
    return sha256(json.dumps({"tracks": tracks, "roles": roles}, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def sequence_audio_layers(timeline, assets, roles):
    """Project selected audio tracks without attempting to remix a previous master."""
    if not roles:
        return []
    tracks = {track.id: track for track in timeline.tracks if track.kind == "audio"} if timeline else {}
    if roles.keys() - tracks.keys():
        raise ValueError("direction_sound_audio_track_missing")
    items = []
    seconds = frame_seconds(timeline)
    for track_id, role in sorted(roles.items()):
        track = tracks[track_id]
        for clip in track.clips:
            if not active_item(track, clip):
                continue
            asset = assets.get(clip.asset_id)
            if not asset:
                raise ValueError("direction_material_not_in_project")
            if (asset.object_metadata or {}).get("timelineMix"):
                raise ValueError("direction_sound_audio_track_mix_not_source")
            source_length = round(1_000_000 * seconds * clip.timeline.duration_frames
                                  * Fraction(str(clip.playback_rate)))
            if clip.source and source_length > clip.source.duration_microseconds + 1:
                raise ValueError("direction_sound_audio_track_source_too_short")
            items.append(AudioLayer(
                asset_id=clip.asset_id, role=role, offset_frames=clip.timeline.start_frame,
                gain_db=clip.gain_db, duration_frames=clip.timeline.duration_frames,
                fade_in_frames=clip.fade_in_frames, fade_out_frames=clip.fade_out_frames,
                playback_rate=clip.playback_rate, panorama=clip.pan,
                source_range={"start_microseconds": clip.source.start_microseconds if clip.source else 0,
                              "duration_microseconds": source_length},
                use_original_audio=(asset.media_type or "").startswith("video/"),
            ))
    return items


def render_request(card, contract, assets, options):
    timeline = native_timeline(contract)
    saved = contract.composition.narrative.get("assemblyDraft")
    if timeline is None and not saved:
        raise ValueError("direction_sound_assembly_required")
    checksums = {key: asset.checksum_sha256 for key, asset in assets.items()}
    draft = None
    if timeline is None:
        draft = AssemblyDraft.model_validate(saved)
        if any(checksums.get(key) != value for key, value in draft.checksums.items()):
            raise ValueError("direction_sound_assembly_changed")
    if card.sound.script_version != (card.script.version if card.script else None):
        raise ValueError("direction_sound_script_changed")
    if card.sound.evidence_checksum != (card.evidence.checksum if card.evidence else None):
        raise ValueError("direction_sound_evidence_changed")
    locations = sound_locations(card, contract, checksums)
    if any(item["issue"] for item in locations):
        raise ValueError("direction_sound_events_unresolved")
    layers = [
        AudioLayer(**layer.model_dump(exclude={"anchor", "event_anchor", "offset_frames"}), offset_frames=location["frame"])
        for layer, location in zip(card.sound.layers, locations, strict=True)
    ]
    layers.extend(sequence_audio_layers(timeline, assets, options.timeline_audio_roles))
    timeline_mix = (
        TimelineMix(duration_frames=timeline.duration_frames, timeline_fingerprint=timeline_fingerprint(timeline),
                    frame_rate=timeline.frame_rate,
                    audio_track_fingerprint=sequence_audio_fingerprint(timeline, options.timeline_audio_roles))
        if timeline is not None else None
    )
    return DirectionRequest(
        expected_revision=options.expected_revision, operation="mix", phase="sound",
        assembly=draft.assembly.model_copy(update={"audio_asset_id": None, "loudness_profile": None}) if draft else None,
        timeline_mix=timeline_mix,
        layers=layers, music_ducking=options.music_ducking, export_stems=options.export_stems,
        commercial_audio=options.commercial_audio, mix_window=options.window, direction=card.sound.intent,
    ), locations
