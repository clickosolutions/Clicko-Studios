"""Editable visual compositions for the programmatic scene worker."""

from typing import Annotated, Any, Literal

from pydantic import Field, FiniteFloat, StringConstraints, model_validator

from .contracts import StudioContract

Identifier = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")]
Property = Literal["x", "y", "scale", "rotation", "opacity", "zoom", "pathProgress"]
PROPERTIES = {"x": (-4096, 4096), "y": (-4096, 4096), "scale": (.05, 8),
              "rotation": (-360, 360), "opacity": (0, 1), "zoom": (.25, 4), "pathProgress": (0, 1)}


Unit = Annotated[FiniteFloat, Field(ge=0, le=1)]
PlaneCoordinate = Annotated[FiniteFloat, Field(ge=-1, le=2)]
Point = tuple[PlaneCoordinate, PlaneCoordinate]


class SurfaceKey(StudioContract):
    frame: int = Field(ge=0, le=18_000)
    corners: tuple[Point, Point, Point, Point]


def valid_surface_segment(first, second):
    """The four oriented edges must remain convex throughout linear interpolation."""
    def edges(points):
        return [(b[0]-a[0], b[1]-a[1]) for a, b in zip(points, (*points[1:], points[0]))]

    def cross(a, b):
        return a[0]*b[1]-a[1]*b[0]

    start, end = edges(first), edges(second)
    for index, a in enumerate(start):
        next_index = (index+1) % 4
        b = start[next_index]
        finish_a, finish_b = end[index], end[next_index]
        c0 = cross(a, b)
        c_end = cross(finish_a, finish_b)
        if min(c0, c_end) <= .00001:
            return False
        da = (finish_a[0]-a[0], finish_a[1]-a[1])
        db = (finish_b[0]-b[0], finish_b[1]-b[1])
        c1 = cross(a, db)+cross(da, b)
        c2 = cross(da, db)
        if c2 > 0:
            minimum = -c1/(2*c2)
            if 0 < minimum < 1 and c0+c1*minimum+c2*minimum**2 <= .00001:
                return False
    return True


class SceneCurveKey(StudioContract):
    property: Property
    frame: int = Field(ge=0, le=18_000)
    value: FiniteFloat
    easing: Literal["linear", "ease-in-out", "ease-out"] = "linear"

    bezier: tuple[Unit, FiniteFloat, Unit, FiniteFloat] | None = Field(
        default=None, exclude_if=lambda value: value is None,
    )

    @model_validator(mode="after")
    def bounds(self):
        low, high = PROPERTIES[self.property]
        if not low <= self.value <= high:
            raise ValueError("scene_composition_curve_out_of_bounds")
        if self.bezier and (self.easing != "linear" or any(not -2 <= y <= 3 for y in self.bezier[1::2])):
            raise ValueError("scene_composition_invalid_bezier")
        return self


def validate_keys(keys, allowed):
    seen = set()
    for item in keys:
        key = (item.property, item.frame)
        if key in seen or item.property not in allowed:
            raise ValueError("scene_composition_invalid_curve")
        seen.add(key)


class SceneCamera(StudioContract):
    x: FiniteFloat = Field(default=0, ge=-4096, le=4096)
    y: FiniteFloat = Field(default=0, ge=-4096, le=4096)
    zoom: FiniteFloat = Field(default=1, ge=.25, le=4)
    keyframes: list[SceneCurveKey] = Field(default_factory=list, max_length=120)

    @model_validator(mode="after")
    def curves(self):
        validate_keys(self.keyframes, {"x", "y", "zoom"})
        return self


class SceneVisualLayer(StudioContract):
    id: Identifier
    label: str = Field(min_length=1, max_length=100)
    kind: Literal["image", "rect", "ellipse", "ring", "text", "light", "group", "path"]
    x: FiniteFloat = Field(default=0, ge=-4096, le=4096)
    y: FiniteFloat = Field(default=0, ge=-4096, le=4096)
    width: int = Field(ge=1, le=1920)
    height: int = Field(ge=1, le=1920)
    start_frame: int = Field(default=0, ge=0, lt=18_000)
    end_frame: int | None = Field(default=None, gt=0, le=18_000)
    scale: FiniteFloat = Field(default=1, ge=.05, le=8)
    opacity: FiniteFloat = Field(default=1, ge=0, le=1)
    rotation: FiniteFloat = Field(default=0, ge=-360, le=360)
    depth: FiniteFloat = Field(default=0, ge=-.6, le=1.6)
    screen_space: bool = False
    parent_id: Identifier | None = Field(default=None, exclude_if=lambda value: value is None)
    surface_keys: list[SurfaceKey] = Field(default_factory=list, max_length=600, exclude_if=lambda value: not value)
    mask_layer_id: Identifier | None = Field(default=None, exclude_if=lambda value: value is None)
    mask_only: bool = Field(default=False, exclude_if=lambda value: not value)
    pivot: tuple[Unit, Unit] = Field(default=(.5, .5), exclude_if=lambda value: value == (.5, .5))
    path: list[tuple[Unit, Unit]] = Field(default_factory=list, max_length=128, exclude_if=lambda value: not value)
    path_progress: Unit = Field(default=1, exclude_if=lambda value: value == 1)
    color: Color = "#ffffff"
    text: str | None = Field(default=None, min_length=1, max_length=240)
    font_size: int = Field(default=40, ge=8, le=256)
    font_weight: Literal["regular", "bold"] = "bold"
    asset_id: str | None = Field(default=None, min_length=1, max_length=128)
    shape: Literal["square", "rounded", "ellipse"] = "square"
    radius: int = Field(default=18, ge=0, le=512)
    stroke_width: int = Field(default=3, ge=1, le=96)
    blur: int = Field(default=0, ge=0, le=120)
    keyframes: list[SceneCurveKey] = Field(default_factory=list, max_length=120)

    @model_validator(mode="after")
    def check_content(self):
        if (self.kind == "image") != (self.asset_id is not None):
            raise ValueError("scene_composition_image_asset_required")
        if (self.kind == "text") != (self.text is not None):
            raise ValueError("scene_composition_text_required")
        if self.end_frame is not None and self.end_frame <= self.start_frame:
            raise ValueError("scene_composition_empty_layer")
        if (self.kind == "path" and len(self.path) < 2) or (self.kind != "path" and self.path):
            raise ValueError("scene_composition_invalid_path")
        if self.kind == "group" and (self.mask_layer_id or self.mask_only):
            raise ValueError("scene_composition_group_mask_requires_layer")
        properties = {"x", "y", "scale", "rotation", "opacity"}
        if self.surface_keys:
            if (self.kind != "group" or self.parent_id or self.x or self.y or self.depth or self.rotation
                    or self.scale != 1 or self.pivot != (.5, .5)):
                raise ValueError("scene_composition_surface_requires_root_group")
            ordered = sorted(self.surface_keys, key=lambda key: key.frame)
            if any(a.frame >= b.frame for a, b in zip(ordered, ordered[1:])):
                raise ValueError("scene_composition_surface_duplicate_frame")
            segments = zip(ordered, ordered[1:]) if len(ordered) > 1 else [(ordered[0], ordered[0])]
            if not all(valid_surface_segment(a.corners, b.corners) for a, b in segments):
                raise ValueError("scene_composition_surface_invalid_geometry")
            properties = {"opacity"}
        if self.kind == "path":
            properties.add("pathProgress")
        validate_keys(self.keyframes, properties)
        return self


