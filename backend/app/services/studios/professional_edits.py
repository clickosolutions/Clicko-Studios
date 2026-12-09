"""Apply reversible editorial operations on a canonical timeline snapshot."""

from collections import defaultdict
from fractions import Fraction
from hashlib import sha256

from pydantic import TypeAdapter

from ...domain.studios.contracts import AudioClipV1, MediaClipV1, MediaTimelineV1, SourceTimeRangeV1
from ...domain.studios.professional_editing import (
    Delete,
    EditOperation,
    Insert,
    ProfessionalSequences,
    RemoveTransition,
    Replace,
    RippleTrim,
    Roll,
    SetTransition,
    Slide,
    Slip,
    Split,
    SplitAudio,
)
from ...domain.studios.timeline_editor import MotionKey
from ...domain.studios.timeline_transitions import join, window
from .scene_sound import frame_seconds, rebase_timeline_markers, resolved_timeline_events
from .timeline_markers import align_items

_operation = TypeAdapter(EditOperation)
MAX_ITEMS = 1024
MAX_ACTIVE = 32


def items(track):
    return track.cues if track.kind == "caption" else getattr(track, "clips", [])


def end(item):
    return item.timeline.start_frame + item.timeline.duration_frames


def snapshot(timeline):
    return {
        item.id: {
            "trackId": track.id, "startFrame": item.timeline.start_frame, "endFrame": end(item),
            "assetId": getattr(item, "asset_id", None),
            "sourceStartMicroseconds": item.source.start_microseconds if getattr(item, "source", None) else None,
            "embeddedAudio": (
                item.transform.get("originalAudioEnabled", item.transform.get("original_audio_enabled", True))
                if isinstance(item, MediaClipV1) and track.kind != "audio" else None
            ),
        }
        for track in timeline.tracks for item in items(track)
    }


def diff(previous, current, id_field):
    return [
        {id_field: key, "before": previous.get(key), "after": current.get(key)}
        for key in sorted(previous.keys() | current.keys()) if previous.get(key) != current.get(key)
    ]


def transition_snapshot(timeline):
    rows = {}
    for transition in timeline.transitions:
        joined = join(timeline, transition.track_id, transition.left_item_id, transition.right_item_id)
        start, stop = window(joined, transition)
        rows[transition.id] = {
            **transition.model_dump(mode="json", by_alias=True), "cutFrame": joined.frame,
            "startFrame": start, "endFrame": stop, "affectedChannels": ["image"],
        }
    return rows


def validate_render_complexity(timeline, page_layers=0):
    """Bound total work independently from processing cost at a single frame."""
    changes = defaultdict(int)
    total = page_layers
    for track in timeline.tracks:
        layered = items(track)
        total += len(layered)
        for item in layered:
            if getattr(item, "enabled", True):
                changes[item.timeline.start_frame] += 1
                changes[end(item)] -= 1
    for transition in transition_snapshot(timeline).values():
        total += 2
        changes[transition["startFrame"]] += 2
        changes[transition["endFrame"]] -= 2
    if total > MAX_ITEMS:
        raise ValueError("timeline_total_item_limit")
    active = page_layers
    if active > MAX_ACTIVE:
        raise ValueError("timeline_layer_limit")
    for frame in sorted(changes):
        active += changes[frame]
        if active > MAX_ACTIVE:
            raise ValueError("timeline_layer_limit")
    return total


def interval_overlap(left, right):
    if not getattr(left, "enabled", True) or not getattr(right, "enabled", True):
        return 0
    return max(0, min(end(left), end(right)) - max(left.timeline.start_frame, right.timeline.start_frame))


def key_value(keys, frame):
    if frame <= keys[0].frame:
        return keys[0].value
    for left, right in zip(keys, keys[1:], strict=False):
        if frame <= right.frame:
            t = (frame - left.frame) / (right.frame - left.frame)
            if right.easing == "ease-in-out":
                t = t * t * (3 - 2 * t)
            elif right.easing == "ease-out":
                t = 1 - (1 - t) ** 3
            return left.value + (right.value - left.value) * t
    return keys[-1].value


