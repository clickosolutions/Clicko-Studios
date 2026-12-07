"""Cuts and a finished audio mix passed by the director to the assembler."""

from typing import Literal

from pydantic import Field, model_validator

from .contracts import StudioContract

FPS = 30
LOUDNESS_PROFILES = {"social": (-16, -1.0), "youtube": (-14, -1.0), "broadcast": (-23, -1.0)}
TRANSITIONS = {"dissolve": "fade", "dip_to_black": "fadeblack"}


class AssemblyTransition(StudioContract):
    kind: Literal["dissolve", "dip_to_black"]
    duration_frames: int = Field(ge=2, le=90)


class AssemblyCaption(StudioContract):
    start_frame: int = Field(ge=0, lt=18_000)
    end_frame: int = Field(ge=1, le=18_000)
    text: str = Field(min_length=1, max_length=180)


class AssemblyClip(StudioContract):
    asset_id: str = Field(min_length=1, max_length=128)
    start_frame: int = Field(default=0, ge=0, le=324_000)
    duration_frames: int = Field(gt=0, le=18_000)
    fit: Literal["contain", "cover"] = "contain"
    transition: AssemblyTransition | None = None


class VideoAssembly(StudioContract):
    aspect: Literal["9:16", "16:9", "1:1"] = "9:16"
    clips: list[AssemblyClip] = Field(min_length=1, max_length=100)
    audio_asset_id: str | None = Field(default=None, min_length=1, max_length=128)
    commercial_audio: bool = False
    loudness_profile: Literal["social", "youtube", "broadcast"] | None = None
    captions: list[AssemblyCaption] = Field(default_factory=list, max_length=500)
    caption_position: Literal["lower", "upper"] = "lower"
    caption_font_asset_id: str | None = Field(default=None, min_length=1, max_length=128)

    @property
    def duration_frames(self):
        return sum(clip.duration_frames - self.overlap(index) for index, clip in enumerate(self.clips))

    def overlap(self, index):
        transition = self.clips[index].transition
        return transition.duration_frames if transition else 0

    def clip_ranges(self):
        end = 0
        for index, clip in enumerate(self.clips):
            start = end - self.overlap(index)
            end = start + clip.duration_frames
            yield start, end

    @property
    def asset_ids(self):
        return {clip.asset_id for clip in self.clips} | {
            identifier for identifier in (self.audio_asset_id, self.caption_font_asset_id) if identifier
        }

    @model_validator(mode="after")
    def check_duration(self):
        if sum(clip.duration_frames for clip in self.clips) > 18_000:
            raise ValueError("moneyprinterturbo_duration_limit")
        if self.clips[0].transition:
            raise ValueError("assembly_first_clip_transition")
        for index, clip in enumerate(self.clips):
            outgoing = self.overlap(index + 1) if index + 1 < len(self.clips) else 0
            if self.overlap(index) + outgoing >= clip.duration_frames:
                raise ValueError("assembly_transition_overlaps_clip")
        if self.loudness_profile and not self.audio_asset_id:
            raise ValueError("assembly_loudness_requires_audio")
        if self.caption_font_asset_id and not self.captions:
            raise ValueError("assembly_caption_font_requires_captions")
        end = 0
        for caption in self.captions:
            if (not caption.text.strip() or caption.start_frame < end
                    or not caption.start_frame < caption.end_frame <= self.duration_frames):
                raise ValueError("assembly_caption_range_invalid")
            end = caption.end_frame
        return self


def finishing_options(accent):
    return {
        "brandAccent": accent,
        "transitions": list(TRANSITIONS),
        "loudnessProfiles": {name: {"integratedLufs": lufs, "maxTruePeakDbtp": peak}
                             for name, (lufs, peak) in LOUDNESS_PROFILES.items()},
        "captionPositions": ["lower", "upper"],
    }


class AssemblyRenderRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    assembly: VideoAssembly
