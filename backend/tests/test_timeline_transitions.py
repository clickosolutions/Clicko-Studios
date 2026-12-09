import subprocess
from types import SimpleNamespace

import opentimelineio as otio
import pytest

from app.domain.studios.timeline_editor import TimelinePreview
from app.domain.studios.timeline_transitions import check_coverage, coverage, join, video_duration
from app.providers.studios import timeline_ffmpeg
from app.providers.studios.timeline_ffmpeg import preview_references, preview_signature
from app.services.studios.professional_edits import apply_operations
from app.services.studios.scene_sound import timeline_fingerprint
from app.services.studios.timeline_interchange import build_timeline
from test_professional_edits import clip, edit_case, timeline


def operation(kind="dissolve", before=4, after=7, **changes):
    return {"kind": "set_transition", "transition": {
        "id": "turn", "trackId": "picture", "leftItemId": "left", "rightItemId": "right",
        "kind": kind, "beforeFrames": before, "afterFrames": after, **changes,
    }}


def reveal(direction="left_to_right", feather=0, **options):
    return operation("reveal", mask={"direction":direction, "edgeAtCut":0.65, "feather":feather}, **options)


def test_reveal_requires_explicit_direction_and_adequate_window():
    original = edit_case()
    for candidate, code in [
        (operation("reveal"), "timeline_reveal_requires_mask"),
        (reveal(before=0), "timeline_reveal_requires_frames_around_cut"),
        (reveal(feather=.21), "less than or equal to 0.2"),
        (reveal(direction="diagonal"), "Input should be"),
        (operation(mask={"direction":"left_to_right"}), "timeline_transition_mask_requires_reveal"),
    ]:
        with pytest.raises(ValueError, match=code):
            apply_operations(original, [candidate])
    edited, _ = apply_operations(original, [reveal(before=31)])
    assert edited.tracks == original.tracks and edited.duration_frames == original.duration_frames
    pair = join(edited, "picture", "left", "right")
    with pytest.raises(ValueError, match="insufficient_handles"):
        check_coverage(edited, pair, edited.transitions[0], {"movie": 3_000_000})


def test_edit_keeps_sources_markers_and_clock_while_reporting_the_changed_range():
    original = edit_case()
    applied, receipt = apply_operations(original, [operation()])
    assert applied.tracks == original.tracks
    assert applied.duration_frames == original.duration_frames
    assert timeline_fingerprint(applied) == timeline_fingerprint(original)
    assert receipt["items"] == receipt["events"] == []
    changed = receipt["transitions"][0]["after"]
    assert (changed["startFrame"], changed["cutFrame"], changed["endFrame"]) == (56, 60, 67)
    assert changed["affectedChannels"] == ["image"]
    removed, _ = apply_operations(applied, [{"kind": "remove_transition", "transitionId": "turn"}])
    assert removed == original
    assert "transitions" not in original.model_dump(by_alias=True)


def test_transition_coverage_respects_playback_rate_and_zero_handles():
    left = clip("left", 0, 60, asset="a")
    right = clip("right", 60, 60, asset="b", source=400_000)
    right["playbackRate"] = 2
    initial = timeline({"id": "picture", "kind": "video", "clips": [left, right]})
    pair = join(initial, "picture", "left", "right")
    report = coverage(initial, pair, {"a": 2_300_000, "b": 4_400_000})
    assert (report["leftTailFrames"], report["rightHeadFrames"]) == (9, 6)
    dissolve = apply_operations(initial, [operation()])[0].transitions[0]
    check_coverage(initial, pair, dissolve, {"a": 2_300_000, "b": 4_400_000})
    with pytest.raises(ValueError, match="insufficient_handles"):
        check_coverage(initial, pair, dissolve, {"a": 2_000_000, "b": 4_400_000})
    dip = apply_operations(initial, [operation("dip_to_black")])[0].transitions[0]
    check_coverage(initial, pair, dip, {"a": 2_000_000, "b": 4_400_000})