def slice_keys(item, start, duration):
    if not item.keyframes:
        return []
    stop = start + duration
    result = []
    groups = defaultdict(list)
    for record in item.keyframes:
        key = MotionKey.model_validate(record)
        groups[key.property].append(key)
    for prop, keys in groups.items():
        keys.sort(key=lambda key: key.frame)
        keep = [key.model_copy(update={"frame": key.frame - start}) for key in keys if start <= key.frame <= stop]
        if not keep or keep[0].frame != 0:
            keep.insert(0, MotionKey(property=prop, frame=0, value=key_value(keys, start)))
        if keep[-1].frame != duration and keys[-1].frame > stop:
            easing = next(key.easing for key in keys if key.frame >= stop)
            keep.append(MotionKey(property=prop, frame=duration, value=key_value(keys, stop), easing=easing))
        result.extend(key.model_dump(mode="json", by_alias=True) for key in keep)
    if len(result) > 32:
        raise ValueError("timeline_edit_keyframe_limit")
    return result


def slice_fades(item, start, duration):
    if isinstance(item, AudioClipV1):
        incoming, outgoing = item.fade_in_frames, item.fade_out_frames
    else:
        style = item.transform if isinstance(item, MediaClipV1) else item.motion
        incoming = style.get("fadeInFrames", style.get("fade_in_frames", 0))
        outgoing = style.get("fadeOutFrames", style.get("fade_out_frames", 0))
    stop = start + duration
    left = max(0, min(stop, incoming) - max(start, 0)) if incoming else 0
    old_stop = item.timeline.duration_frames
    right = max(0, min(stop, old_stop) - max(start, old_stop - outgoing)) if outgoing else 0
    if isinstance(item, AudioClipV1):
        return {"fade_in_frames": left, "fade_out_frames": right}
    if not incoming and not outgoing:
        return {}
    clean = {name: value for name, value in style.items() if name not in {
        "fadeInFrames", "fadeOutFrames", "fade_in_frames", "fade_out_frames",
    }}
    clean.update({"fadeInFrames": left, "fadeOutFrames": right})
    return {"transform" if isinstance(item, MediaClipV1) else "motion": clean}


