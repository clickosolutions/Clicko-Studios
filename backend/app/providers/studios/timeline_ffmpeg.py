"""Clicko-authored compiler for canonical media timelines; no shell/user filters.

Preview and final output use this exact compiler. FFmpeg is an external process,
not copied source or a silent replacement for a native Craft project.
"""

from __future__ import annotations

import json
import math
import subprocess
from fractions import Fraction
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from ...config import get_settings
from ...domain.studios.timeline_editor import MotionKey, VisualMotion
from ...domain.studios.timeline_transitions import (
    active_transitions, check_coverage, source_step, video_duration, window,
)
from ...domain.studios.timeline_transitions import source_start as clip_source_start
from .ffmpeg_utility import FFmpegUtility
from .media_runtime import resolve_tool, wait_for_media_process

ROOT = Path(__file__).resolve().parents[4]
FILTERS = {
    "overlay",
    "scale",
    "pad",
    "trim",
    "atrim",
    "setpts",
    "asetpts",
    "amix",
    "fade",
    "afade",
    "volume",
    "atempo",
    "adelay",
    "geq",
    "rotate",
    "color",
    "format",
    "anullsrc",
    "alimiter",
    "aresample",
    "setsar",
    "fps",
    "colorchannelmixer",
    "crop", "split", "alphaextract", "alphamerge", "blend", "negate", "maskedmerge",
}


def tool(name):
    return resolve_tool(name)


def inspect_tool(executable, *args):
    return subprocess.run(
        [executable, "-hide_banner", *args],
        capture_output=True,
        text=True,
        timeout=15,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        check=True,
    ).stdout


@lru_cache(maxsize=8)
def _capability(ffmpeg, ffprobe):
    version = inspect_tool(ffmpeg, "-version")
    encoders = inspect_tool(ffmpeg, "-encoders")
    decoders = inspect_tool(ffmpeg, "-decoders")
    filters = inspect_tool(ffmpeg, "-filters")
    help_text = inspect_tool(ffmpeg, "-h", "full")
    missing = sorted(name for name in FILTERS if not any(line.split()[1:2] == [name] for line in filters.splitlines()))
    encoder = next((name for name in ["libopenh264", "libx264"] if name in encoders), None)
    if not encoder or " aac " not in encoders or missing:
        raise ValueError("timeline_codec_or_filter_unavailable")
    probe_version = inspect_tool(ffprobe, "-version").splitlines()[0]
    return {
        "available": True,
        "provider": "ffmpeg.timeline-v1",
        "version": version.splitlines()[0],
        "probeVersion": probe_version,
        "encoder": encoder,
        "detailEncoder": "libx264" if "libx264" in encoders else encoder,
        "losslessComposition": " ffv1 " in encoders,
        "vp9Alpha": " libvpx-vp9 " in decoders,
        "gplEnabled": "--enable-gpl" in version,
        "license": "GPL"
        if "--enable-gpl" in version
        else "LGPL-3.0-or-later"
        if "--enable-version3" in version
        else "LGPL-2.1-or-later",
        "filters": sorted(FILTERS),
        "maxDurationSeconds": 600,
        "maxLayers": 32,
        "maxDimension": 1920,
        "maxFrameRate": 60,
        "filterScriptOption": "-filter_complex_script" if "-filter_complex_script" in help_text else "-/filter_complex",
    }


def capability():
    try:
        return _capability(tool("ffmpeg"), tool("ffprobe"))
    except (ValueError, OSError, subprocess.SubprocessError):
        return {"available": False, "provider": "ffmpeg.timeline-v1", "reason": "timeline_runtime_unavailable"}


