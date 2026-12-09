"""Contracts for external work returned to an existing scene in the cut."""

from typing import Literal

from pydantic import Field, model_validator

from .contracts import StudioContract
from .professional_editing import Identifier

Tool = Literal["blender", "cavalry", "resolve", "capture", "other"]


class SceneExchangeTarget(StudioContract):
    track_id: Identifier
    item_id: Identifier
    source_start_frame: int = Field(default=0, ge=0, le=108_000)
    alpha: bool = False


class SceneExchangeRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    tool: Tool
    tool_version: str = Field(default="", max_length=100)
    label: str = Field(min_length=1, max_length=120)
    decision: str = Field(default="", max_length=1000)
    parent_exchange_id: Identifier | None = None
    targets: list[SceneExchangeTarget] = Field(default_factory=list, max_length=8)
    source_asset_ids: list[Identifier] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def distinct_targets(self):
        if not self.targets and self.tool != "blender":
            raise ValueError("scene_exchange_targets_required")
        if len({(item.track_id, item.item_id) for item in self.targets}) != len(self.targets):
            raise ValueError("scene_exchange_duplicate_target")
        return self


class BlenderExchangeRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    previous_exchange_id: Identifier
    label: str = Field(min_length=1, max_length=120)
    decision: str = Field(default="", max_length=1000)
    target: SceneExchangeTarget
    blender_start_frame: int = Field(default=1, ge=0, le=108_000)
    render_frames: int = Field(ge=1, le=180)
    samples: int = Field(default=12, ge=1, le=64)
