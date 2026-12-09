"""Trusted Pillow renderer. Its source is staged by Clicko into the scene worker."""

import json
import os
from math import ceil, cos, floor, hypot, radians, sin
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

WIDTH, HEIGHT = 540, 960
FONTS = Path("/usr/share/fonts/truetype/dejavu")
MOTION = ("x", "y", "scale", "rotation", "opacity", "zoom", "pathProgress")


def bezier_progress(progress, controls):
    x1, y1, x2, y2 = controls

    def component(t, a, b):
        return 3 * (1-t)**2 * t * a + 3 * (1-t) * t*t * b + t**3

    left, right = 0.0, 1.0
    for _ in range(24):
        middle = (left+right)/2
        if component(middle, x1, x2) < progress:
            left = middle
        else:
            right = middle
    return component((left+right)/2, y1, y2)


def values_at(node, frame):
    values = {name: node[name] for name in MOTION if name in node}
    curves = {}
    for key in node.get("keyframes", []):
        curves.setdefault(key["property"], []).append(key)
    for name, keys in curves.items():
        first = keys[0]
        if frame <= first["frame"]:
            values[name] = first["value"]
            continue
        for left, right in zip(keys, keys[1:]):
            if frame <= right["frame"]:
                t = (frame-left["frame"]) / (right["frame"]-left["frame"])
                if right.get("bezier"):
                    t = bezier_progress(t, right["bezier"])
                elif right["easing"] == "ease-in-out":
                    t = t*t*(3-2*t)
                elif right["easing"] == "ease-out":
                    t = 1-(1-t)**3
                values[name] = left["value"] + (right["value"]-left["value"])*t
                break
        else:
            values[name] = keys[-1]["value"]
    return values


@lru_cache(maxsize=12)
def source(index):
    with Image.open(f"/source/material-{index}") as original:
        return original.convert("RGBA")


def font_path(bold):
    if not FONTS.is_dir() and os.name == "nt":
        path = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / ("arialbd.ttf" if bold else "arial.ttf")
        return path
    suffix = "-Bold" if bold else ""
    return FONTS / f"DejaVuSans{suffix}.ttf"


@lru_cache(maxsize=32)
def font(size, bold):
    return ImageFont.truetype(str(font_path(bold)), size)


def shape(draw, box, kind, radius, **colors):
    if kind == "ellipse":
        draw.ellipse(box, **colors)
    elif kind == "rounded":
        draw.rounded_rectangle(box, radius=radius, **colors)
    else:
        draw.rectangle(box, **colors)


def path_points(points, progress, w, h):
    points = [(x*(w-1), y*(h-1)) for x, y in points]
    steps = [(a, b, hypot(b[0]-a[0], b[1]-a[1])) for a, b in zip(points, points[1:])]
    remaining = sum(length for _, _, length in steps) * progress
    result = [points[0]]
    for a, b, length in steps:
        if remaining < length:
            if remaining > 0:
                t = remaining/length
                result.append((a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])))
            break
        result.append(b)
        remaining -= length
    return result