class EditorialCut:
    def __init__(self, timeline, source_limits):
        self.base = timeline
        self.tracks = {track.id: track for track in timeline.tracks}
        self.duration = timeline.duration_frames
        self.frame_time = frame_seconds(timeline) * 1_000_000
        self.source_limits = source_limits
        self.split_ids = {}
        self.overlap_allowed = set()

    def track(self, track_id):
        track = self.tracks.get(track_id)
        if track is None or track.kind not in {"video", "audio", "overlay", "caption"}:
            raise ValueError("timeline_edit_track_unavailable")
        if track.locked:
            raise ValueError("timeline_edit_track_locked")
        return track

    def item(self, track_id, item_id):
        track = self.track(track_id)
        item = next((item for item in items(track) if item.id == item_id), None)
        if item is None:
            raise ValueError("timeline_edit_item_unavailable")
        self.ensure_unlocked(item)
        return item

    @staticmethod
    def ensure_unlocked(item):
        if getattr(item, "locked", False):
            raise ValueError("timeline_edit_item_locked")

    def ensure_id(self, identifier):
        if any(item.id == identifier for track in self.tracks.values() for item in items(track)):
            raise ValueError("timeline_edit_item_identity_conflict")

    def update(self, track_id, *replacement, remove=()):
        track = self.track(track_id)
        changes = {item.id: item for item in replacement}
        updated = []
        for item in items(track):
            if item.id not in remove:
                updated.append(changes.pop(item.id, item))
        updated.extend(changes.values())
        field = "cues" if track.kind == "caption" else "clips"
        self.tracks[track_id] = track.model_copy(update={field: updated})

    def source_at(self, item, frame):
        start = item.source.start_microseconds if item.source else 0
        return start + self.frame_time * Fraction(str(item.playback_rate)) * frame

    def source_range(self, item, source_start, duration, *, need_existing_handle=True):
        if (self.source_limits is not None and item.asset_id in self.source_limits
                and self.source_limits[item.asset_id] is None):
            return None
        start = round(source_start)
        stop = round(source_start + self.frame_time * Fraction(str(item.playback_rate)) * duration)
        if start < 0:
            raise ValueError("timeline_edit_source_handle_before_start")
        if self.source_limits is not None:
            if item.asset_id in self.source_limits:
                limit = self.source_limits[item.asset_id]
            elif item.source and need_existing_handle:
                # An explicitly declared source range also proves a safe forward boundary.
                limit = item.source.start_microseconds + item.source.duration_microseconds
            else:
                limit = None
                if need_existing_handle and stop > round(self.source_at(item, item.timeline.duration_frames)):
                    raise ValueError("timeline_edit_source_duration_unavailable")
            if limit is not None and stop > limit + 1:
                raise ValueError("timeline_edit_source_handle_after_end")
        return SourceTimeRangeV1(start_microseconds=start, duration_microseconds=stop - start)

    def segment(self, item, start, duration, source_offset, *, resize_motion=True):
        if start < 0 or duration <= 0:
            raise ValueError("timeline_edit_empty_or_negative")
        interval = item.timeline
        offsets = {"start_frame": start, "duration_frames": duration}
        if interval.event_id:
            offsets["event_offset_frames"] = interval.event_offset_frames + start - interval.start_frame
        update = {"timeline": interval.model_copy(update=offsets)}
        if isinstance(item, MediaClipV1):
            update["source"] = self.source_range(item, self.source_at(item, source_offset), duration)
        if resize_motion:
            update.update(slice_fades(item, source_offset, duration))
            update["keyframes"] = slice_keys(item, source_offset, duration)
        return item.model_copy(update=update)

    def shift_followers(self, track_id, companion_ids, boundary, delta, *, exclude=()):
        if not delta:
            return
        for identifier in dict.fromkeys([track_id, *companion_ids]):
            track = self.track(identifier)
            shifted = []
            for item in items(track):
                if item.id in exclude or not getattr(item, "enabled", True):
                    continue
                start = item.timeline.start_frame
                if start < boundary and end(item) > boundary + min(0, delta):
                    raise ValueError("timeline_edit_ripple_crosses_item")
                if start >= boundary:
                    self.ensure_unlocked(item)
                    if start + delta < 0:
                        raise ValueError("timeline_edit_empty_or_negative")
                    shifted.append(item.model_copy(update={
                        "timeline": item.timeline.model_copy(update={"start_frame": start + delta}),
                    }))
            self.update(identifier, *shifted)
        self.duration = max(1, self.duration + delta)

    def split(self, op):
        item = self.item(op.track_id, op.item_id)
        self.ensure_id(op.new_item_id)
        start = item.timeline.start_frame
        length = op.at_frame - start
        if not 0 < length < item.timeline.duration_frames:
            raise ValueError("timeline_edit_split_outside")
        left = self.segment(item, start, length, 0)
        right = self.segment(item, op.at_frame, end(item) - op.at_frame, length)
        right = right.model_copy(update={"id": op.new_item_id})
        self.update(op.track_id, left, right)
        self.split_ids[item.id] = (op.new_item_id, length)

    def insert(self, op):
        track = self.track(op.track_id)
        if track.kind == "caption":
            raise ValueError("timeline_edit_insert_requires_media_track")
        item = op.clip
        self.ensure_id(item.id)
        if isinstance(item, AudioClipV1) and track.kind != "audio":
            properties = set(item.model_dump(exclude_unset=True)) - set(MediaClipV1.model_fields)
            if properties:
                raise ValueError("timeline_edit_insert_kind_mismatch")
            item = MediaClipV1.model_validate(item.model_dump(include=set(MediaClipV1.model_fields)))
        if track.kind == "audio" and not isinstance(item, AudioClipV1):
            item = AudioClipV1.model_validate(item.model_dump())
        if op.ripple and op.allow_overlap:
            raise ValueError("timeline_edit_conflicting_insert_options")
        if op.companion_tracks and not op.ripple:
            raise ValueError("timeline_edit_companions_require_ripple")
        source = self.source_range(item, self.source_at(item, 0), item.timeline.duration_frames,
                                   need_existing_handle=False)
        item = item.model_copy(update={"source": source})
        if op.ripple:
            self.shift_followers(
                op.track_id, op.companion_tracks, item.timeline.start_frame, item.timeline.duration_frames,
            )
        if op.allow_overlap:
            self.overlap_allowed.add(item.id)
        self.update(op.track_id, item)

    def delete(self, op):
        item = self.item(op.track_id, op.item_id)
        if op.companion_tracks and not op.ripple:
            raise ValueError("timeline_edit_companions_require_ripple")
        if op.ripple:
            self.shift_followers(op.track_id, op.companion_tracks, end(item), -item.timeline.duration_frames,
                                 exclude=(item.id,))
        self.update(op.track_id, remove=(item.id,))

    def replace(self, op):
        item = self.item(op.track_id, op.item_id)
        if not isinstance(item, MediaClipV1):
            raise ValueError("timeline_edit_replace_requires_media")
        replacement = item.model_copy(update={"asset_id": op.asset_id, "composition_revision_id": None, "source": None})
        source = self.source_range(replacement, op.source_start_microseconds, item.timeline.duration_frames,
                                   need_existing_handle=False)
        self.update(op.track_id, replacement.model_copy(update={"source": source}))

    def ripple(self, op):
        item = self.item(op.track_id, op.item_id)
        offset = op.delta_frames if op.edge == "in" else 0
        delta = -op.delta_frames if op.edge == "in" else op.delta_frames
        trimmed = self.segment(item, item.timeline.start_frame, item.timeline.duration_frames + delta, offset)
        self.shift_followers(op.track_id, op.companion_tracks, end(item), delta, exclude=(item.id,))
        self.update(op.track_id, trimmed)

    def contiguous(self, track_id, left_id, right_id):
        left = self.item(track_id, left_id)
        right = self.item(track_id, right_id)
        if end(left) != right.timeline.start_frame:
            raise ValueError("timeline_edit_requires_contiguous")
        return left, right

    def roll(self, op):
        left, right = self.contiguous(op.track_id, op.left_item_id, op.right_item_id)
        offset = op.delta_frames
        self.update(
            op.track_id,
            self.segment(left, left.timeline.start_frame, left.timeline.duration_frames + offset, 0),
            self.segment(right, right.timeline.start_frame + offset, right.timeline.duration_frames - offset, offset),
        )

    def slip(self, op):
        item = self.item(op.track_id, op.item_id)
        if not isinstance(item, MediaClipV1):
            raise ValueError("timeline_edit_slip_requires_media")
        source = self.source_range(item, self.source_at(item, op.delta_frames), item.timeline.duration_frames)
        self.update(op.track_id, item.model_copy(update={"source": source}))

    def slide(self, op):
        left, item = self.contiguous(op.track_id, op.left_item_id, op.item_id)
        _, right = self.contiguous(op.track_id, op.item_id, op.right_item_id)
        offset = op.delta_frames
        displaced = self.segment(item, item.timeline.start_frame + offset, item.timeline.duration_frames, 0,
                                 resize_motion=False)
        self.update(
            op.track_id,
            self.segment(left, left.timeline.start_frame, left.timeline.duration_frames + offset, 0),
            displaced,
            self.segment(right, right.timeline.start_frame + offset, right.timeline.duration_frames - offset, offset),
        )

    def split_audio(self, op):
        track, destination = self.track(op.track_id), self.track(op.audio_track_id)
        if track.kind not in {"overlay", "video"} or destination.kind != "audio":
            raise ValueError("timeline_edit_split_audio_requires_video_and_audio")
        picture = self.item(op.track_id, op.item_id)
        transform = dict(picture.transform)
        original_audio = transform.pop("original_audio_enabled", transform.get("originalAudioEnabled", True))
        if not original_audio:
            raise ValueError("timeline_edit_audio_already_detached")
        self.ensure_id(op.new_item_id)
        transform["originalAudioEnabled"] = False
        audio_start = picture.timeline.start_frame + op.in_delta_frames
        audio_duration = picture.timeline.duration_frames + op.out_delta_frames - op.in_delta_frames
        if audio_start < 0 or audio_duration <= 0:
            raise ValueError("timeline_edit_empty_or_negative")
        source = self.source_range(picture, self.source_at(picture, op.in_delta_frames), audio_duration)
        if source is None:
            raise ValueError("timeline_edit_split_audio_source_required")
        audio = AudioClipV1(
            id=op.new_item_id, asset_id=picture.asset_id, label=picture.label,
            timeline={"start_frame": audio_start, "duration_frames": audio_duration},
            source=source, playback_rate=picture.playback_rate,
            gain_db=picture.transform.get("gainDb", picture.transform.get("gain_db", 0)),
            enabled=picture.enabled,
        )
        self.update(op.track_id, picture.model_copy(update={"transform": transform}))
        self.update(op.audio_track_id, audio)

    def validate_overlaps(self, timeline):
        old_tracks = {track.id: track for track in self.base.tracks}
        origin = {new: original for original, (new, _) in self.split_ids.items()}
        for track in timeline.tracks:
            if items(track) == items(old_tracks[track.id]):
                continue
            previous = {item.id: item for item in items(old_tracks[track.id])}
            pieces = items(track)
            for left in pieces:
                if left.id in self.overlap_allowed:
                    continue
                comparable = previous.get(origin.get(left.id, left.id))
                if comparable and left.timeline == comparable.timeline:
                    continue
                for right in pieces:
                    if right.id == left.id or right.id in self.overlap_allowed:
                        continue
                    same_pairs = previous.get(origin.get(right.id, right.id))
                    old_overlap = interval_overlap(comparable, same_pairs) if comparable and same_pairs else 0
                    if interval_overlap(left, right) > old_overlap:
                        raise ValueError("timeline_edit_overlap")

    def finish(self):
        tracks = list(self.tracks.values())
        trailing_items = [end(item) for track in tracks for item in items(track)]
        trailing_markers = [marker.frame + 1 for track in tracks if track.kind == "marker"
                            for marker in track.markers if marker.item_id is None]
        duration = max([self.duration, *trailing_items, *trailing_markers])
        if self.split_ids:
            def mark(marker):
                right = self.split_ids.get(marker.item_id)
                if right and not marker.anchor_issue and marker.item_frame >= right[1]:
                    return marker.model_copy(update={"item_id": right[0], "item_frame": marker.item_frame - right[1]})
                return marker

            tracks = [track.model_copy(update={"markers": [mark(marker) for marker in track.markers]})
                      if track.kind == "marker" else track for track in tracks]
        updated = self.base.model_copy(update={"tracks": tracks, "duration_frames": duration})
        updated = rebase_timeline_markers(self.base, updated)
        updated, _ = align_items(updated)
        self.validate_overlaps(updated)
        return MediaTimelineV1.model_validate(updated.model_dump())