def test_extra_audio_duration_cannot_be_reported_as_video_handle():
    streams = [{"codec_type": "video", "duration_ts": 900, "time_base": "1/300"}, {"codec_type": "audio"}]
    assert video_duration({"streams": streams, "format": {"duration": "10"}}) == 3_000_000
    streams[0].pop("duration_ts")
    with pytest.raises(ValueError, match="source_duration_unavailable"):
        video_duration({"streams": streams, "format": {"duration": "10"}})


def test_overlapping_joins_and_trim_that_breaks_adjacency_are_rejected():
    base = timeline({"id": "picture", "kind": "video", "clips": [
        clip("left", 0, 55), clip("right", 55, 10), clip("third", 65, 55),
    ]})
    first, _ = apply_operations(base, [operation()])
    with pytest.raises(ValueError, match="transition_overlap"):
        apply_operations(first, [operation(id="next", leftItemId="right", rightItemId="third")])
    with pytest.raises(ValueError, match="transition_items_must_be_adjacent"):
        apply_operations(first, [{"kind": "delete", "trackId": "picture", "itemId": "right"}])
    before, _ = apply_operations(base, [operation(before=4, after=0)])
    with pytest.raises(ValueError, match="transition_pair_conflict"):
        apply_operations(before, [operation(id="second", before=0, after=4)])


def test_preview_pulls_both_sources_and_changes_only_cache_windows_it_touches():
    base = timeline({"id": "picture", "kind": "video", "clips": [
        clip("left", 0, 60, asset="a"),
        clip("right", 60, 60, asset="b", source=500_000),
    ]})
    changed, _ = apply_operations(base, [operation()])
    early = TimelinePreview(start_frame=12, end_frame=40)
    edge = TimelinePreview(start_frame=56, end_frame=59)
    contract = SimpleNamespace(composition=SimpleNamespace(
        media_timeline=changed, pages=[SimpleNamespace(layers=[])],
    ))
    assert preview_references(contract, edge) == {"a", "b"}
    assert preview_signature(base, early, {"a"}) == preview_signature(changed, early, {"a"})
    assert preview_signature(base, edge, {"a"}) != preview_signature(changed, edge, {"a", "b"})
    one, _ = apply_operations(base, [reveal()])
    two, _ = apply_operations(base, [reveal(direction="bottom_to_top", feather=.015)])
    assert preview_signature(one, early, {"a"}) == preview_signature(two, early, {"a"})
    assert preview_signature(one, edge, {"a", "b"}) != preview_signature(two, edge, {"a", "b"})


def test_interchange_keeps_duration_and_bakes_only_unsupported_transition():
    initial = timeline({"id": "picture", "kind": "video", "name": "Imagem", "clips": [
        clip("left", 0, 60), clip("right", 60, 60, source=1_000_000),
    ]})
    media = {"movie": {"path": "movie.mp4", "title": "Plano", "checksum": "sha256"}}

    def build(op):
        edited, _ = apply_operations(initial, [op])
        contract = SimpleNamespace(title="Teste", revision=2, composition=SimpleNamespace(
            media_timeline=edited, pages=[SimpleNamespace(width=1080, height=1920, layers=[])],
        ))
        return build_timeline(contract, media, "reference.mp4")

    editable, _, baked, _ = build(operation())
    transition = editable.tracks[0][1]
    assert isinstance(transition, otio.schema.Transition)
    assert (transition.in_offset.value, transition.out_offset.value) == (4, 7)
    assert editable.duration().value == 120 and not baked
    finished, _, baked, _ = build(operation("dip_to_black"))
    assert finished.duration().value == 120 and baked
    finished, _, baked, _ = build(reveal())
    assert finished.duration().value == 120 and baked == [[52, 71]]


