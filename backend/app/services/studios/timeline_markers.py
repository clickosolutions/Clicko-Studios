"""Align overlays and titles to editorial events in the canonical timeline."""

from .scene_sound import timeline_events, timeline_items


def align_items(timeline):
    items = timeline_items(timeline)
    anchored = {identifier: item for identifier, (_, item) in items.items() if item.timeline.event_id}
    if not anchored:
        return timeline, []
    events = timeline_events(timeline)
    markers = {marker.id: marker for track in timeline.tracks if track.kind == "marker" for marker in track.markers}
    starts, issues, visiting = {}, {}, set()

    def resolve(identifier):
        if identifier in starts:
            return starts[identifier]
        if identifier in visiting:
            return None
        visiting.add(identifier)
        item = anchored[identifier]
        event_id = item.timeline.event_id
        event = events.get(event_id, {})
        start, issue = event.get("frame"), event.get("issue", "marker_missing")
        if start is not None:
            marker = markers[event_id]
            if marker.item_id in anchored:
                parent = resolve(marker.item_id)
                if parent is None:
                    issue = "anchor_dependency_unresolved"
                else:
                    start = parent + marker.item_frame
            start += item.timeline.event_offset_frames
            if not issue and not 0 <= start <= timeline.duration_frames - item.timeline.duration_frames:
                issue = "outside_timeline"
        visiting.remove(identifier)
        if issue:
            issues[identifier] = {"code": "timeline_item_anchor_unresolved", "itemId": identifier,
                                  "markerId": event_id, "issue": issue}
        starts[identifier] = start if not issue else None
        return starts[identifier]

    def aligned(item):
        if item.id not in anchored:
            return item
        start = resolve(item.id)
        if start is None or start == item.timeline.start_frame:
            return item
        return item.model_copy(update={"timeline": item.timeline.model_copy(update={"start_frame": start})})

    tracks = []
    for track in timeline.tracks:
        field = "cues" if track.kind == "caption" else "clips" if track.kind in {"video", "overlay"} else None
        tracks.append(track.model_copy(update={field: [aligned(item) for item in getattr(track, field)]}) if field else track)
    return timeline.model_copy(update={"tracks": tracks}), list(issues.values())