def apply_operations(timeline, operations, source_limits=None):
    """Return a changed snapshot plus a diff, or raise without touching the input."""
    if not timeline:
        raise ValueError("timeline_required")
    if not 1 <= len(operations) <= 32:
        raise ValueError("timeline_edit_operation_limit")
    current = timeline
    for record in operations:
        op = _operation.validate_python(record)
        if isinstance(op, (SetTransition, RemoveTransition)):
            transitions = {item.id: item for item in current.transitions}
            if isinstance(op, SetTransition):
                transitions[op.transition.id] = op.transition
            elif transitions.pop(op.transition_id, None) is None:
                raise ValueError("timeline_transition_missing")
            current = MediaTimelineV1.model_validate({
                **current.model_dump(), "transitions": list(transitions.values()),
            })
            continue
        cut = EditorialCut(current, source_limits)
        methods = {
            Split: cut.split, Insert: cut.insert, Delete: cut.delete, Replace: cut.replace,
            RippleTrim: cut.ripple, Roll: cut.roll, Slip: cut.slip, Slide: cut.slide, SplitAudio: cut.split_audio,
        }
        methods[type(op)](op)
        current = cut.finish()
    _, warnings = align_items(current)
    return current, {
        "durationBeforeFrames": timeline.duration_frames, "durationAfterFrames": current.duration_frames,
        "items": diff(snapshot(timeline), snapshot(current), "itemId"),
        "transitions": diff(transition_snapshot(timeline), transition_snapshot(current), "transitionId"),
        "events": diff(resolved_timeline_events(timeline), resolved_timeline_events(current), "markerId"),
        "warnings": warnings,
    }


