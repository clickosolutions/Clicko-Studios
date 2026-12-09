from copy import deepcopy

import pytest

from app.domain.studios.contracts import MediaTimelineV1
from app.domain.studios.professional_editing import ProfessionalSequences
from app.services.studios.professional_edits import (
    apply_operations,
    expand_sequences,
    sequence_asset_ids,
    snapshot,
    validate_render_complexity,
    validate_sequence_update,
)
from app.services.studios.scene_sound import resolved_timeline_events


def clip(id, start, length, *, asset="movie", source=None, locked=False):
    return {
        "id": id, "assetId": asset, "locked": locked,
        "timeline": {"startFrame": start, "durationFrames": length},
        **({"source": {"startMicroseconds": source, "durationMicroseconds": 8_000_000}} if source else {}),
    }


def timeline(*tracks, duration=120, fps=(30, 1)):
    return MediaTimelineV1.model_validate({
        "durationFrames": duration,
        "frameRate": {"numerator": fps[0], "denominator": fps[1]},
        "tracks": tracks,
    })


def edit_case():
    return timeline(
        {"id": "picture", "kind": "video", "clips": [clip("left", 0, 60), clip("right", 60, 60, source=1_000_000)]},
        {"id": "sound", "kind": "audio", "clips": [clip("voice", 35, 40, asset="voice")]},
        {"id": "effects", "kind": "audio", "clips": [clip("tone", 68, 4, asset="tone")]},
        {"id": "text", "kind": "caption", "cues": [{
            "id": "proof", "text": "Comprovado", "timeline": {
                "startFrame": 66, "durationFrames": 4, "eventId": "gesture", "eventOffsetFrames": 1,
            },
        }]},
        {"id": "events", "kind": "marker", "markers": [
            {"id": "gesture", "frame": 65, "label": "Reação", "itemId": "right", "itemFrame": 5},
            {"id": "fixed", "frame": 45, "label": "Fala"},
        ]},
    )


def test_ripple_and_roll_have_different_effects_on_source_and_sound():
    original = edit_case()
    ripple, receipt = apply_operations(original, [{
        "kind": "ripple", "trackId": "picture", "itemId": "left",
        "edge": "out", "deltaFrames": -4, "companionTracks": ["effects"],
    }], {"movie": 9_000_000})
    assert ripple.duration_frames == 116
    changed = snapshot(ripple)
    assert changed["right"]["startFrame"] == 56
    assert changed["right"]["sourceStartMicroseconds"] == 1_000_000
    assert changed["proof"]["startFrame"] == 62
    assert changed["tone"]["startFrame"] == 64
    assert changed["voice"] == snapshot(original)["voice"]
    assert receipt["events"] == [
        {"markerId": "gesture", "before": {"frame": 65, "issue": None}, "after": {"frame": 61, "issue": None}}
    ]
    rolled, receipt = apply_operations(original, [{
        "kind": "roll", "trackId": "picture", "leftItemId": "left", "rightItemId": "right", "deltaFrames": -4,
    }], {"movie": 9_000_000})
    assert rolled.duration_frames == 120
    changed = snapshot(rolled)
    assert changed["right"]["startFrame"] == 56
    assert changed["right"]["sourceStartMicroseconds"] == 866_667
    assert changed["proof"]["startFrame"] == 66
    assert resolved_timeline_events(rolled)["gesture"]["frame"] == 65
    assert not receipt["events"]


def test_split_rebinds_marker_to_right_fragment_and_preserves_clock():
    original = edit_case()
    changed, receipt = apply_operations(original, [
        {"kind": "split", "trackId": "picture", "itemId": "right", "atFrame": 63, "newItemId": "reaction"},
    ], {"movie": 9_000_000})
    event = changed.tracks[-1].markers[0]
    assert (event.item_id, event.item_frame) == ("reaction", 2)
    assert resolved_timeline_events(changed)["gesture"]["frame"] == 65
    assert not receipt["events"]
    with pytest.raises(ValueError, match="timeline_edit_overlap"):
        apply_operations(changed, [
            {"kind": "split_audio", "trackId": "picture", "itemId": "reaction", "audioTrackId": "effects",
             "newItemId": "dialogue", "inDeltaFrames": -2},
        ], {"movie": 9_000_000})


