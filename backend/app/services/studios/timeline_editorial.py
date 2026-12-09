"""Editorial evidence and timing on the current cut or an immutable preview."""

from ...domain.studios.scene_cards import SceneCards, SceneScript
from . import scene_sound
from .scene_materials import action_fit, restricted_asset_ids, video_access
from .scene_positions import timeline_interval
from .timeline_markers import align_items
from .video_repertoire import SOL_EDITORIAL_CARDS
from .motion_guidance import INDEX as MOTION_GUIDANCE


def proof_windows(card, timeline, items):
    evidence = card.evidence
    windows = []
    for identifier in card.timeline_item_ids:
        linked = items.get(identifier)
        if not linked:
            continue
        interval = timeline_interval(evidence, timeline, *linked)
        if interval is not None:
            windows.append(interval)
    return windows


def marker_frame(events, identifier, issues, code):
    if identifier is None or identifier not in events or events[identifier]["issue"]:
        issues.append(code)
        return None
    return events[identifier]["frame"]


def evidence_gaps(windows, start, end):
    gaps = []
    cursor = start
    for window in sorted(windows, key=lambda item: item["startFrame"]):
        first = max(start, window["startFrame"])
        last = min(end, window["endFrame"])
        if first >= last:
            continue
        if first > cursor:
            gaps.append({"startFrame": cursor, "endFrame": first})
        cursor = max(cursor, last)
    if cursor < end:
        gaps.append({"startFrame": cursor, "endFrame": end})
    return gaps


def review_pause(pause, events, windows, proof, answer, hold):
    issues = []
    start = marker_frame(events, pause.question_marker_id, issues, "pause_question_unresolved")
    end = marker_frame(events, pause.resume_marker_id, issues, "pause_resume_unresolved")
    result = {"mode": pause.mode, "questionFrame": start, "resumeFrame": end, "answerFrame": answer,
              "status": "unresolved", "issues": issues}
    if start is None or end is None:
        return result
    if end <= start:
        issues.append("pause_invalid_order")
        return result
    result["durationFrames"] = end - start
    if answer is not None and answer < end:
        issues.append("pause_answer_before_resume")
    if not windows:
        issues.append("pause_evidence_unmapped")
        return result

    if pause.mode == "comparison":
        gaps = evidence_gaps(windows, start, end)
        result["mappedEvidenceFrames"] = end - start - sum(gap["endFrame"] - gap["startFrame"] for gap in gaps)
        result["gaps"] = gaps
        if gaps:
            issues.append("pause_comparison_evidence_gap")
    elif proof is None or proof >= start:
        issues.append("pause_preparation_not_before_question")
    else:
        gaps = evidence_gaps(windows, proof, start)
        preparation_end = gaps[0]["startFrame"] if gaps else start
        result["mappedPreparationFrames"] = preparation_end - proof
        if preparation_end == proof:
            issues.append("pause_preparation_evidence_missing")
        elif hold is not None and preparation_end - proof < hold:
            issues.append("pause_preparation_too_short")
    result["status"] = "needs_review" if issues else "mapped"
    return result