def sequence_asset_ids(manifest):
    identifiers = set()
    for sequence in manifest.sequences:
        identifiers.update(take.asset_id for take in sequence.takes)
        for track in sequence.timeline.tracks:
            if track.kind == "mask":
                identifiers.add(track.artifact_asset_id)
            identifiers.update(item.asset_id for item in items(track) if isinstance(item, MediaClipV1))
    return identifiers


def validate_sequence_update(previous, manifest):
    revisions = {(item.id, item.revision): item for item in previous.sequences}
    for candidate in manifest.sequences:
        saved = revisions.get((candidate.id, candidate.revision))
        if saved is not None and saved != candidate:
            raise ValueError("timeline_sequence_revision_immutable")


def sequence_identity(instance, identifier):
    identity = f"{instance.id}/{identifier}"
    if len(identity) <= 120:
        return identity
    fingerprint = sha256(identity.encode()).hexdigest()
    return f"{instance.id[:55]}~{fingerprint}"


def expand_sequence(instance, child):
    from .scene_sound import timeline_items

    child, _ = align_items(child)
    first, last = instance.source_start_frame, instance.source_start_frame + instance.duration_frames
    absolute = instance.start_frame - first
    cutter = EditorialCut(child, None)
    clipped, source_items = {}, timeline_items(child)

    def clip(item):
        start = max(first, item.timeline.start_frame)
        stop = min(last, end(item))
        if start >= stop:
            return None
        offset = start - item.timeline.start_frame
        part = (cutter.segment(item, start, stop - start, offset)
                if offset or stop < end(item) else item)
        event = part.timeline.event_id
        part = part.model_copy(update={
            "id": sequence_identity(instance, item.id),
            "timeline": part.timeline.model_copy(update={
                "start_frame": start + absolute,
                "event_id": sequence_identity(instance, event) if event else None,
            }),
        })
        clipped[item.id] = (part, offset)
        return part

    tracks = []
    for track in child.tracks:
        if track.kind in {"marker", "mask"}:
            continue
        converted = [part for item in items(track) if (part := clip(item)) is not None]
        if converted:
            field = "cues" if track.kind == "caption" else "clips"
            tracks.append((track, track.model_copy(update={"id": sequence_identity(instance, track.id),
                                                          field: converted})))
    used_tracks = {original.id for original, _ in tracks}

    def marker_for_window(marker):
        if marker.item_id:
            target = clipped.get(marker.item_id)
            if not target or marker.item_id not in source_items:
                return None
            item, offset = target
            local = marker.item_frame - offset
            if not 0 <= local < item.timeline.duration_frames:
                return None
            fields = {"frame": item.timeline.start_frame + local, "item_id": item.id, "item_frame": local}
        elif first <= marker.frame < last:
            fields = {"frame": marker.frame + absolute}
        else:
            return None
        return marker.model_copy(update={**fields, "id": sequence_identity(instance, marker.id)})

    for track in child.tracks:
        identifier = sequence_identity(instance, track.id)
        if track.kind == "mask" and track.target_track_id in used_tracks:
            tracks.append((track, track.model_copy(update={
                "id": identifier, "target_track_id": sequence_identity(instance, track.target_track_id),
            })))
        if track.kind == "marker":
            markers = [result for marker in track.markers if (result := marker_for_window(marker)) is not None]
            if markers:
                tracks.append((track, track.model_copy(update={"id": identifier, "markers": markers})))
    by_original = {original.id: instance_track for original, instance_track in tracks}
    return [by_original[track.id] for track in child.tracks if track.id in by_original]


