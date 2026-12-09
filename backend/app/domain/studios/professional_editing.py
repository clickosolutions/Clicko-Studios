"""Versioned contracts for a cut, a take, and an editable scene in a film."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .contracts import AudioClipV1, MediaClipV1, MediaTimelineV1, StudioContract, TimelineTransitionV1

Identifier = Annotated[str, Field(min_length=1, max_length=120)]
Frame = Annotated[int, Field(ge=0, le=2_073_600_000)]
Length = Annotated[int, Field(gt=0, le=2_073_600_000)]
Delta = Annotated[int, Field(ge=-36000, le=36000)]


class TrackEdit(StudioContract):
    track_id: Identifier


class ItemEdit(TrackEdit):
    item_id: Identifier


class RippleSelection(StudioContract):
    companion_tracks: list[Identifier] = Field(default_factory=list, max_length=24)


class Split(ItemEdit):
    kind: Literal["split"]
    at_frame: Frame
    new_item_id: Identifier


class Insert(TrackEdit, RippleSelection):
    kind: Literal["insert"]
    clip: AudioClipV1 | MediaClipV1
    ripple: bool = False
    allow_overlap: bool = False


class Delete(ItemEdit, RippleSelection):
    kind: Literal["delete"]
    ripple: bool = False


class Replace(ItemEdit):
    kind: Literal["replace"]
    asset_id: Identifier
    source_start_microseconds: int = Field(default=0, ge=0, le=86_400_000_000)


class RippleTrim(ItemEdit, RippleSelection):
    kind: Literal["ripple"]
    edge: Literal["in", "out"]
    delta_frames: Delta


class Roll(TrackEdit):
    kind: Literal["roll"]
    left_item_id: Identifier
    right_item_id: Identifier
    delta_frames: Delta


class Slip(ItemEdit):
    kind: Literal["slip"]
    delta_frames: Delta


class Slide(ItemEdit):
    kind: Literal["slide"]
    left_item_id: Identifier
    right_item_id: Identifier
    delta_frames: Delta


class SplitAudio(ItemEdit):
    kind: Literal["split_audio"]
    audio_track_id: Identifier
    new_item_id: Identifier
    in_delta_frames: Delta = 0
    out_delta_frames: Delta = 0


class SetTransition(StudioContract):
    kind: Literal["set_transition"]
    transition: TimelineTransitionV1


class RemoveTransition(StudioContract):
    kind: Literal["remove_transition"]
    transition_id: Identifier


EditOperation = Annotated[
    Split | Insert | Delete | Replace | RippleTrim | Roll | Slip | Slide | SplitAudio | SetTransition | RemoveTransition,
    Field(discriminator="kind"),
]


class SequenceTake(StudioContract):
    id: Identifier
    asset_id: Identifier
    purpose: Literal["action", "reaction", "proof", "dialogue", "other"] = "other"
    source_start_microseconds: int = Field(default=0, ge=0, le=86_400_000_000)
    source_duration_microseconds: int = Field(gt=0, le=86_400_000_000)
    item_id: Identifier | None = None
    preferred: bool = False
    reason: str = Field(default="", max_length=2000)


class SequenceRevision(StudioContract):
    id: Identifier
    revision: int = Field(ge=1)
    label: str = Field(min_length=1, max_length=240)
    scene_card_id: Identifier | None = None
    timeline: MediaTimelineV1
    takes: list[SequenceTake] = Field(default_factory=list, max_length=256)

    @model_validator(mode="after")
    def valid_takes(self):
        if self.timeline.transitions:
            raise ValueError("timeline_nested_transition_unsupported")
        ids = [take.id for take in self.takes]
        if len(ids) != len(set(ids)):
            raise ValueError("timeline_sequence_take_conflict")
        media = {clip.id: clip.asset_id for track in self.timeline.tracks for clip in getattr(track, "clips", [])}
        selected = set()
        for take in self.takes:
            if take.item_id and take.item_id not in media:
                raise ValueError("timeline_sequence_take_item_missing")
            if take.preferred:
                if not take.item_id or take.item_id in selected or media.get(take.item_id) != take.asset_id:
                    raise ValueError("timeline_sequence_take_selection_invalid")
                selected.add(take.item_id)
        return self


class SequenceInstance(StudioContract):
    id: Identifier
    sequence_id: Identifier
    revision: int = Field(ge=1)
    start_frame: Frame
    source_start_frame: Frame = 0
    duration_frames: Length


class ProfessionalSequences(StudioContract):
    """An editable one-level sequence tree. Instances pin a concrete revision."""

    sequences: list[SequenceRevision] = Field(default_factory=list, max_length=128)
    instances: list[SequenceInstance] = Field(default_factory=list, max_length=128)

    @model_validator(mode="after")
    def pins_available(self):
        revisions = {(item.id, item.revision): item for item in self.sequences}
        if len(revisions) != len(self.sequences) or len({item.id for item in self.instances}) != len(self.instances):
            raise ValueError("timeline_sequence_identity_conflict")
        for instance in self.instances:
            revision = revisions.get((instance.sequence_id, instance.revision))
            if revision is None:
                raise ValueError("timeline_sequence_revision_missing")
            if instance.source_start_frame + instance.duration_frames > revision.timeline.duration_frames:
                raise ValueError("timeline_sequence_source_outside")
        return self