@lru_cache(maxsize=12)
def artwork(key):
    layer = json.loads(key)
    w, h = layer["width"], layer["height"]
    plate = Image.new("RGBA", (w, h))
    draw = ImageDraw.Draw(plate)
    box = (0, 0, w-1, h-1)
    kind, color = layer["kind"], layer["color"]
    if kind == "image":
        if "sourcePath" in layer:
            with Image.open(layer["sourcePath"]) as original:
                if original.width * original.height > 3840 * 2160:
                    raise ValueError("scene_composition_image_resolution_limit")
                plate = original.convert("RGBA").resize((w, h), Image.Resampling.LANCZOS)
        else:
            plate = source(layer["sourceIndex"]).resize((w, h), Image.Resampling.LANCZOS)
        if layer["shape"] != "square":
            mask = Image.new("L", (w, h))
            shape(ImageDraw.Draw(mask), box, layer["shape"], layer["radius"], fill=255)
            plate.putalpha(ImageChops.multiply(mask, plate.getchannel("A")))
    elif kind == "text":
        center = (w//2, h//2)
        size = layer["fontSize"]
        while True:
            face = font(size, layer["fontWeight"] == "bold")
            bounds = draw.multiline_textbbox(center, layer["text"], font=face, anchor="mm", align="center")
            if bounds[0] >= 2 and bounds[1] >= 2 and bounds[2] <= w-2 and bounds[3] <= h-2:
                break
            extent_x, extent_y = bounds[2]-bounds[0], bounds[3]-bounds[1]
            reduced = int(size * min((w-4)/max(1, extent_x), (h-4)/max(1, extent_y)))
            size = min(size-1, reduced)
            if size < 8:
                raise ValueError("scene_composition_text_does_not_fit")
        draw.multiline_text(center, layer["text"], fill=color, font=face, anchor="mm", align="center")
    elif kind == "path":
        points = path_points(layer["path"], layer["pathProgress"], w, h)
        if len(points) > 1:
            draw.line(points, fill=color, width=layer["strokeWidth"], joint="curve")
    elif kind == "ring":
        draw.ellipse(box, outline=color, width=layer["strokeWidth"])
    elif kind == "light":
        # Soft radial light. Cache by its actual artwork, independent of keyframes.
        radial = Image.radial_gradient("L").resize((w,h), Image.Resampling.BICUBIC)
        plate.paste(color, (0,0,w,h))
        plate.putalpha(radial.point(lambda value: round(255*(1-value/255)**3)))
    else:
        shape(draw, box, kind if kind == "ellipse" else layer["shape"], layer["radius"], fill=color)
    if layer["blur"]:
        plate = plate.filter(ImageFilter.GaussianBlur(layer["blur"]))
    return plate


def rotated(x, y, angle):
    t = radians(angle)
    return x*cos(t)+y*sin(t), -x*sin(t)+y*cos(t)


def surface_corners(keys, frame, width, height):
    before = keys[0]
    for after in keys[1:]:
        if frame <= after["frame"]:
            progress = max(0, (frame-before["frame"])/(after["frame"]-before["frame"]))
            return [
                ((a[0]+(b[0]-a[0])*progress)*width, (a[1]+(b[1]-a[1])*progress)*height)
                for a, b in zip(before["corners"], after["corners"])
            ]
        before = after
    return [(x*width, y*height) for x, y in before["corners"]]


def inverse_perspective(destination, source_size):
    """Solve output-to-input projective coordinates for Pillow."""
    w, h = source_size
    system = []
    for (x, y), (u, v) in zip(destination, ((0, 0), (w, 0), (w, h), (0, h))):
        system.append([x, y, 1, 0, 0, 0, -x*u, -y*u, u])
        system.append([0, 0, 0, x, y, 1, -x*v, -y*v, v])
    for column in range(8):
        pivot = max(range(column, 8), key=lambda row: abs(system[row][column]))
        divisor = system[pivot][column]
        if abs(divisor) < 1e-9:
            raise ValueError("scene_composition_surface_invalid_geometry")
        system[column], system[pivot] = system[pivot], system[column]
        row = [element/divisor for element in system[column]]
        system[column] = row
        for index, previous in enumerate(system):
            if index != column:
                weight = previous[column]
                system[index] = [element-weight*reference for element, reference in zip(previous, row)]
    return tuple(row[-1] for row in system)


def projected_group(group, children, frame, width, height):
    if group.get("hidden") or not group["startFrame"] <= frame < group["endFrame"]:
        return None
    opacity = min(1, max(0, values_at(group, frame)["opacity"]))
    if not opacity:
        return None
    corners = surface_corners(group["surfaceKeys"], frame, width, height)
    left = max(0, floor(min(x for x, _ in corners)))
    right = min(width, ceil(max(x for x, _ in corners)))
    top = max(0, floor(min(y for _, y in corners)))
    bottom = min(height, ceil(max(y for _, y in corners)))
    if right <= left or bottom <= top:
        return None
    distances = [hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(corners, (*corners[1:], corners[0]))]
    w, h = group["width"], group["height"]
    ppi = min(4096/max(w, h), max(1, distances[0]/w, distances[1]/h, distances[2]/w, distances[3]/h))
    root = {**group, "x": w/2, "y": h/2, "screenSpace": True, "opacity": 1, "keyframes": []}
    root.pop("surfaceKeys")
    subscene = {"transparent": True, "camera": {"x": 0, "y": 0, "zoom": 1}, "layers": [root, *children]}
    face = compose(subscene, frame, round(w*ppi), round(h*ppi), logical_size=(w, h))
    mapping = inverse_perspective([(x-left, y-top) for x, y in corners], face.size)
    plate = face.transform((right-left, bottom-top), Image.Transform.PERSPECTIVE, mapping,
                           resample=Image.Resampling.BICUBIC)
    if opacity < 1:
        plate.putalpha(plate.getchannel("A").point(lambda value: round(value*opacity)))
    return plate, left, top


def compose(spec, frame, width=WIDTH, height=HEIGHT, *, logical_size=(WIDTH, HEIGHT)):
    canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0) if spec.get("transparent") else spec["background"])
    camera = values_at(spec["camera"], frame)
    logical_width, logical_height = logical_size
    density = min(width/logical_width, height/logical_height)
    layers = {layer["id"]: layer for layer in spec["layers"]}

    @lru_cache(maxsize=None)
    def pose(identifier):
        layer = layers[identifier]
        v = values_at(layer, frame)
        x, y, size, rotation = v["x"], v["y"], max(.05, v["scale"]), v["rotation"]
        opacity = min(1, max(0, v["opacity"])) if layer["startFrame"] <= frame < layer["endFrame"] else 0
        if parent := layer.get("parentId"):
            px, py, scale, angle, parent_alpha = pose(parent)
            dx, dy = rotated(x*scale, y*scale, angle)
            x, y, size, rotation = px+dx, py+dy, size*scale, rotation+angle
            opacity *= parent_alpha
        elif not layer["screenSpace"]:
            perspective = camera["zoom"] / (1+layer["depth"]*.65)
            x = logical_width/2 + (x-logical_width/2-camera["x"])*perspective
            y = logical_height/2 + (y-logical_height/2-camera["y"])*perspective
            size *= perspective
        pivot_x, pivot_y = layer.get("pivot", (.5, .5))
        dx, dy = rotated((.5-pivot_x)*layer["width"]*size, (.5-pivot_y)*layer["height"]*size, rotation)
        return x+dx, y+dy, size, rotation, opacity

    @lru_cache(maxsize=None)
    def plate_at(identifier):
        layer = layers[identifier]
        x, y, size, rotation, opacity = pose(identifier)
        if opacity <= 0:
            return None
        style = {name: layer[name] for name in ("kind", "color", "width", "height", "shape", "radius",
                 "strokeWidth", "sourceIndex", "sourcePath", "fontSize", "fontWeight", "text", "blur", "path") if name in layer}
        scale = size*density
        for name in ("width", "height", "radius", "strokeWidth", "fontSize", "blur"):
            if name in style:
                style[name] = max(1 if style[name] else 0, round(style[name]*scale))
        if max(style["width"], style["height"]) > 4096:
            raise ValueError("scene_composition_scaled_layer_limit")
        if layer["kind"] == "path":
            style["pathProgress"] = min(1, max(0, values_at(layer, frame).get("pathProgress", 1)))
        plate = artwork(json.dumps(style, sort_keys=True))
        if rotation:
            plate = plate.rotate(rotation, resample=Image.Resampling.BICUBIC, expand=True)
        if opacity < 1:
            plate = plate.copy()
            plate.putalpha(plate.getchannel("A").point(lambda value: round(value*opacity)))
        left = round((x-logical_width/2)*density+width/2-plate.width/2)
        top = round((y-logical_height/2)*density+height/2-plate.height/2)
        if mask := layer.get("maskLayerId"):
            matte = plate_at(mask)
            if matte is None:
                return None
            stencil, mx, my = matte
            clipped = stencil.getchannel("A").crop((left-mx, top-my, left-mx+plate.width, top-my+plate.height))
            plate = plate.copy()
            plate.putalpha(ImageChops.multiply(plate.getchannel("A"), clipped))
        return plate, left, top

    surfaces = {key: [] for key, layer in layers.items() if layer.get("surfaceKeys")}
    projected = set()
    if surfaces:
        for identifier, node in layers.items():
            root = node
            while parent := root.get("parentId"):
                root = layers[parent]
            if root["id"] in surfaces and identifier != root["id"]:
                surfaces[root["id"]].append(node)
                projected.add(identifier)
    for identifier, layer in layers.items():
        if identifier in surfaces:
            asset = projected_group(layer, surfaces[identifier], frame, width, height)
        elif identifier not in projected and layer["kind"] != "group" and not layer.get("maskOnly") and not layer.get("hidden"):
            asset = plate_at(identifier)
        else:
            asset = None
        if asset:
            plate, left, top = asset
            canvas.alpha_composite(plate, (left, top))
    return canvas if spec.get("transparent") else canvas.convert("RGB")


def render(spec):
    output = Path(os.environ["SCENE_OUTPUT"])
    width = int(os.environ["SCENE_WIDTH"])
    height = int(os.environ["SCENE_HEIGHT"])
    first = int(os.environ.get("SCENE_START_FRAME", "0"))
    for index in range(int(os.environ["SCENE_FRAMES"])):
        compose(spec, first+index, width, height).save(output/f"{index:06d}.png", compress_level=1)