def scene_view(card, contract, timeline, items, events, assets, restricted, script_versions):
    decision = card.editorial_decision
    issues = []
    proof = answer = title = None
    windows = []
    source_usable = False
    if not card.visual_proof.strip():
        issues.append("proof_description_missing")
    if card.evidence:
        source = assets.get(card.evidence.asset_id)
        if (not source or source.checksum_sha256 != card.evidence.checksum
                or video_access(source, assets, restricted) != "linked"):
            issues.append("proof_source_unavailable_or_changed")
        else:
            source_usable = True
            if timeline:
                windows = proof_windows(card, timeline, items)
                if not windows:
                    issues.append("proof_source_outside_linked_items")
    elif not card.visual_proof or card.material_gap:
        issues.append("proof_material_missing")
    else:
        issues.append("proof_source_unbound")
    if card.script and script_versions.get(card.script.id) != card.script.version:
        issues.append("script_excerpt_changed")

    if decision and timeline:
        proof = marker_frame(events, decision.proof_marker_id, issues, "proof_marker_unresolved")
        if decision.answer_marker_id:
            answer = marker_frame(events, decision.answer_marker_id, issues, "answer_marker_unresolved")
        if decision.text_item_id:
            target = items.get(decision.text_item_id)
            if target and target[0].kind == "caption" and scene_sound.active_item(*target):
                title = target[1].timeline.start_frame
            else:
                issues.append("text_item_unresolved")
    elif decision is None:
        issues.append("editorial_decision_missing")
    else:
        issues.append("timeline_missing")

    if proof is not None:
        active = [window for window in windows if window["startFrame"] <= proof < window["endFrame"]]
        if not active:
            issues.append("proof_marker_outside_evidence")
        elif card.proof_hold_frames and max(window["endFrame"] for window in active) - proof < card.proof_hold_frames:
            issues.append("proof_reading_time_short")
        if answer is not None:
            if answer < proof:
                issues.append("answer_precedes_proof")
            elif card.proof_hold_frames and answer - proof < card.proof_hold_frames:
                issues.append("answer_before_planned_reading")

    sound = card.sound
    stale_sound = sound and (
        sound.script_version != (card.script.version if card.script else None)
        or sound.evidence_checksum != (card.evidence.checksum if card.evidence else None)
        or "script_excerpt_changed" in issues
    )
    configured = [line.model_dump(mode="json", by_alias=True) for line in sound.voice_lines] if sound else []
    locations = scene_sound.project_timeline(
        card, timeline, {key: asset.checksum_sha256 for key, asset in assets.items()},
    ) if sound and timeline else []
    sound_entries = []
    for entry in locations:
        layer = sound.layers[entry["layerIndex"]]
        sound_entries.append({
            **entry, "role": layer.role, "purpose": layer.purpose, "durationFrames": layer.duration_frames,
            "gainDb": layer.gain_db, "gainPoints": [point.model_dump(by_alias=True) for point in layer.gain_points],
        })
    action = {}
    needs_material = not windows
    if card.action_requirement is not None:
        fit = action_fit(card.action_requirement, card.observed_action if source_usable else None)
        action = {"actionRequirement": card.action_requirement.model_dump(by_alias=True), "actionFit": fit}
        if fit["status"] != "annotation_match":
            issues.append("proof_action_incomplete" if fit["observation"] else "proof_action_unverified")
            needs_material = True
    material_search = None
    directed_gap = card.direction_intent.material_to_find if card.direction_intent else ""
    if needs_material or directed_gap:
        material_search = {"query": directed_gap or card.material_gap or card.visual_proof or card.discovery,
                           "role": card.editorial_role}
        if card.action_requirement is not None:
            material_search["sceneId"] = str(card.id)
    motion = {}
    if card.motion_layer_id:
        linked = []
        for identifier in card.timeline_item_ids:
            target = items.get(identifier)
            if not target or not getattr(target[1], "composition_revision_id", None):
                continue
            item = target[1]
            linked.append({
                "itemId": identifier, "compositionRevisionId": str(item.composition_revision_id),
                "startFrame": item.timeline.start_frame,
                "endFrame": item.timeline.start_frame + item.timeline.duration_frames,
            })
        motion = {"motionAnchor": {"layerId": card.motion_layer_id, "compositions": linked}}
        if not linked:
            issues.append("motion_anchor_composition_unlinked")
    pause_review = {}
    if decision and decision.pause:
        pause_review["pauseReview"] = review_pause(decision.pause, events, windows, proof, answer, card.proof_hold_frames)
    return {
        "cardId": str(card.id), "title": card.title, "role": card.editorial_role, "discovery": card.discovery,
        **({"directionIntent": card.direction_intent.model_dump(mode="json", by_alias=True)}
           if card.direction_intent else {}),
        "visualProof": card.visual_proof, "materialGap": card.material_gap, "visualAnchor": card.visual_anchor,
        "script": card.script.model_dump(mode="json", by_alias=True) if card.script else None,
        "decision": decision.model_dump(mode="json", by_alias=True) if decision else None,
        "proofWindows": windows, "proofFrame": proof, "answerFrame": answer, "textFrame": title,
        "plannedReadingFrames": card.proof_hold_frames, "issues": issues,
        "materialSearch": material_search, **action, **pause_review, **motion,
        "sound": {
            "status": "stale" if stale_sound else "planned" if sound else "unplanned",
            "intention": sound.intent if sound else None,
            "continuity": sound.continuity if sound else None,
            "voiceDirection": sound.voice_direction if sound else None, "voiceLines": configured,
            "voiceTakes": scene_sound.voice_takes(card, contract, assets) if sound else [],
            "silence": [entry.model_dump(mode="json", by_alias=True) for entry in sound.silence] if sound else [],
            "entries": sound_entries,
        },
    }


def motif_view(scenes):
    motifs = {}
    for scene in scenes:
        motif = (scene["decision"] or {}).get("motif")
        if motif:
            motifs.setdefault(motif["key"], []).append({
                "cardId": scene["cardId"], "frame": scene["proofFrame"],
                "phase": motif["phase"], "meaning": motif["meaning"],
            })
    result = []
    for key, beats in motifs.items():
        setups = [beat for beat in beats if beat["phase"] == "setup"]
        returns = [beat for beat in beats if beat["phase"] == "return"]
        issues = []
        if not setups or not returns:
            issues.append("motif_pair_missing")
        for beat in returns:
            earlier = [setup for setup in setups if setup["frame"] is not None and beat["frame"] is not None
                       and setup["frame"] < beat["frame"]]
            if setups and not earlier:
                issues.append("motif_order_unproven")
            if earlier and all(beat["meaning"].casefold() == setup["meaning"].casefold() for setup in earlier):
                issues.append("motif_meaning_repeated")
        result.append({"key": key, "beats": beats, "issues": sorted(set(issues))})
    return result