def test_split_audio_extends_separate_sound_without_duplicate_embedded_track():
    original = edit_case()
    base = original.model_dump(by_alias=True)
    base["tracks"].append({"id": "dialogue", "kind": "audio", "clips": []})
    trial = MediaTimelineV1.model_validate(base)
    changed, _ = apply_operations(trial, [
        {"kind": "split_audio", "trackId": "picture", "itemId": "right", "audioTrackId": "dialogue",
         "newItemId": "split-voice", "inDeltaFrames": -4},
    ], {"movie": 9_000_000})
    view = snapshot(changed)
    assert view["right"]["startFrame"] == 60 and not view["right"]["embeddedAudio"]
    assert view["split-voice"]["startFrame"] == 56 and view["split-voice"]["endFrame"] == 120
    assert view["split-voice"]["sourceStartMicroseconds"] == 866_667
    with pytest.raises(ValueError, match="timeline_edit_audio_already_detached"):
        apply_operations(changed, [
            {"kind": "split_audio", "trackId": "picture", "itemId": "right", "audioTrackId": "dialogue",
             "newItemId": "second-split"},
        ])


def test_edit_failures_keep_the_original_revision_unchanged():
    original = edit_case()
    baseline = original.model_dump()
    with pytest.raises(ValueError, match="timeline_edit_ripple_crosses_item"):
        apply_operations(original, [{
            "kind": "ripple", "trackId": "picture", "itemId": "left",
            "edge": "out", "deltaFrames": -4, "companionTracks": ["sound"],
        }])
    with pytest.raises(ValueError, match="timeline_edit_source_handle_after_end"):
        apply_operations(original, [{
            "kind": "roll", "trackId": "picture", "leftItemId": "left", "rightItemId": "right", "deltaFrames": 4,
        }], {"movie": 2_000_000})
    with pytest.raises(ValueError, match="timeline_edit_overlap"):
        apply_operations(original, [{
            "kind": "insert", "trackId": "picture", "clip": clip("other", 59, 4),
        }])
    locked = original.model_dump(by_alias=True)
    locked["tracks"][2]["locked"] = True
    with pytest.raises(ValueError, match="timeline_edit_track_locked"):
        apply_operations(MediaTimelineV1.model_validate(locked), [{
            "kind": "ripple", "trackId": "picture", "itemId": "left", "edge": "out", "deltaFrames": -4,
            "companionTracks": ["effects"],
        }])
    assert original.model_dump() == baseline


def test_insert_delete_slip_slide_and_replace_at_rational_rate():
    original = timeline(
        {"id": "picture", "kind": "video", "clips": [
            clip("a", 0, 30), clip("b", 30, 30, source=1_000_000), clip("c", 60, 30, source=2_000_000),
        ]},
        {"id": "events", "kind": "marker", "markers": [
            {"id": "gesture", "frame": 35, "label": "Gesto", "itemId": "b", "itemFrame": 5},
        ]},
        fps=(24000, 1001), duration=90,
    )
    changed, _ = apply_operations(original, [
        {"kind": "slip", "trackId": "picture", "itemId": "b", "deltaFrames": 2},
        {"kind": "slide", "trackId": "picture", "leftItemId": "a", "itemId": "b", "rightItemId": "c",
         "deltaFrames": 3},
    ], {"movie": 9_000_000})
    view = snapshot(changed)
    assert view["b"]["startFrame"] == 33
    assert view["b"]["sourceStartMicroseconds"] == 1_083_417
    assert view["c"]["sourceStartMicroseconds"] == 2_125_125
    assert resolved_timeline_events(changed)["gesture"]["frame"] == 36
    replaced, _ = apply_operations(changed, [
        {"kind": "replace", "trackId": "picture", "itemId": "b", "assetId": "second"},
        {"kind": "delete", "trackId": "picture", "itemId": "a", "ripple": True},
        {"kind": "insert", "trackId": "picture", "clip": clip("replacement", 0, 10), "ripple": True},
    ])
    assert snapshot(replaced)["b"]["startFrame"] == 10
    assert resolved_timeline_events(replaced)["gesture"]["issue"] == "anchor_source_changed"
    assert replaced.duration_frames == 67