def expand_sequences(timeline, manifest):
    """Compile pinned child scenes into ordinary layered clips, keeping the source tree intact."""
    if manifest is None:
        return timeline
    manifest = ProfessionalSequences.model_validate(manifest)
    if not manifest.instances:
        return timeline
    revisions = {(child.id, child.revision): child for child in manifest.sequences}
    expanded = []
    for instance in manifest.instances:
        if instance.start_frame + instance.duration_frames > timeline.duration_frames:
            raise ValueError("timeline_sequence_outside_parent")
        child = revisions[instance.sequence_id, instance.revision].timeline
        if frame_seconds(child) != frame_seconds(timeline):
            raise ValueError("timeline_sequence_clock_mismatch")
        expanded.extend(expand_sequence(instance, child))
    split_point = next((i for i, track in enumerate(timeline.tracks) if track.kind in {"overlay", "caption"}),
                       len(timeline.tracks))
    tracks = timeline.tracks[:split_point] + expanded + timeline.tracks[split_point:]
    if len(tracks) > 100:
        raise ValueError("timeline_sequence_track_limit")
    compiled = MediaTimelineV1.model_validate({**timeline.model_dump(), "tracks": tracks})
    item_ids = [item.id for track in compiled.tracks for item in items(track)]
    if len(item_ids) != len(set(item_ids)):
        raise ValueError("timeline_item_ids_must_be_unique")
    return align_items(compiled)[0]
