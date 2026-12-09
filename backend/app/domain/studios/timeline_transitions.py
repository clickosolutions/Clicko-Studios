"""Clock and source coverage for edits that preserve the cut's position."""

from fractions import Fraction
from typing import TYPE_CHECKING, NamedTuple

if TYPE_CHECKING:
    from .contracts import MediaClipV1, VideoTrackV1


class Join(NamedTuple):
    track: "VideoTrackV1"
    left: "MediaClipV1"
    right: "MediaClipV1"
    frame: int


def end(clip):
    return clip.timeline.start_frame + clip.timeline.duration_frames


def join(timeline, track_id, left_id, right_id):
    track = next((item for item in timeline.tracks if item.id == track_id), None)
    if track is None or track.kind != "video":
        raise ValueError("timeline_transition_requires_video_track")
    clips = {item.id: item for item in track.clips if item.enabled}
    left, right = clips.get(left_id), clips.get(right_id)
    if left is None or right is None or left is right or end(left) != right.timeline.start_frame:
        raise ValueError("timeline_transition_items_must_be_adjacent")
    return Join(track, left, right, end(left))


def window(joined, transition):
    return joined.frame - transition.before_frames, joined.frame + transition.after_frames


def validate_transitions(timeline):
    from .timeline_editor import VisualMotion

    ids, pairs, windows = set(), set(), {}
    ordered_tracks = {track.id: i for i, track in enumerate(timeline.tracks)}
    for transition in timeline.transitions:
        joined = join(timeline, transition.track_id, transition.left_item_id, transition.right_item_id)
        start, stop = window(joined, transition)
        if transition.id in ids:
            raise ValueError("timeline_transition_id_conflict")
        ids.add(transition.id)
        pair_id = (joined.track.id, joined.left.id, joined.right.id)
        if pair_id in pairs:
            raise ValueError("timeline_transition_pair_conflict")
        pairs.add(pair_id)
        if start < joined.left.timeline.start_frame or stop > end(joined.right):
            raise ValueError("timeline_transition_outside_pair")
        if any(a < stop and start < b for a, b in windows.setdefault(joined.track.id, [])):
            raise ValueError("timeline_transition_overlap")
        windows[joined.track.id].append((start, stop))
        if any(item.enabled and item.id not in {joined.left.id, joined.right.id}
               and item.timeline.start_frame < stop and start < end(item) for item in joined.track.clips):
            raise ValueError("timeline_transition_intersects_other_clip")
        if any(track.kind == "mask" and track.target_track_id == joined.track.id for track in timeline.tracks):
            raise ValueError("timeline_transition_track_mask_unsupported")
        for earlier in timeline.tracks[:ordered_tracks[joined.track.id]]:
            if earlier.kind in {"video", "overlay", "caption"} and any(
                getattr(item, "enabled", True) and item.timeline.start_frame < stop and start < end(item)
                for item in (earlier.cues if earlier.kind == "caption" else earlier.clips)
            ):
                raise ValueError("timeline_transition_requires_base_picture")
        for item in (joined.left, joined.right):
            visual = VisualMotion.model_validate(item.transform)
            defaults = VisualMotion()
            picture = {"x", "y", "scale", "opacity", "rotation", "crop", "reveal_progress",
                       "fade_in_frames", "fade_out_frames"}
            if item.keyframes or any(getattr(visual, prop) != getattr(defaults, prop) for prop in picture):
                raise ValueError("timeline_transition_clip_transform_unsupported")


def source_step(timeline, clip):
    fps = timeline.frame_rate
    return Fraction(1_000_000 * fps.denominator, fps.numerator) * Fraction(str(clip.playback_rate))


def source_start(clip):
    return clip.source.start_microseconds if clip.source else 0


def video_duration(info):
    stream = next((item for item in info.get("streams", []) if item.get("codec_type") == "video"), None)
    if stream is None:
        raise ValueError("timeline_transition_requires_video_source")
    pixel_format = stream.get("pix_fmt") or ""
    tags = {key.lower(): value for key, value in (stream.get("tags") or {}).items()}
    if (pixel_format.startswith(("rgba", "bgra", "argb", "abgr", "yuva", "gbrap", "ya", "pal"))
            or str(tags.get("alpha_mode")) == "1"):
        raise ValueError("timeline_transition_alpha_source_unsupported")
    container = info.get("format") or {}
    try:
        ticks = stream.get("duration_ts")
        if ticks not in {None, "N/A"} and stream.get("time_base"):
            seconds = int(ticks) * Fraction(stream["time_base"])
        elif stream.get("duration") not in {None, "N/A"}:
            seconds = Fraction(str(stream["duration"]))
        elif tags.get("duration"):
            hours, minutes, tail = tags["duration"].split(":")
            seconds = int(hours) * 3600 + int(minutes) * 60 + Fraction(tail)
        elif len(info["streams"]) == 1:
            seconds = Fraction(str(container.get("duration")))
        else:
            raise ValueError
        if seconds <= 0:
            raise ValueError
    except (ValueError, TypeError, ZeroDivisionError) as error:
        raise ValueError("timeline_transition_source_duration_unavailable") from error
    return round(seconds * 1_000_000)


def coverage(timeline, joined, durations):
    left_step, right_step = (source_step(timeline, item) for item in (joined.left, joined.right))
    left_duration, right_duration = (durations.get(item.asset_id) for item in (joined.left, joined.right))
    if left_duration is None or right_duration is None:
        raise ValueError("timeline_transition_requires_video_source")
    left_start, right_start = (source_start(item) for item in (joined.left, joined.right))
    # The stored source clock is integer microseconds. One microsecond is
    # sufficient for rounding a frame boundary, including fractional rates.
    left_tail = (left_duration + 1 - left_start) / left_step - joined.left.timeline.duration_frames
    right_tail = (right_duration + 1 - right_start) / right_step - joined.right.timeline.duration_frames
    if left_tail < 0 or right_tail < 0:
        raise ValueError("timeline_transition_source_range_exceeded")
    return {
        "cutFrame": joined.frame,
        "leftItemId": joined.left.id,
        "rightItemId": joined.right.id,
        "leftTailFrames": int(left_tail),
        "rightHeadFrames": int((right_start + 1) / right_step),
        "leftVisibleFrames": joined.left.timeline.duration_frames,
        "rightVisibleFrames": joined.right.timeline.duration_frames,
    }


def check_coverage(timeline, joined, transition, durations):
    limits = coverage(timeline, joined, durations)
    if transition.kind in {"dissolve", "reveal"} and (
        transition.before_frames > limits["rightHeadFrames"]
        or transition.after_frames > limits["leftTailFrames"]
    ):
        raise ValueError("timeline_transition_insufficient_handles")
    return limits


def active_transitions(timeline, start, stop):
    for transition in timeline.transitions:
        joined = join(timeline, transition.track_id, transition.left_item_id, transition.right_item_id)
        a, b = window(joined, transition)
        if a < stop and start < b:
            yield transition, joined
