"""Selection of a color-key plate for an editable, time-aligned surface."""

from typing import Literal

from pydantic import Field, model_validator

from .contracts import StudioContract
from .layered_scene import Unit


class SurfaceTrackRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    source_asset_id: str = Field(min_length=1, max_length=120)
    start_frame: int = Field(default=0, ge=0, le=108_000)
    duration_frames: int = Field(ge=2, le=180)
    key_color: Literal["green", "blue"] = "green"
    search_area: tuple[Unit, Unit, Unit, Unit] = (0, 0, 1, 1)
    padding: float = Field(default=.14, ge=0, le=.25, allow_inf_nan=False)
    edge_expand: int = Field(default=1, ge=0, le=2)

    @model_validator(mode="after")
    def valid_area(self):
        x, y, width, height = self.search_area
        if min(width, height) <= 0 or x+width > 1.000001 or y+height > 1.000001:
            raise ValueError("scene_surface_search_area_invalid")
        return self