class LayeredScene(StudioContract):
    duration_frames: int = Field(ge=1, le=18_000)
    camera: SceneCamera = Field(default_factory=SceneCamera)
    background: Color = "#101327"
    transparent: bool = Field(default=False, exclude_if=lambda value: not value)
    layers: list[SceneVisualLayer] = Field(min_length=1, max_length=32)

    @model_validator(mode="after")
    def check_layers(self):
        if len({layer.id for layer in self.layers}) != len(self.layers) or any(layer.id == "camera" for layer in self.layers):
            raise ValueError("scene_composition_duplicate_layer")
        if len({layer.asset_id for layer in self.layers if layer.asset_id}) > 4:
            raise ValueError("scene_composition_source_limit")
        if sum(layer.width * layer.height for layer in self.layers) > 12_000_000:
            raise ValueError("scene_composition_artwork_size_limit")
        if any(layer.start_frame >= self.duration_frames or (layer.end_frame or 0) > self.duration_frames
               for layer in self.layers):
            raise ValueError("scene_composition_layer_outside_scene")
        if any(key.frame > self.duration_frames for node in (self.camera, *self.layers) for key in node.keyframes):
            raise ValueError("scene_composition_key_outside_scene")
        if any(key.frame > self.duration_frames for layer in self.layers for key in layer.surface_keys):
            raise ValueError("scene_composition_key_outside_scene")
        by_id = {layer.id: layer for layer in self.layers}
        for layer in self.layers:
            if layer.parent_id and (layer.parent_id not in by_id or by_id[layer.parent_id].kind != "group"):
                raise ValueError("scene_composition_invalid_parent")
            if layer.mask_layer_id and (layer.mask_layer_id not in by_id or by_id[layer.mask_layer_id].kind == "group"):
                raise ValueError("scene_composition_invalid_matte")

        checked = set()

        def visit(layer_id, ancestors):
            if layer_id in ancestors:
                raise ValueError("scene_composition_dependency_cycle")
            if layer_id in checked:
                return
            node = by_id[layer_id]
            for dependency in (node.parent_id, node.mask_layer_id):
                if dependency:
                    visit(dependency, ancestors | {layer_id})
            checked.add(layer_id)

        for layer in self.layers:
            visit(layer.id, set())

        def plane(layer):
            while layer.parent_id:
                layer = by_id[layer.parent_id]
            return layer.id if layer.surface_keys else None

        for layer in self.layers:
            if layer.mask_layer_id and plane(layer) != plane(by_id[layer.mask_layer_id]):
                raise ValueError("scene_composition_surface_matte_outside_group")
        return self


class SceneLayerChange(StudioContract):
    target: Identifier
    values: dict[str, Any] = Field(min_length=1, max_length=25)


class SaveLayeredScene(StudioContract):
    expected_revision: int = Field(ge=1)
    base_composition_revision_id: str | None = Field(default=None, max_length=36)
    composition: LayeredScene | None = None
    changes: list[SceneLayerChange] | None = Field(default=None, min_length=1, max_length=32)

    @model_validator(mode="after")
    def one_edit(self):
        if (self.composition is None) == (self.changes is None):
            raise ValueError("scene_composition_single_edit_required")
        if self.changes and not self.base_composition_revision_id:
            raise ValueError("scene_composition_base_required")
        if self.changes and len({change.target for change in self.changes}) != len(self.changes):
            raise ValueError("scene_composition_duplicate_edit")
        return self


class RenderLayeredScene(StudioContract):
    expected_revision: int = Field(ge=1)
    composition_revision_id: str = Field(min_length=1, max_length=36)
    start_frame: int = Field(ge=0, lt=18_000)
    end_frame: int = Field(gt=0, le=18_000)
    hidden_layers: list[Identifier] = Field(default_factory=list, max_length=32)

    @model_validator(mode="after")
    def short_window(self):
        if not 0 < self.end_frame - self.start_frame <= 300:
            raise ValueError("scene_composition_invalid_window")
        return self
