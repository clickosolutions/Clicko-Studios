"""Validated capabilities of Clicko's canonical-timeline CPU renderer.

These are constraints on MediaTimelineV1, not another project format.
"""

from typing import Any, Literal

from pydantic import UUID4, Field, model_validator

from .contracts import AudioRole, MediaTimelineV1, StudioContract
from .professional_editing import EditOperation, ProfessionalSequences


class MotionKey(StudioContract):
    property: Literal["x", "y", "scale", "opacity", "rotation", "cropX", "cropY", "revealProgress"]
    frame: int = Field(ge=0, le=108_000)
    value: float = Field(ge=-8192, le=8192, allow_inf_nan=False)
    easing: Literal["linear", "ease-in-out", "ease-out"] = "linear"

    @model_validator(mode="after")
    def bounded_property(self):
        if self.property == "scale" and not 0.1 <= self.value <= 4:
            raise ValueError("timeline_scale_invalid")
        if self.property == "opacity" and not 0 <= self.value <= 1:
            raise ValueError("timeline_opacity_invalid")
        if self.property == "rotation" and not -360 <= self.value <= 360:
            raise ValueError("timeline_rotation_invalid")
        if self.property in {"cropX", "cropY", "revealProgress"} and not 0 <= self.value <= 1:
            raise ValueError("timeline_normalized_motion_invalid")
        return self


class CropWindow(StudioContract):
    """Normalized viewport; X/Y motion is progress through the remaining source extent."""

    width: float = Field(default=1, gt=0, le=1, allow_inf_nan=False)
    height: float = Field(default=1, gt=0, le=1, allow_inf_nan=False)
    x: float = Field(default=0, ge=0, le=1, allow_inf_nan=False)
    y: float = Field(default=0, ge=0, le=1, allow_inf_nan=False)


class VisualMotion(StudioContract):
    original_audio_enabled: bool = Field(default=True, strict=True)
    background_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    x: float = Field(default=0, ge=-8192, le=8192, allow_inf_nan=False)
    y: float = Field(default=0, ge=-8192, le=8192, allow_inf_nan=False)
    scale: float = Field(default=1, ge=0.1, le=4, allow_inf_nan=False)
    opacity: float = Field(default=1, ge=0, le=1, allow_inf_nan=False)
    rotation: float = Field(default=0, ge=-360, le=360, allow_inf_nan=False)
    crop: CropWindow | None = None
    reveal_direction: Literal["left", "right", "top", "bottom"] = "left"
    reveal_progress: float = Field(default=1, ge=0, le=1, allow_inf_nan=False)
    gain_db: float = Field(default=0, ge=-60, le=12, allow_inf_nan=False)
    fade_in_frames: int = Field(default=0, ge=0, le=108_000)
    fade_out_frames: int = Field(default=0, ge=0, le=108_000)


class TimelineEditRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    timeline: MediaTimelineV1


class TimelineItemChange(StudioContract):
    track_id: str = Field(min_length=1, max_length=120)
    item_id: str = Field(min_length=1, max_length=120)
    changes: dict[str, Any] = Field(min_length=1, max_length=12)


class TimelineChangeRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    timeline: MediaTimelineV1 | None = None
    changes: list[TimelineItemChange] | None = Field(default=None, min_length=1, max_length=32)
    restore_revision: int | None = Field(default=None, ge=1)
    preview_job_id: str | None = Field(default=None, min_length=1, max_length=120)
    operations: list[EditOperation] | None = Field(default=None, min_length=1, max_length=32)
    sequences: ProfessionalSequences | None = None

    @model_validator(mode="after")
    def one_change(self):
        if sum(value is not None for value in (
            self.timeline, self.changes, self.restore_revision, self.preview_job_id, self.operations, self.sequences,
        )) != 1:
            raise ValueError("timeline_edit_requires_one_operation")
        return self


class TimelineVoiceTake(StudioContract):
    line_index: int = Field(ge=0, lt=30)
    layer_index: int = Field(ge=0, lt=16)
    asset_id: str = Field(min_length=1, max_length=128)


class TimelineSoundChoice(StudioContract):
    roles: list[AudioRole] | None = Field(default=None, min_length=1, max_length=4)
    voice_take: TimelineVoiceTake | None = None

    @model_validator(mode="after")
    def validate_roles(self):
        if self.roles and len(set(self.roles)) != len(self.roles):
            raise ValueError("timeline_preview_sound_roles_duplicate")
        if self.voice_take and self.roles is not None and "voice" not in self.roles:
            raise ValueError("timeline_preview_voice_take_excluded")
        return self


class TimelinePreview(StudioContract):
    quality: Literal["draft", "detail"] = Field(default="draft", exclude_if=lambda value: value == "draft")
    start_frame: int = Field(ge=0)
    end_frame: int = Field(gt=0)
    changes: list[TimelineItemChange] | None = Field(default=None, min_length=1, max_length=32)
    operations: list[EditOperation] | None = Field(default=None, min_length=1, max_length=32)
    comparison_id: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    side: Literal["A", "B"] | None = None
    sound_scene_id: str | None = Field(default=None, min_length=1, max_length=120)
    sound_track_roles: dict[str, AudioRole] = Field(
        default_factory=dict, max_length=16, exclude_if=lambda value: not value,
    )
    sound_choice: TimelineSoundChoice | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def validate_range(self):
        if self.end_frame <= self.start_frame:
            raise ValueError("timeline_preview_invalid_range")
        if self.changes is not None and self.operations is not None:
            raise ValueError("timeline_preview_conflicting_operations")
        if (self.comparison_id is None) != (self.side is None):
            raise ValueError("timeline_comparison_requires_side")
        if (self.sound_track_roles or self.sound_choice) and not self.sound_scene_id:
            raise ValueError("timeline_preview_sound_scene_required")
        return self


class TimelineRenderRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    preview: TimelinePreview | None = None


class TimelineSimulateRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    operations: list[EditOperation] = Field(min_length=1, max_length=32)


class TimelineSyncMeasurement(StudioContract):
    marker_id: str = Field(min_length=1, max_length=120)
    layer: Literal["image", "text", "audio"]
    expected_frame: int = Field(ge=0)
    observed_frame: int = Field(ge=0)


class TimelineFirstViewing(StudioContract):
    card_id: UUID4
    source: Literal["viewer", "editor_audit"]
    expectation: str = Field(max_length=1000)
    discovery_frame: int | None = Field(default=None, ge=0)
    emphasis_heard: str = Field(default="", max_length=500)
    audience_familiarity: Literal["unfamiliar", "familiar", "unknown"] = "unknown"


class TimelineObservationRequest(StudioContract):
    revision: int = Field(ge=1)
    start_frame: int = Field(ge=0)
    end_frame: int = Field(gt=0)
    reviewer: str = Field(min_length=1, max_length=64)
    topic: str = Field(max_length=2000)
    change: str = Field(max_length=2000)
    proof: str = Field(max_length=2000)
    understood: bool | None = None
    recognized_proof: bool | None = None
    voice_notes: str = Field(default="", max_length=2000)
    sound_notes: str = Field(default="", max_length=2000)
    render_job_id: str | None = Field(default=None, min_length=1, max_length=120)
    sync_measurements: list[TimelineSyncMeasurement] = Field(default_factory=list, max_length=32)
    first_viewing: TimelineFirstViewing | None = None


PROVIDER = "ffmpeg.timeline-v1"
JOB_TYPE = "timeline_render"
