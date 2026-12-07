"""Resolve editorial sound marks against the current assembly."""

from ...domain.studios.scene_cards import AssemblyDraft
from ...domain.studios.video_direction import AudioLayer, DirectionRequest, FPS


def anchor_source(card, anchor):
    shot = next((item for item in card.shots if item.id == anchor.shot_id), None) if anchor.shot_id else None
    if anchor.shot_id and shot is None:
        return None, "shot_missing"
    evidence = shot.source.evidence if shot else card.evidence
    clock = shot.source.clock if shot else card.evidence_clock
    if evidence is None or clock != "source":
        return None, "source_required"
    start_ms, end_ms = (shot.start_ms, shot.end_ms) if shot else (evidence.start_ms, evidence.end_ms)
    if not start_ms * FPS <= anchor.source_frame * 1000 < end_ms * FPS:
        return None, "outside_evidence"
    return evidence, None


def resolve_layer(layer, card, assembly, checksums, expected_source):
    anchor = layer.anchor
    if anchor is None:
        return layer.offset_frames, None
    evidence, issue = anchor_source(card, anchor)
    if issue:
        return None, issue
    if (checksums.get(evidence.asset_id) != evidence.checksum or expected_source
            and (evidence.asset_id, evidence.checksum) != (expected_source.asset_id, expected_source.checksum)):
        return None, "source_changed"
    frame = anchor.source_frame
    occurrences = [
        start + frame - clip.start_frame
        for clip, (start, _) in zip(assembly.clips, assembly.clip_ranges(), strict=True)
        if clip.asset_id == evidence.asset_id and clip.start_frame <= frame < clip.start_frame + clip.duration_frames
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


def render_request(card, contract, assets, options):
    saved = contract.composition.narrative.get("assemblyDraft")
    if not saved:
        raise ValueError("direction_sound_assembly_required")
    draft = AssemblyDraft.model_validate(saved)
    checksums = {key: asset.checksum_sha256 for key, asset in assets.items()}
    if any(checksums.get(key) != value for key, value in draft.checksums.items()):
        raise ValueError("direction_sound_assembly_changed")
    if card.sound.script_version != (card.script.version if card.script else None):
        raise ValueError("direction_sound_script_changed")
    if card.sound.evidence_checksum != (card.evidence.checksum if card.evidence else None):
        raise ValueError("direction_sound_evidence_changed")
    locations = project(card, draft.assembly, checksums)
    if any(item["issue"] for item in locations):
        raise ValueError("direction_sound_events_unresolved")
    layers = [
        AudioLayer(**layer.model_dump(exclude={"anchor", "offset_frames"}), offset_frames=location["frame"])
        for layer, location in zip(card.sound.layers, locations, strict=True)
    ]
    return DirectionRequest(
        expected_revision=options.expected_revision, operation="mix", phase="sound",
        assembly=draft.assembly.model_copy(update={"audio_asset_id": None, "loudness_profile": None}),
        layers=layers, music_ducking=options.music_ducking, export_stems=options.export_stems,
        commercial_audio=options.commercial_audio, mix_window=options.window, direction=card.sound.intent,
    ), locations