def continuity_view(timeline, items, cards, scenes):
    """Expose actual neighboring video items and the editorial claims behind them."""
    by_item = {}
    for card, scene in zip(cards, scenes):
        progression = (scene.get("directionIntent") or {}).get("motionProgression")
        for identifier in card.timeline_item_ids:
            by_item.setdefault(identifier, []).append({
                "cardId": scene["cardId"], "title": scene["title"], "script": scene["script"],
                "discovery": scene["discovery"], "visualProof": scene["visualProof"],
                "visualAnchor": scene["visualAnchor"], "proofFrame": scene["proofFrame"],
                "soundContinuity": scene["sound"]["continuity"],
                "scriptChanged": "script_excerpt_changed" in scene["issues"],
                "motionProgression": progression,
                "proofWindows": scene.get("proofWindows", []),
                "actionFit": (scene.get("actionFit") or {}).get("status"),
            })
    joins = []
    if timeline:
        transitions = {(entry.track_id, entry.left_item_id, entry.right_item_id): entry.kind
                       for entry in timeline.transitions}
        for track in timeline.tracks:
            if track.kind != "video":
                continue
            clips = sorted((clip for clip in track.clips if clip.id in items and scene_sound.active_item(track, clip)),
                           key=lambda clip: clip.timeline.start_frame)
            for left, right in zip(clips, clips[1:]):
                outgoing = left.timeline.start_frame + left.timeline.duration_frames
                incoming = right.timeline.start_frame
                if outgoing != incoming:
                    continue
                source, target = by_item.get(left.id, []), by_item.get(right.id, [])
                issues = []
                if not source or not target:
                    issues.append("join_scene_context_missing")
                if source and target and (not any(scene["motionProgression"] for scene in source)
                                          or not any(scene["motionProgression"] for scene in target)):
                    issues.append("join_motion_progression_unrecorded")
                joins.append({
                    "trackId": track.id, "frame": incoming, "leftItemId": left.id, "rightItemId": right.id,
                    "transition": transitions.get((track.id, left.id, right.id)),
                    "sharesScene": bool({scene["cardId"] for scene in source} & {scene["cardId"] for scene in target}),
                    "outgoingScenes": source, "incomingScenes": target,
                    "issues": issues,
                })
    return {
        "status": "available" if joins else "no_adjacent_picture_items",
        "joins": sorted(joins, key=lambda join: join["frame"]),
        "questions": [
            "Qual consequência do plano anterior prepara a primeira imagem que importa no plano seguinte?",
            "O que conduz o olhar ou o ouvido pela emenda e em qual quadro o destino fica legível?",
            "Se tirar o efeito, o corte seco preserva a relação? A diferença merece o tempo de tela que ocupa?",
        ],
        "guidance": MOTION_GUIDANCE,
    }


def editorial_view(contract, assets, card_id=None):
    raw = contract.composition.narrative
    cards = SceneCards.model_validate(raw.get("sceneCards", {})).items
    script_versions = {excerpt.id: excerpt.version for excerpt in SceneScript.model_validate(raw.get("sceneScript", {})).items}
    restricted = restricted_asset_ids(contract)
    timeline = contract.composition.media_timeline
    aligned, warnings = align_items(timeline) if timeline else (None, [])
    items = scene_sound.timeline_items(aligned)
    # Unresolved timeline items retain their old position for display. Do not
    # present that position as evidence that a cue still lines up.
    for warning in warnings:
        items.pop(warning["itemId"], None)
    events = scene_sound.resolved_timeline_events(timeline)
    scenes = [scene_view(card, contract, aligned, items, events, assets, restricted, script_versions) for card in cards]
    continuity = continuity_view(aligned, items, cards, scenes)
    if card_id is not None:
        continuity["joins"] = [join for join in continuity["joins"] if any(
            scene["cardId"] == str(card_id) for side in ("incomingScenes", "outgoingScenes") for scene in join[side]
        )]
        if not continuity["joins"]:
            continuity["status"] = "no_adjacent_picture_items"
    scenes.sort(key=lambda entry: entry["proofFrame"] if entry["proofFrame"] is not None else float("inf"))
    selected = [scene for scene in scenes if card_id is None or scene["cardId"] == str(card_id)]
    if card_id is not None and not selected:
        raise ValueError("editorial_scene_not_found")
    return {
        "revision": contract.revision, "scenes": selected, "motifs": motif_view(scenes), "continuity": continuity,
        "referenceGuides": [
            {"id": f"sol/{key}", "title": card["title"], "purpose": card["purpose"]}
            for key, card in SOL_EDITORIAL_CARDS.items()
        ],
    }