def probe(path, cancelled=None):
    if cancelled is not None and cancelled():
        raise InterruptedError("media_cancelled")
    with subprocess.Popen(
        [
            tool("ffprobe"),
            "-v",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-show_streams",
            "-show_format",
            "-of",
            "json",
            str(path),
        ],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as process:
        stdout, _ = wait_for_media_process(process, cancelled or (lambda: False), 30)
    if process.returncode or len(stdout) > 1024 * 1024:
        raise ValueError("timeline_media_probe_failed")
    value = json.loads(stdout)
    duration = float(value.get("format", {}).get("duration", 0))
    if not math.isfinite(duration) or duration <= 0 or duration > 86400:
        raise ValueError("timeline_media_duration_invalid")
    if value["format"].get("format_name") not in {
        "mov,mp4,m4a,3gp,3g2,mj2",
        "matroska,webm",
        "wav",
        "mp3",
        "ogg",
        "flac",
        "aac",
    }:
        raise ValueError("timeline_media_container_unsupported")
    return value


def num(value):
    return format(float(value), ".8f").rstrip("0").rstrip(".") or "0"


def alpha_decoder(info):
    for stream in (info or {}).get("streams", []):
        tags = {key.lower(): value for key, value in (stream.get("tags") or {}).items()}
        if stream.get("codec_name") == "vp9" and str(tags.get("alpha_mode")) == "1":
            if not capability().get("vp9Alpha"):
                raise ValueError("timeline_vp9_alpha_decoder_unavailable")
            return "libvpx-vp9"
    return None


def curve(keys, property, default, fps, clock="t"):
    points = sorted((key.frame / fps, key.value, key.easing) for key in keys if key.property == property)
    if not points:
        return num(default)
    expression = num(points[-1][1])
    for (a, av, _), (b, bv, easing) in reversed(list(zip(points, points[1:], strict=False))):
        progress = f"(({clock}-{num(a)})/{num(b - a)})"
        if easing == "ease-in-out":
            progress = f"({progress}*{progress}*(3-2*{progress}))"
        elif easing == "ease-out":
            progress = f"(1-pow(1-{progress},3))"
        segment = f"{num(av)}+({num(bv - av)})*{progress}"
        expression = f"if(lt({clock},{num(b)}),{segment},{expression})"
    return f"if(lt({clock},{num(points[0][0])}),{num(points[0][1])},{expression})"


def title_png(cue, width, height, destination):
    # User text is rasterized, never interpolated into a filter/shell expression.
    font_paths = (
        [Path("C:/Windows/Fonts/segoeuib.ttf"), Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")]
        if cue.style.font_family == "system"
        else [
            Path("/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"),
            Path("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
            Path("C:/Windows/Fonts/arialbd.ttf"),
        ]
    )
    font_path = next((p for p in font_paths if p.is_file()), None)
    if font_path is None:
        raise ValueError("timeline_title_font_unavailable")
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(str(font_path), cue.style.font_size)
    words = cue.text.split()
    lines, line = [], ""
    for word in words:
        candidate = (line + " " + word).strip()
        if draw.textbbox((0, 0), candidate, font=font)[2] > width * 0.86:
            if not line:
                raise ValueError("timeline_title_does_not_fit")
            lines.append(line)
            line = word
        else:
            line = candidate
    if line:
        lines.append(line)
    if (
        not lines
        or len(lines) > cue.style.max_lines
        or any(draw.textbbox((0, 0), text, font=font)[2] > width * 0.86 for text in lines)
    ):
        raise ValueError("timeline_title_does_not_fit")
    step = cue.style.font_size * 1.3
    y = height * 0.8 - len(lines) * step / 2
    motion = VisualMotion.model_validate(cue.motion)
    if motion.background_color:
        from PIL import ImageColor

        text_width = max(draw.textbbox((0, 0), text, font=font)[2] for text in lines)
        draw.rounded_rectangle(
            (
                max(0, (width - text_width) / 2 - 12),
                max(0, y - 8),
                min(width, (width + text_width) / 2 + 12),
                min(height, y + len(lines) * step + 8),
            ),
            radius=8,
            fill=(*ImageColor.getrgb(motion.background_color), 210),
        )
    for text in lines:
        draw.text(
            (width / 2, y),
            text,
            font=font,
            anchor="mt",
            fill=cue.style.color,
            stroke_width=cue.style.outline_width,
            stroke_fill=cue.style.outline_color,
        )
        y += step
    image.save(destination)


def preview_dimensions(width, height):
    scale = min(1, 960 / max(width, height))
    return round(width * scale / 2) * 2, round(height * scale / 2) * 2


def overlaps(interval, start, end):
    return interval.start_frame < end and interval.start_frame + interval.duration_frames > start


def write_reveal_strip(path, transition, width, height):
    """Write one grayscale row or column per frame for the native compositor."""
    mask = transition.mask
    horizontal = mask.direction in {"left_to_right", "right_to_left"}
    direction_length = width if horizontal else height
    coordinates = [(i + .5) / direction_length for i in range(direction_length)]
    if mask.direction in {"right_to_left", "bottom_to_top"}:
        coordinates.reverse()
    last = transition.before_frames + transition.after_frames - 1

    def progress(frame):
        value = frame / last
        if transition.easing == "ease-in-out":
            return value**2 * (3 - 2 * value)
        return value

    cut_progress = progress(transition.before_frames)
    feather = mask.feather
    anchor = (mask.edge_at_cut + feather / 2) / (1 + feather)
    bias = anchor * (1 - cut_progress) / ((1 - anchor) * cut_progress)
    # Bias the progress continuously so its midpoint stays editable without
    # stopping or restarting the edge at the cut.
    with path.open("wb") as strips:
        for frame in range(last + 1):
            value = progress(frame)
            position = bias * value / (1 + (bias - 1) * value)
            if feather:
                edge = (1 + feather) * position - feather / 2
                strip = bytes(round(255 * min(1, max(0, (edge - pixel) / feather + .5)))
                              for pixel in coordinates)
            else:
                strip = bytes(255 if pixel < position else 0 for pixel in coordinates)
            strips.write(strip)
    return f"{width}x1" if horizontal else f"1x{height}"


def write_radial_reveal(path, transition, width, height):
    """Rasterize the moving iris once per frame instead of evaluating pixel expressions."""
    mask = transition.mask
    start, end = mask.center, mask.center_end or mask.center
    last = transition.before_frames + transition.after_frames - 1

    def easing(value):
        return value*value*(3-2*value) if transition.easing == "ease-in-out" else value

    at_cut = easing(transition.before_frames/last)
    bias = mask.edge_at_cut*(1-at_cut)/((1-mask.edge_at_cut)*at_cut)
    with path.open("wb") as frames:
        for frame in range(last+1):
            plate = Image.new("L", (width, height), 255 if frame == last else 0)
            if 0 < frame < last:
                t = easing(frame/last)
                x = (start[0] + (end[0]-start[0])*t)*width
                y = (start[1] + (end[1]-start[1])*t)*height
                fill = bias*t/(1+(bias-1)*t)
                radius = math.hypot(max(x, width-x), max(y, height-y))*fill
                ImageDraw.Draw(plate).ellipse((x-radius, y-radius, x+radius, y+radius), fill=255)
                if mask.feather:
                    plate = plate.filter(ImageFilter.GaussianBlur(mask.feather*min(width, height)/4))
            frames.write(plate.tobytes())
    return f"{width}x{height}"


def preview_references(contract, preview):
    from ...domain.studios.local_composition import validate_composition

    if contract.composition.pages[0].layers:
        sources = validate_composition(contract.composition, contract.content_type)
    else:
        sources = set()
    timeline = contract.composition.media_timeline
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    before_audio = max(0, preview.start_frame - math.ceil(fps))
    visual_tracks = set()
    for track in timeline.tracks:
        for item in getattr(track, "clips", []):
            if not item.enabled:
                continue
            if track.kind != "audio" and overlaps(item.timeline, preview.start_frame, preview.end_frame):
                visual_tracks.add(track.id)
                sources.add(item.asset_id)
            elif overlaps(item.timeline, before_audio, preview.end_frame) and not getattr(track, "muted", False):
                motion = VisualMotion.model_validate(item.transform)
                if track.kind == "audio" or motion.original_audio_enabled:
                    sources.add(item.asset_id)
    sources.update(track.artifact_asset_id for track in timeline.tracks
                   if track.kind == "mask" and track.target_track_id in visual_tracks)
    for _, pair in active_transitions(timeline, preview.start_frame, preview.end_frame):
        sources.update((pair.left.asset_id, pair.right.asset_id))
    return sources


def preview_signature(timeline, preview, references, compositions=None):
    """Represent only the portions of the compiled timeline that can affect this preview."""
    def visual_state(item):
        state = item.model_dump(mode="json", by_alias=True)
        if compositions and item.id in compositions:
            state["assetId"] = compositions[item.id]
            state.pop("compositionRevisionId", None)
        return state

    rate = timeline.frame_rate
    before_audio = max(0, preview.start_frame - math.ceil(rate.numerator / rate.denominator))
    tracks = []
    visual = set()
    for track in timeline.tracks:
        if track.kind in {"marker", "mask"}:
            continue
        field = "cues" if track.kind == "caption" else "clips"
        selected = []
        for item in getattr(track, field):
            if not getattr(item, "enabled", True):
                continue
            visible = track.kind != "audio" and overlaps(item.timeline, preview.start_frame, preview.end_frame)
            audible = (getattr(item, "asset_id", None) in references and not getattr(track, "muted", False)
                       and overlaps(item.timeline, before_audio, preview.end_frame))
            if visible:
                visual.add(track.id)
            if visible or audible:
                selected.append(visual_state(item))
        if selected:
            tracks.append({"id": track.id, "kind": track.kind, "muted": getattr(track, "muted", False), field: selected})
    tracks.extend(track.model_dump(mode="json", by_alias=True) for track in timeline.tracks
                  if track.kind == "mask" and track.target_track_id in visual)
    signature = {"frameRate": rate.model_dump(mode="json", by_alias=True), "tracks": tracks}
    transitions = [
        {"transition": transition.model_dump(mode="json", by_alias=True),
         "left": visual_state(pair.left), "right": visual_state(pair.right)}
        for transition, pair in active_transitions(timeline, preview.start_frame, preview.end_frame)
    ]
    if transitions:
        signature["transitions"] = transitions
        if any(entry["transition"]["kind"] == "reveal" for entry in transitions):
            signature["revealRenderer"] = "mask-strip-radial-v2"
    return signature


def compile_plan(contract, paths, directory, media_info, *, preview=None, preview_audio=None,
                 preview_mute_assets=(), preview_mute_tracks=(), composition_inputs=None):
    timeline = contract.composition.media_timeline
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    rate_value = f"{timeline.frame_rate.numerator}/{timeline.frame_rate.denominator}"
    start_frame = preview.start_frame if preview else 0
    end_frame = preview.end_frame if preview else timeline.duration_frames
    duration = (end_frame - start_frame) / fps
    page = contract.composition.pages[0]
    width, height = page.width, page.height
    preview_size = preview_dimensions(width, height) if preview and preview.quality == "draft" else (width, height)
    if preview and preview.quality == "draft" and composition_inputs:
        # The composition has already been drawn at draft density. Keep the
        # graph there too, avoiding a full-size scale/composite/downscale cycle.
        width, height = preview_size
    density_x, density_y = width/page.width, height/page.height
    # The video base begins at the requested frame but retains absolute PTS for
    # overlays. Audio keeps a second of pre-roll for the shared limiter.
    base_clock = f",setpts=PTS+{start_frame}" if preview else ""
    audio_start_frame = max(0, start_frame - math.ceil(fps))
    args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-filter_complex_threads", "1"]
    filters = [
        f"color=c=0x{page.background[1:]}:s={width}x{height}:r={rate_value}:d={num(duration)}{base_clock},format=rgba[base]",
        f"anullsrc=r=48000:cl=stereo,atrim=duration={num((end_frame - audio_start_frame) / fps)}[silence]",
    ]
    current, audio, count = "base", ["silence"], 0
    composition_inputs = composition_inputs or {}

    def input_file(path, image=False, source_start=0, source_duration=None, raw_size=None, decoder=None):
        nonlocal count
        index = count
        count += 1
        args.extend(["-protocol_whitelist", "file,pipe"])
        if raw_size:
            args.extend(["-f", "rawvideo", "-pixel_format", "gray", "-video_size", raw_size, "-framerate", rate_value])
        elif not image:
            args.extend(["-ss", num(source_start)])
            if source_duration:
                args.extend(["-t", num(source_duration)])
        if image:
            args.extend(["-loop", "1", "-framerate", rate_value])
        if decoder:
            args.extend(["-c:v", decoder])
        args.extend(["-threads", "1", "-i", str(path)])
        return index

    def audio_clip(index, clip, track, index_name, motion):
        if getattr(track, "muted", False):
            return
        start, length = clip.timeline.start_frame / fps, clip.timeline.duration_frames / fps
        source_start = 0  # Each materialized input is already accurately seeked.
        rate = clip.playback_rate
        gain = getattr(clip, "gain_db", motion.gain_db)
        fade_in = getattr(clip, "fade_in_frames", motion.fade_in_frames) / fps
        fade_out = getattr(clip, "fade_out_frames", motion.fade_out_frames) / fps
        chain = (
            f"[{index}:a]atrim=start={num(source_start)}:duration={num(length * rate)},"
            f"asetpts=PTS-STARTPTS,atempo={num(rate)},aresample=48000,volume={num(gain)}dB"
        )
        if fade_in:
            chain += f",afade=t=in:d={num(fade_in)}"
        if fade_out:
            chain += f",afade=t=out:st={num(max(0, length - fade_out))}:d={num(fade_out)}"
        sample_origin = round(audio_start_frame * 48000 / fps)
        delay = round(start * 48000) - sample_origin
        if delay < 0:
            chain += f",atrim=start_sample={-delay},asetpts=PTS-STARTPTS"
        else:
            chain += f",adelay={delay}S:all=1"
        chain += f"[{index_name}]"
        filters.append(chain)
        audio.append(index_name)

    transitions_by_track = {}
    for transition, pair in active_transitions(timeline, start_frame, end_frame):
        transitions_by_track.setdefault(pair.track.id, []).append((transition, pair))

    def transition_source(clip, first, frames):
        step = source_step(timeline, clip)
        seconds = max(0, round(clip_source_start(clip) + step * (first - clip.timeline.start_frame))) / 1e6
        if clip.id in composition_inputs:
            path, first_frame = composition_inputs[clip.id]
            seconds = max(0, seconds - first_frame/fps)
        else:
            path = paths[clip.asset_id]
        index = input_file(path, source_start=seconds, source_duration=float(step * frames) / 1e6 + .075)
        filters.append(
            f"[{index}:v]setpts=(PTS-STARTPTS)/{num(clip.playback_rate)},fps={rate_value},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS,setsar=1,"
            f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x{page.background[1:]},format=gbrp[join{index}]"
        )
        return f"join{index}"

    def eased(value, transition):
        if transition.easing == "ease-in-out":
            return f"(pow({value},2)*(3-2*({value})))"
        return f"({value})"

    def transition_overlay(label, first, last, output_label):
        nonlocal current
        filters.append(f"[{label}]setpts=PTS+{first}[shift{output_label}]")
        filters.append(
            f"[{current}][shift{output_label}]overlay="
            f"enable='gte(n+{start_frame},{first})*lt(n+{start_frame},{last})':"
            f"eof_action=pass:repeatlast=0[{output_label}]"
        )
        current = output_label

    def render_transition(transition, pair):
        first, last = window(pair, transition)
        durations = {clip.asset_id: video_duration(media_info.get(clip.asset_id, {}))
                     for clip in (pair.left, pair.right)}
        check_coverage(timeline, pair, transition, durations)
        if transition.kind in {"dissolve", "reveal"}:
            frames = last - first
            left = transition_source(pair.left, first, frames)
            right = transition_source(pair.right, first, frames)
            if transition.kind == "reveal":
                mask = f"joinmatte{count}"
                if transition.mask.direction == "radial":
                    raw = directory / f"radial-{count}.gray"
                    size = write_radial_reveal(raw, transition, width, height)
                    sampling = "bilinear"
                else:
                    raw = directory / f"reveal-{count}.gray"
                    size = write_reveal_strip(raw, transition, width, height)
                    sampling = "neighbor"
                index = input_file(raw, raw_size=size)
                filters.append(f"[{index}:v]scale={width}:{height}:flags={sampling}:in_range=full:out_range=full,"
                               f"setsar=1,format=gbrp[{mask}]")
                blend = f"[{mask}]maskedmerge"
            else:
                mix = eased(f"min(1,T*{num(fps)}/{frames - 1})", transition)
                blend = f"blend=all_expr='A*(1-{mix})+B*{mix}':shortest=1"
            label = f"joinmix{count}"
            filters.append(f"[{left}][{right}]{blend}[{label}]")
            transition_overlay(label, first, last, f"joined{count}")
        else:
            for clip, start, stop, incoming in (
                (pair.left, first, pair.frame, False), (pair.right, pair.frame, last, True),
            ):
                length = stop - start
                source = transition_source(clip, start, length)
                progress = eased(f"min(1,(N+1)/{length})", transition)
                level = progress if incoming else f"(1-{progress})"
                label = f"joinblack{count}"
                channels = ":".join(f"{c}='{c}(X,Y)*{level}'" for c in "rgb")
                filters.append(f"[{source}]geq={channels}[{label}]")
                transition_overlay(label, start, stop, f"joined{count}")

    from ...domain.studios.local_composition import LocalLayerStyle
    from .local_composition import raster, text_layout

    # Canonical editable layers join the same compiler, after the media tracks.
    # They remain text/shapes/assets in the saved project, never flattened MP4s.
    local_items = []
    for layer in sorted(page.layers, key=lambda layer: layer.z_index):
        if not layer.visible:
            continue
        style = LocalLayerStyle.model_validate(layer.properties)
        interval = SimpleNamespace(start_frame=style.start_frame,
                                   duration_frames=style.duration_frames or timeline.duration_frames)
        if not overlaps(interval, start_frame, end_frame):
            continue
        path = directory / f"layer-{len(local_items)}.png"
        raster(layer, paths).save(path)
        local_items.append(SimpleNamespace(
            enabled=True, local_layer=layer, path=path,
            source=None, playback_rate=1, keyframes=[key.model_dump() for key in style.keyframes],
            timeline=interval,
            transform={"x": layer.x + layer.width / 2 - page.width / 2,
                       "y": layer.y + layer.height / 2 - page.height / 2,
                       "rotation": layer.rotation, "opacity": layer.opacity},
        ))
    tracks = [*timeline.tracks, SimpleNamespace(kind="local", clips=local_items)]
    masks = {t.target_track_id: t for t in timeline.tracks if t.kind == "mask"}
    for track in tracks:
        if track.kind in {"marker", "mask"}:
            continue
        items = track.cues if track.kind == "caption" else track.clips
        for item in items:
            if not getattr(item, "enabled", True):
                continue
            is_title = track.kind == "caption"
            is_local = track.kind == "local"
            motion = VisualMotion.model_validate(item.motion if is_title else item.transform)
            visible = track.kind != "audio" and overlaps(item.timeline, start_frame, end_frame)
            audible = (
                not is_title and not is_local
                and getattr(track, "id", None) not in preview_mute_tracks
                and item.asset_id not in preview_mute_assets
                and (track.kind == "audio" or motion.original_audio_enabled)
                and not getattr(track, "muted", False)
                and overlaps(item.timeline, audio_start_frame, end_frame)
                and any(stream["codec_type"] == "audio"
                        for stream in media_info.get(item.asset_id, {}).get("streams", []))
            )
            if not visible and not audible:
                continue
            keys = [MotionKey.model_validate(key) for key in item.keyframes]
            start, length = item.timeline.start_frame / fps, item.timeline.duration_frames / fps
            if is_local:
                path, image = item.path, True
            elif is_title:
                path = directory / f"title-{count}.png"
                title_png(item, page.width, page.height, path)
                image = True
            elif item.id in composition_inputs:
                path, first_frame = composition_inputs[item.id]
                image = False
            else:
                path = paths[item.asset_id]
                image = item.asset_id not in media_info
            source_start = 0 if is_title or not item.source else item.source.start_microseconds / 1e6
            rate = 1 if is_title else item.playback_rate
            prior = 0
            drawable = length
            input_start = source_start
            if not is_title and not is_local and item.id in composition_inputs:
                prior = max(0, start_frame - item.timeline.start_frame)
                stop = min(end_frame, item.timeline.start_frame + item.timeline.duration_frames)
                drawable = (stop - item.timeline.start_frame - prior) / fps
                input_start = max(0, source_start + (prior - first_frame) / fps)
            index = input_file(path, image, input_start, drawable * rate,
                               decoder=None if image else alpha_decoder(media_info.get(item.asset_id)))
            if audible:
                audio_clip(index, item, track, f"a{index}", motion)
            if not visible:
                continue
            mask = masks.get(getattr(track, "id", ""))
            prefix = (
                f"[{index}:v]trim=duration={num(drawable * rate)},"
                f"setpts=(PTS-STARTPTS)/{num(rate)},fps={rate_value},"
                f"setpts=PTS+{prior},setsar=1,format=rgba"
            )
            if mask:
                mask_image = mask.artifact_asset_id not in media_info
                mi = input_file(paths[mask.artifact_asset_id], mask_image, source_start + prior / fps, drawable * rate,
                                decoder=alpha_decoder(media_info.get(mask.artifact_asset_id)))
                if image:
                    with Image.open(path) as source_image:
                        sw, sh = source_image.size
                else:
                    stream = next(s for s in media_info[item.asset_id]["streams"] if s["codec_type"] == "video")
                    sw, sh = stream["width"], stream["height"]
                filters.append(prefix + f",split=2[raw{index}][alphaSrc{index}]")
                filters.append(f"[alphaSrc{index}]alphaextract[originalAlpha{index}]")
                matte = (
                    f"[{mi}:v]trim=duration={num(drawable * rate)},setpts=(PTS-STARTPTS)/{num(rate)},"
                    f"fps={rate_value},setpts=PTS+{prior},scale={sw}:{sh},setsar=1,format=rgba,"
                    + ("alphaextract" if mask.mode == "alpha" else "format=gray")
                    + (",negate" if mask.invert else "")
                )
                filters.append(matte + f"[matte{index}]")
                filters.append(f"[originalAlpha{index}][matte{index}]blend=all_expr='A*B/255':shortest=1[combinedAlpha{index}]")
                prefix = f"[raw{index}][combinedAlpha{index}]alphamerge=shortest=1"
            if motion.crop:
                cx = curve(keys, "cropX", motion.crop.x, fps)
                cy = curve(keys, "cropY", motion.crop.y, fps)
                prefix += (
                    f",crop=w='max(2,trunc(iw*{num(motion.crop.width)}/2)*2)':"
                    f"h='max(2,trunc(ih*{num(motion.crop.height)}/2)*2)':"
                    f"x='(iw-ow)*({cx})':y='(ih-oh)*({cy})'"
                )
            fit = (
                f"scale={max(2, round(item.local_layer.width*density_x))}:{max(2, round(item.local_layer.height*density_y))},"
                if is_local else
                f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black@0,"
            )
            chain = prefix + f",{fit}setsar=1,format=rgba"
            if motion.reveal_progress != 1 or any(k.property == "revealProgress" for k in keys):
                progress = curve(keys, "revealProgress", motion.reveal_progress, fps, "T")
                expression = {
                    "left": f"lt(X,W*({progress}))",
                    "right": f"gte(X,W*(1-({progress})))",
                    "top": f"lt(Y,H*({progress}))",
                    "bottom": f"gte(Y,H*(1-({progress})))",
                }[motion.reveal_direction]
                chain += f",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({expression})'"
            if is_local:
                style = LocalLayerStyle.model_validate(item.local_layer.properties)
                if style.text_reveal == "words":
                    # Mask in source coordinates before scale/rotation. Each word keeps
                    # its full-layout position; saved text remains a single editable layer.
                    _face, runs = text_layout(item.local_layer, style)
                    regions = [
                        f"gte(T,{num(i * style.word_stagger_frames / fps)})*"
                        f"between(X,{num(max(0, x - 1)*density_x)},{num((x + w + 1)*density_x)})*"
                        f"between(Y,{num(y*density_y)},{num((y + style.font_size * 1.3)*density_y)})"
                        for i, (_word, x, y, w) in enumerate(runs)
                    ]
                    mask = "min(1," + "+".join(regions) + ")"
                    chain += f",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({mask})'"
            # Alpha is independent of geometry. Apply it while dimensions are
            # stable: geq can crash on reinitialization after per-frame scaling.
            alpha = curve(keys, "opacity", motion.opacity, fps, "T")
            if keys and any(k.property == "opacity" for k in keys):
                chain += f",geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({alpha})'"
            elif motion.opacity != 1:
                chain += f",colorchannelmixer=aa={num(motion.opacity)}"
            scale = curve(keys, "scale", motion.scale, fps)
            chain += f",scale=w='max(2,trunc(iw*({scale})/2)*2)':h='max(2,trunc(ih*({scale})/2)*2)':eval=frame"
            if any(key.property == "rotation" for key in keys):
                angle = curve(keys, "rotation", motion.rotation, fps)
                chain += f",rotate='({angle})*PI/180':c=none:ow=hypot(iw\\,ih):oh=hypot(iw\\,ih)"
            elif motion.rotation:
                angle = num(motion.rotation * math.pi / 180)
                chain += f",rotate={angle}:c=none:ow=rotw({angle}):oh=roth({angle})"
            if motion.fade_in_frames:
                chain += f",fade=t=in:d={num(motion.fade_in_frames / fps)}:alpha=1"
            if motion.fade_out_frames:
                chain += (
                    f",fade=t=out:st={num(max(0, length - motion.fade_out_frames / fps))}:"
                    f"d={num(motion.fade_out_frames / fps)}:alpha=1"
                )
            filters.append(chain + f",setpts=PTS+{item.timeline.start_frame}[v{index}]")
            x = curve(keys, "x", 0 if is_local else motion.x, fps, f"(t-{num(start)})")
            y = curve(keys, "y", 0 if is_local else motion.y, fps, f"(t-{num(start)})")
            if is_local:
                x, y = f"{num(motion.x)}+({x})", f"{num(motion.y)}+({y})"
            filters.append(
                f"[{current}][v{index}]overlay=x='(W-w)/2+({x})*{num(density_x)}':y='(H-h)/2+({y})*{num(density_y)}':"
                f"enable='gte(n+{start_frame},{item.timeline.start_frame})"
                f"*lt(n+{start_frame},{item.timeline.start_frame + item.timeline.duration_frames})':"
                # Keep the final decoded frame through the enabled interval.
                # Source/frame-rate rounding can otherwise expose the canvas one
                # frame before a clip ends. The enable expression still ends it.
                f"eof_action=repeat:repeatlast=1[out{index}]"
            )
            current = f"out{index}"
        for transition, pair in transitions_by_track.get(getattr(track, "id", None), []):
            render_transition(transition, pair)
    cleanup = ""
    audio_cleanup = f"atrim=duration={num(duration)}"
    if preview:
        cleanup = f"trim=end_frame={end_frame - start_frame},setpts=PTS-STARTPTS,"
        if preview_size != (width, height):
            cleanup += f"scale={preview_size[0]}:{preview_size[1]},"
        start_sample = round(start_frame * 48000 / fps) - round(audio_start_frame * 48000 / fps)
        end_sample = round(end_frame * 48000 / fps) - round(audio_start_frame * 48000 / fps)
        audio_cleanup = f"atrim=start_sample={start_sample}:end_sample={end_sample},asetpts=PTS-STARTPTS"
        if preview_audio:
            index = input_file(preview_audio)
            filters.append(f"[{index}:a]aresample=48000,adelay={start_sample}S:all=1[previewmix]")
            audio.append("previewmix")
    motion_project = contract.composition.narrative.get("editingMode") == "motion"
    if motion_project:
        cleanup += ("scale=flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p,"
                    "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv")
    else:
        cleanup += "format=yuv420p"
    filters.append(f"[{current}]{cleanup}[video]")
    limiter = "alimiter=limit=0.95"
    if contract.composition.narrative.get("editingMode") == "motion":
        limiter += ":level=0:latency=1"
    filters.append(
        "".join(f"[{label}]" for label in audio)
        + f"amix=inputs={len(audio)}:duration=longest:normalize=0,{limiter},"
        f"{audio_cleanup}[audio]"
    )
    script = directory / "timeline.filter"
    script.write_text(";\n".join(filters), encoding="utf-8")
    caps = capability()
    detail = motion_project and (not preview or preview.quality == "detail")
    encoder = caps.get("detailEncoder", caps["encoder"]) if detail else caps["encoder"]
    if detail and encoder == "libx264":
        compression = ["-preset", "fast", "-crf", "17"]
    else:
        compression = ["-b:v", "12M" if detail else ("2M" if preview else "6M")]
    output = directory / "output.mp4"
    args.extend(
        [
            capability()["filterScriptOption"],
            str(script),
            "-map",
            "[video]",
            "-map",
            "[audio]",
            "-t",
            num(duration),
            "-r",
            rate_value,
            "-c:v",
            encoder,
            *compression,
            "-pix_fmt",
            "yuv420p",
            "-threads",
            "2",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "-map_metadata",
            "-1",
            str(output),
        ]
    )
    return args, output


def review_motion(path, preview, fps, cancelled):
    """Report low-change windows as review cues, independent of action or quality."""
    process = subprocess.Popen([
        tool("ffmpeg"), "-nostdin", "-v", "error", "-threads", "1", "-i", str(path),
        "-an", "-vf", "fps=6,scale=48:84:flags=area,format=gray", "-threads", "1", "-f", "rawvideo", "-",
    ], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    raw, _ = wait_for_media_process(process, cancelled, 20)
    if process.returncode:
        return {"status": "unavailable"}
    pixels = 48 * 84
    start = None
    spans = []
    pairs = len(raw) // pixels - 1
    for index in range(1, pairs + 2):
        quiet = False
        if index <= pairs:
            previous = raw[(index-1)*pixels:index*pixels]
            current = raw[index*pixels:(index+1)*pixels]
            quiet = sum(abs(a-b) >= 18 for a, b in zip(previous, current)) < pixels * .01
        if quiet and start is None:
            start = index - 1
        if not quiet and start is not None:
            if index - 1 - start >= 6:
                spans.append({"startFrame": preview.start_frame + round(start*fps/6),
                              "endFrame": min(preview.end_frame, preview.start_frame + round((index-1)*fps/6))})
            start = None
    return {"status": "sampled", "samplesPerSecond": 6, "lowChangeWindows": spans,
            "interpretation": "review_against_action_and_reading_time"}


def render(contract, paths, directory, media_info, cancelled, *, preview=None, preview_audio=None,
           preview_mute_assets=(), preview_mute_tracks=(), composition_inputs=None):
    if not capability()["available"]:
        raise ValueError("timeline_runtime_unavailable")
    args, output = compile_plan(
        contract, paths, directory, media_info, preview=preview, preview_audio=preview_audio,
        preview_mute_assets=preview_mute_assets,
        preview_mute_tracks=preview_mute_tracks,
        composition_inputs=composition_inputs,
    )
    FFmpegUtility(tool("ffmpeg"), get_settings().ffmpeg_timeout_seconds)._run(args, directory, cancelled)
    result = probe(output)
    video = next((s for s in result["streams"] if s["codec_type"] == "video"), None)
    audio = next((s for s in result["streams"] if s["codec_type"] == "audio"), None)
    page = contract.composition.pages[0]
    timeline = contract.composition.media_timeline
    fps = timeline.frame_rate.numerator / timeline.frame_rate.denominator
    width, height = (preview_dimensions(page.width, page.height) if preview and preview.quality == "draft"
                     else (page.width, page.height))
    frames = preview.end_frame - preview.start_frame if preview else timeline.duration_frames
    if (
        not video
        or video["codec_name"] != "h264"
        or video["width"] != width
        or video["height"] != height
        or abs(float(Fraction(video.get("avg_frame_rate", "0/1"))) - fps) > 1e-6
        or not audio
        or audio["codec_name"] != "aac"
        or abs(float(result["format"]["duration"]) - frames / fps) > max(0.1, 2 / fps)
    ):
        raise ValueError("timeline_output_validation_failed")
    if cancelled():
        raise InterruptedError("timeline_cancelled")
    return output, {
        "durationSeconds": float(result["format"]["duration"]),
        "width": width,
        "height": height,
        "videoCodec": video["codec_name"],
        "pixelFormat": video.get("pix_fmt"),
        "colorSpace": video.get("color_space"),
        "colorRange": video.get("color_range"),
        "audioCodec": audio["codec_name"],
        "frameRate": fps,
        **({"motionReview": review_motion(output, preview, fps, cancelled), "quality": preview.quality}
           if preview and contract.composition.narrative.get("editingMode") == "motion" else {}),
    }