def test_ffmpeg_continues_a_transition_when_a_preview_starts_midway(tmp_path):
    runtime = timeline_ffmpeg.capability()
    if not runtime["available"]:
        pytest.skip("FFmpeg timeline renderer unavailable")
    ffmpeg = timeline_ffmpeg.tool("ffmpeg")
    paths = {}
    for asset, color in [("a", "0x333333"), ("b", "0xdddddd")]:
        path = tmp_path / f"{asset}.mp4"
        subprocess.run([
            ffmpeg, "-v", "error", "-y", "-f", "lavfi", "-i", f"color={color}:s=320x320:r=30:d=2",
            "-c:v", runtime["encoder"], "-pix_fmt", "yuv420p", str(path),
        ], check=True, capture_output=True, timeout=30)
        paths[asset] = path
    media = {asset: timeline_ffmpeg.probe(path) for asset, path in paths.items()}
    base = timeline({"id": "picture", "kind": "video", "clips": [
        clip("left", 0, 30, asset="a"),
        clip("right", 30, 30, asset="b", source=500_000),
    ]}, duration=60)

    def render(edited, name, preview=None, samples="1:1"):
        work = tmp_path / name
        work.mkdir()
        contract = SimpleNamespace(composition=SimpleNamespace(
            media_timeline=edited, pages=[SimpleNamespace(width=320, height=320, layers=[], background="#000000")],
            narrative={"editingMode": "motion"},
        ))
        args, output = timeline_ffmpeg.compile_plan(contract, paths, work, media, preview=preview)
        subprocess.run([ffmpeg, *args], check=True, capture_output=True, timeout=60)
        return subprocess.run([
            ffmpeg, "-v", "error", "-i", str(output), "-an", "-vf", f"scale={samples}:flags=neighbor", "-pix_fmt", "gray",
            "-f", "rawvideo", "-",
        ], check=True, capture_output=True, timeout=30).stdout

    with_dissolve, _ = apply_operations(base, [operation(before=5, after=5)])
    full = render(with_dissolve, "dissolve")
    mid = render(with_dissolve, "crossing", TimelinePreview(start_frame=28, end_frame=33))
    assert len(full) == 60 and len(mid) == 5
    assert 80 < full[28] < full[30] < full[32] < 210
    assert max(abs(a-b) for a, b in zip(mid, full[28:33], strict=True)) <= 3

    with_dip, _ = apply_operations(base, [operation("dip_to_black", before=5, after=5)])
    dip = render(with_dip, "dip")
    assert len(dip) == len(full) and min(dip[25:35]) < 5
    assert abs(dip[24] - full[24]) <= 3 and abs(dip[35] - full[35]) <= 3

    # Five sample columns straddle the pinned edge at x=.65 on frame 30.
    with_reveal, _ = apply_operations(base, [reveal(before=5, after=7, easing="ease-in-out")])
    masked = render(with_reveal, "reveal", samples="5:1")
    crossing = render(with_reveal, "reveal-crossing", TimelinePreview(start_frame=28, end_frame=34), samples="5:1")
    assert len(masked) == 300 and len(crossing) == 30
    assert all(value > 205 for value in masked[150:153])
    assert all(value < 65 for value in masked[153:155])
    assert max(abs(a-b) for a,b in zip(crossing, masked[140:170], strict=True)) <= 3
    assert max(masked[125:130]) < 65 and min(masked[180:185]) > 205

    circular = operation("reveal", before=5, after=7,
                         mask={"direction": "radial", "center": [.5, .5], "edgeAtCut": .3})
    rounded, _ = apply_operations(base, [circular])
    radial = render(rounded, "radial", samples="5:1")
    radial_mid = render(rounded, "radial-crossing", TimelinePreview(start_frame=28, end_frame=34), samples="5:1")
    assert len(radial) == 300 and len(radial_mid) == 30
    assert radial[152] > 205 and radial[150] < 65 and radial[154] < 65
    assert max(abs(a-b) for a,b in zip(radial_mid, radial[140:170], strict=True)) <= 3

    vertical, _ = apply_operations(base, [reveal(direction="bottom_to_top", feather=.2, before=5, after=7)])
    softened = render(vertical, "reveal-vertical", samples="1:10")
    assert all(value < 65 for value in softened[300:303])
    assert 65 < softened[303] < 205
    assert all(value > 205 for value in softened[304:310])