def test_editable_scenes_expand_sixty_serial_shots_and_keep_revision_and_takes():
    child = timeline(
        {"id": "picture", "kind": "video", "clips": [clip(f"clip-{x}", x * 45, 45) for x in range(20)]},
        {"id": "markers", "kind": "marker",
         "markers": [{"id": "proof", "frame": 48, "label": "Prova", "itemId": "clip-1", "itemFrame": 3}]},
        duration=900,
    )
    manifest = ProfessionalSequences.model_validate({
        "sequences": [
            {"id": f"scene-{x}", "revision": 1, "label": f"Cena {x}", "timeline": child,
             "sceneCardId": f"ficha-{x}", "takes": [
                 {"id": "alt", "assetId": "alternative", "itemId": "clip-0", "purpose": "reaction",
                  "sourceDurationMicroseconds": 500_000},
             ]}
            for x in range(3)
        ],
        "instances": [
            {"id": f"s{x}", "sequenceId": f"scene-{x}", "revision": 1, "startFrame": x * 900, "durationFrames": 900}
            for x in range(3)
        ],
    })
    parent = timeline(duration=2700)
    flat = expand_sequences(parent, manifest)
    assert parent.tracks == []
    assert validate_render_complexity(flat) == 60
    assert snapshot(flat)["s2/clip-19"]["endFrame"] == 2700
    assert resolved_timeline_events(flat)["s1/proof"]["frame"] == 948
    assert sequence_asset_ids(manifest) == {"movie", "alternative"}

    edited = deepcopy(manifest.model_dump(by_alias=True))
    edited["sequences"][2]["label"] = "Corte alternativo"
    with pytest.raises(ValueError, match="timeline_sequence_revision_immutable"):
        validate_sequence_update(manifest, ProfessionalSequences.model_validate(edited))
    edited["sequences"][2]["revision"] = 2
    with pytest.raises(ValueError, match="timeline_sequence_revision_missing"):
        ProfessionalSequences.model_validate(edited)
    edited["instances"][2]["revision"] = 2
    newer = ProfessionalSequences.model_validate(edited)
    validate_sequence_update(manifest, newer)
    assert snapshot(expand_sequences(parent, newer)) == snapshot(flat)


def test_sequence_source_can_be_trimmed_without_leaking_offscreen_layers():
    child = edit_case()
    manifest = ProfessionalSequences.model_validate({
        "sequences": [{"id": "scene", "revision": 1, "label": "Demonstração", "timeline": child}],
        "instances": [{"id": "opening", "sequenceId": "scene", "revision": 1,
                       "startFrame": 25, "sourceStartFrame": 62, "durationFrames": 16}],
    })
    flat = expand_sequences(timeline(duration=60), manifest)
    view = snapshot(flat)
    assert "opening/left" not in view
    assert view["opening/right"]["startFrame"] == 25
    assert view["opening/right"]["endFrame"] == 41
    assert resolved_timeline_events(flat)["opening/gesture"]["frame"] == 28
    assert view["opening/proof"]["startFrame"] == 29
    assert "opening/fixed" not in resolved_timeline_events(flat)


def test_unrelated_sequence_revision_keeps_compiled_preview_signature():
    from app.domain.studios.timeline_editor import TimelinePreview
    from app.providers.studios.timeline_ffmpeg import preview_signature

    child = timeline({"id": "picture", "kind": "video", "clips": [clip("shot", 0, 60)]}, duration=60)
    parent = timeline(duration=180)
    manifest = {
        "sequences": [
            {"id": name, "revision": 1, "label": name, "timeline": child}
            for name in ("opening", "closing")
        ],
        "instances": [
            {"id": "a", "sequenceId": "opening", "revision": 1, "startFrame": 0, "durationFrames": 60},
            {"id": "b", "sequenceId": "closing", "revision": 1, "startFrame": 120, "durationFrames": 60},
        ],
    }
    initial = expand_sequences(parent, ProfessionalSequences.model_validate(manifest))
    revised = deepcopy(manifest)
    revised["sequences"][1]["revision"] = revised["instances"][1]["revision"] = 2
    revised["sequences"][1]["timeline"] = apply_operations(child, [
        {"kind": "replace", "trackId": "picture", "itemId": "shot", "assetId": "second"},
    ])[0]
    updated = expand_sequences(parent, ProfessionalSequences.model_validate(revised))
    first_window = TimelinePreview(start_frame=0, end_frame=30)
    last_window = TimelinePreview(start_frame=120, end_frame=150)
    assert preview_signature(initial, first_window, {"movie"}) == preview_signature(updated, first_window, {"movie"})
    assert preview_signature(initial, last_window, {"movie"}) != preview_signature(updated, last_window, {"second"})
