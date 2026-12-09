"""Media operations at the same timebase as the final assembly."""

import re
import subprocess
from fractions import Fraction
from pathlib import Path

from .media_runtime import resolve_tool, wait_for_media_process
from .assembly_finishing import audio_filter, finite_metric, loudness_stats, quality_intervals, quality_report
from .assembly_ffmpeg import FPS, probe, render, validate_audio_duration, verify_video
from .timeline_ffmpeg import capability
from ...domain.studios.video_direction import cut_window


def ffmpeg(*args):
    completed = subprocess.run(
        [resolve_tool("ffmpeg"), "-nostdin", "-v", "error", "-y", *map(str, args)],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=90,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if completed.returncode:
        raise ValueError("direction_media_failed")


def preview(assembly, index, radius, paths, directory, *, before=None, after=None, cancelled=lambda: False, brand_accent=None):
    if assembly.captions or assembly.loudness_profile or any(clip.transition for clip in assembly.clips):
        cut = list(assembly.clip_ranges())[index][0]
        start = max(0, cut - (before or radius))
        end = min(assembly.duration_frames, cut + (after or radius))
        rendered, metadata = render(assembly, paths, directory, lambda _: None, cancelled, brand_accent=brand_accent)
        target = Path(directory) / "preview.mp4"
        ffmpeg("-ss", f"{start / FPS:.9f}", "-i", rendered, "-t", f"{(end - start) / FPS:.9f}",
               "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-threads", "2", "-c:a", "aac",
               "-pix_fmt", "yuv420p", target)
        verify_video(target, end - start, cancelled)
        return target, {**metadata, "durationSeconds": (end - start) / FPS,
                        "startFrame": start, "endFrame": end, "cutFrame": cut}
    plan, start, end, cut = cut_window(assembly, index, radius, before=before, after=after)
    paths = dict(paths)
    if plan.audio_asset_id:
        source = paths[plan.audio_asset_id]
        expected = assembly.duration_frames / FPS
        validate_audio_duration(source, expected, cancelled)
        track = Path(directory) / "preview.wav"
        trim = f"aresample=48000,apad,atrim=start_sample={start * 1600}:end_sample={end * 1600},asetpts=PTS-STARTPTS"
        ffmpeg("-protocol_whitelist", "file,pipe", "-i", source, "-vn", "-af", trim, "-ar", 48000, track)
        paths[plan.audio_asset_id] = track
    output, metadata = render(plan, paths, directory, lambda _: None, cancelled)
    return output, {**metadata, "startFrame": start, "endFrame": end, "cutFrame": cut}


SAMPLE_RATE = 48_000
SAMPLES_PER_FRAME = SAMPLE_RATE // FPS
# The spectral denoiser's initial analysis window delays the 48 kHz stream by 25 ms.
DENOISE_DELAY_SAMPLES = 1200


def media_command(command, log_path, cancelled):
    with log_path.open("wb") as log, subprocess.Popen(
        command, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ) as process:
        wait_for_media_process(process, cancelled, 900)
        if process.returncode:
            raise ValueError("direction_media_failed")
    return log_path


def frame_sample(frame, rate):
    """Convert an absolute boundary without accumulating rounded frame lengths."""
    return round(Fraction(frame * SAMPLE_RATE, 1) / rate)


def source_samples(layer):
    if layer.source_range:
        left = layer.source_range.start_microseconds
        right = left + layer.source_range.duration_microseconds
        return round(Fraction(left * SAMPLE_RATE, 1_000_000)), round(Fraction(right * SAMPLE_RATE, 1_000_000))
    start = layer.source_start_frame * SAMPLES_PER_FRAME
    return start, start + layer.source_duration_frames * SAMPLES_PER_FRAME if layer.source_duration_frames else None


def optional_metric(value):
    if value in (None, "N/A"):
        return None
    return finite_metric(value)


def validate_source_range(layer, path, start, end, cancelled):
    if end is not None and end == start:
        raise ValueError("direction_audio_source_range")
    if end is None and not start:
        return
    info = probe(path, cancelled)
    track = next((stream for stream in info["streams"] if stream["codec_type"] == "audio"), None)
    if track is None:
        raise ValueError("direction_audio_stream_missing")
    length = optional_metric(track.get("duration"))
    if length is not None and layer.use_original_audio and layer.source_range:
        track_start = optional_metric(track.get("start_time")) or 0
        asset_start = optional_metric(info["format"].get("start_time")) or 0
        length += track_start - asset_start
    if length is None:
        length = optional_metric(info["format"].get("duration"))
    if length is None or (end or start) / SAMPLE_RATE > length + 0.001:
        raise ValueError("direction_audio_source_range")


def gain_expression(points, onset=0, rate=Fraction(FPS)):
    def time(frame):
        return (frame_sample(onset + frame, rate) - frame_sample(onset, rate)) / SAMPLE_RATE

    expression = str(points[-1].gain_db)
    for left, right in reversed(list(zip(points, points[1:]))):
        start, end = time(left.frame), time(right.frame)
        linear = f"{left.gain_db}+({right.gain_db - left.gain_db})*(t-{start})/({end - start})"
        expression = f"if(lt(t,{end}),{linear},{expression})"
    return f"volume='pow(10,if(lt(t,{time(points[0].frame)}),{points[0].gain_db},{expression})/20)':eval=frame"


def edit_layer(filters, index, layer, aligned, rate):
    offset = frame_sample(layer.offset_frames, rate)

    def from_offset(frame):
        return frame_sample(layer.offset_frames + frame, rate) - offset

    start, end = source_samples(layer)
    trim_end = f":end_sample={end}" if end is not None else ""
    source = f"[{index}:a:0]"
    if layer.use_original_audio and layer.source_range:
        # Preserve a container audio stream's gap before its first source PTS.
        source += "aresample=48000:async=1:first_pts=0,"
    source += f"aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=start_sample={start}{trim_end},asetpts=N/SR/TB"
    if layer.loop_crossfade_frames:
        crossfade = from_offset(layer.loop_crossfade_frames)
        if end is None or end - start <= 2 * crossfade:
            raise ValueError("direction_audio_loop_crossfade_outside_source")
        length = end - start
        cycle = length - crossfade
        filters.extend([
            f"{source},asplit=4[i{index}][h{index}][m{index}][t{index}]",
            f"[i{index}]atrim=end_sample={cycle},asetpts=N/SR/TB[intro{index}]",
            f"[h{index}]atrim=end_sample={crossfade},asetpts=N/SR/TB[head{index}]",
            f"[m{index}]atrim=start_sample={crossfade}:end_sample={cycle},asetpts=N/SR/TB[body{index}]",
            f"[t{index}]atrim=start_sample={cycle},asetpts=N/SR/TB[tail{index}]",
            f"[tail{index}][head{index}]acrossfade=ns={crossfade}[join{index}]",
            f"[join{index}][body{index}]concat=n=2:v=0:a=1,aloop=loop=-1:size={cycle},asetpts=N/SR/TB[loop{index}]",
        ])
        source = f"[intro{index}][loop{index}]concat=n=2:v=0:a=1,asetpts=N/SR/TB"
    if layer.playback_rate != 1:
        source += f",atempo={layer.playback_rate},asetpts=N/SR/TB"
    if layer.duration_frames:
        source += f",atrim=end_sample={from_offset(layer.duration_frames)}"
    if layer.treatment:
        treatment = layer.treatment
        if treatment.high_pass_hz:
            source += f",highpass=f={treatment.high_pass_hz}"
        if treatment.low_pass_hz:
            source += f",lowpass=f={treatment.low_pass_hz}"
        if treatment.noise_reduction_db:
            source += (f",apad=pad_len={DENOISE_DELAY_SAMPLES},afftdn=nr={treatment.noise_reduction_db}"
                       f":nf={treatment.noise_floor_db},atrim=start_sample={DENOISE_DELAY_SAMPLES},asetpts=N/SR/TB")
        if treatment.deesser_intensity:
            source += f",deesser=i={treatment.deesser_intensity}:m=0.5:f=0.5"
        if treatment.compression_threshold_db is not None:
            threshold = 10 ** (treatment.compression_threshold_db / 20)
            source += f",acompressor=threshold={threshold:.8f}:ratio={treatment.compression_ratio}:attack=10:release=120"
    if layer.fade_in_frames:
        source += f",afade=t=in:ns={from_offset(layer.fade_in_frames)}"
    if layer.fade_out_frames:
        position = from_offset(layer.duration_frames - layer.fade_out_frames)
        fade = from_offset(layer.duration_frames) - position
        source += f",afade=t=out:ss={position}:ns={fade}"
    if layer.gain_points:
        source += f",asetnsamples=n=480:p=0,{gain_expression(layer.gain_points, layer.offset_frames, rate)}"
    if layer.panorama:
        source += f",stereotools=balance_out={layer.panorama}"
    return (f"{source},volume={layer.gain_db}dB,adelay={offset}S:all=1"
            f"{aligned}[a{index}]")


def mix(assembly, layers, paths, directory, ducking=None, *, stems=False, stem_format="wav", window=None,
        cancelled=lambda: False):
    rate = getattr(assembly, "rate", Fraction(FPS))
    samples = frame_sample(assembly.duration_frames, rate)
    window_start = frame_sample(window.start_frame, rate) if window else 0
    window_end = frame_sample(window.end_frame, rate) if window else samples
    preview = f",atrim=start_sample={window_start}:end_sample={window_end},asetpts=N/SR/TB" if window else ""
    inputs = ["-filter_complex_threads", "1"] if ducking else []
    filters = []
    # Both inputs of the sidechain must reach it with matching PCM blocks and timestamps.
    aligned = f",apad,atrim=end_sample={samples},asetnsamples=n={SAMPLES_PER_FRAME}:p=0,asetpts=N/SR/TB"
    for index, layer in enumerate(layers):
        path = paths[layer.asset_id]
        validate_source_range(layer, path, *source_samples(layer), cancelled)
        inputs.extend(["-protocol_whitelist", "file,pipe", "-i", str(path)])
        filters.append(edit_layer(filters, index, layer, aligned if ducking else "", rate))
    labels = [f"a{index}" for index in range(len(layers))]
    groups = {}
    if stems or ducking:
        for role in sorted({layer.role for layer in layers}):
            sources = [label for label, layer in zip(labels, layers) if layer.role == role]
            named = "".join(f"[{label}]" for label in sources)
            filters.append(f"{named}amix=inputs={len(sources)}:normalize=0[{role}]")
            groups[role] = role
    if ducking:
        roles = sorted(ducking.roles)
        controls = "".join(f"[control{role}]" for role in roles)
        filters.append(f"[voice]asplit={len(roles) + 1}[dialogue]{controls}")
        groups["voice"] = "dialogue"
        for role in roles:
            filters.append(f"[{role}][control{role}]sidechaincompress=threshold={10 ** (ducking.threshold_db / 20):.8f}:"
                           f"ratio={ducking.ratio}:attack={ducking.attack_ms}:release={ducking.release_ms}:knee=1[ducked{role}]")
            groups[role] = f"ducked{role}"
    if groups:
        labels = list(groups.values())
    directory = Path(directory)
    stem_paths = {}
    if stems:
        labels = []
        for role, label in groups.items():
            filters.append(f"[{label}]asplit=2[master{role}][source{role}]")
            filters.append(f"[source{role}]apad,atrim=end_sample={samples}{preview}[stem{role}]")
            labels.append(f"master{role}")
            stem_paths[role] = directory / f"stem-{role}.{stem_format}"
    named = "".join(f"[{label}]" for label in labels)
    filters.append(
        f"{named}amix=inputs={len(labels)}:normalize=0,alimiter=limit=0.95:level=0:latency=1,"
        f"apad,atrim=end_sample={samples}{preview}[mix]"
    )
    target = directory / "mix.wav"
    graph = ";".join(filters)
    if len(graph) > 8000:
        filter_path = directory / "mix.filter"
        filter_path.write_text(graph, encoding="utf-8")
        filter_options = [capability()["filterScriptOption"], str(filter_path)]
    else:
        filter_options = ["-filter_complex", graph]
    command = [resolve_tool("ffmpeg"), "-nostdin", "-v", "error", "-y", *inputs,
               *filter_options, "-map", "[mix]", "-c:a", "pcm_s24le", str(target)]
    for role, path in stem_paths.items():
        codec = ["-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"] if stem_format == "flac" else ["-c:a", "pcm_f32le"]
        command.extend(["-map", f"[stem{role}]", *codec, str(path)])
    media_command(command, directory / "mix.log", cancelled)
    return target, {"durationSeconds": (window_end - window_start) / SAMPLE_RATE,
                    "sampleRate": SAMPLE_RATE, "sampleCount": window_end - window_start,
                    **({"window": window.model_dump(by_alias=True)} if window else {}),
                    **({"musicDucking": ducking.model_dump(by_alias=True, mode="json")} if ducking else {})}


def mix_review(target, directory, duration_frames, *, pauses=(), window=None, stems=None, rate=Fraction(FPS),
               cancelled=lambda: False):
    """Read the PCM output and report measurements that deserve an audition."""
    master_start = window.start_frame if window else 0
    master_end = window.end_frame if window else duration_frames
    command = [resolve_tool("ffmpeg"), "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info"]

    def inspect(path, tag, filters):
        result = media_command([*command, "-protocol_whitelist", "file,pipe", "-i", str(path), "-af", filters,
                                "-f", "null", "-"], Path(directory) / f"review-{tag}.log", cancelled)
        return result.read_text(encoding="utf-8", errors="replace")

    def mean_level(log):
        match = re.search(r"mean_volume:\s*(-?\d+(?:\.\d+)?) dB", log)
        return finite_metric(match[1]) if match else None

    master = inspect(target, "master", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json")
    measured = loudness_stats(master)
    result = {"integratedLufs": finite_metric(measured["input_i"]),
              "truePeakDbtp": finite_metric(measured["input_tp"]), "pauses": [], "warnings": []}
    if result["truePeakDbtp"] is not None and result["truePeakDbtp"] > -1:
        result["warnings"].append("master_peak_above_minus_1_dbtp")
    for index, pause in enumerate(pauses):
        start, end = max(pause["startFrame"], master_start), min(pause["endFrame"], master_end)
        if end <= start:
            continue
        origin = frame_sample(master_start, rate)
        trim = (f"atrim=start_sample={frame_sample(start, rate) - origin}"
                f":end_sample={frame_sample(end, rate) - origin}")
        rms = mean_level(inspect(target, f"pause-{index}", f"{trim},volumedetect"))
        result["pauses"].append({"startFrame": start, "endFrame": end, "meanDbfs": rms,
                                 "reviewBackground": rms is not None and rms > -45})
    if any(pause["reviewBackground"] for pause in result["pauses"]):
        result["warnings"].append("audible_background_in_marked_pauses")
    if stems and "voice" in stems:
        levels = {role: mean_level(inspect(path, role, "volumedetect")) for role, path in stems.items()}
        voice = levels["voice"]
        result["stemMeanDbfs"] = levels
        competing = [role for role, level in levels.items() if role != "voice" and voice is not None
                     and voice > -60 and level is not None and level >= voice - 6]
        if competing:
            result["possibleVoiceCompetition"] = competing
            result["warnings"].append("review_voice_against_background")
    return result


def remaster(plan, paths, directory, cancelled):
    duration = plan.duration_frames / FPS
    source = paths[plan.clips[0].asset_id]
    audio = paths[plan.audio_asset_id]
    verify_video(source, plan.duration_frames, cancelled)
    validate_audio_duration(audio, duration, cancelled)
    executable = resolve_tool("ffmpeg")
    directory = Path(directory)

    def run(command, name):
        return media_command(command, directory / f"{name}.log", cancelled)

    mastering = audio_filter(executable, audio, duration, plan.loudness_profile, run)
    target = directory / "remaster.mp4"
    run([executable, "-nostdin", "-v", "error", "-y",
         "-protocol_whitelist", "file,pipe", "-i", str(source),
         "-protocol_whitelist", "file,pipe", "-i", str(audio),
         "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-af", mastering, "-ar", "48000",
         "-c:a", "aac", "-b:a", "320k", "-t", f"{duration:.9f}", "-movflags", "+faststart", str(target)], "remaster")
    verify_video(target, plan.duration_frames, cancelled)
    quality = quality_report(executable, target, plan, duration, run)
    mono = run([executable, "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info",
                "-protocol_whitelist", "file,pipe", "-i", str(target), "-vn", "-af",
                "pan=mono|c0=0.5*c0+0.5*c1,loudnorm=I=-16:TP=-1.5:LRA=11:dual_mono=true:print_format=json",
                "-f", "null", "-"], "mono")
    mono_level = finite_metric(loudness_stats(mono.read_text(encoding="utf-8", errors="replace"))["input_i"])
    quality["monoIntegratedLufs"] = mono_level
    if mono_level is not None and quality["integratedLufs"] is not None:
        quality["monoLevelLossLu"] = round(quality["integratedLufs"] - mono_level, 2)
    return target, {"durationSeconds": duration, "videoStreamCopied": True, "quality": quality}


def extract_audio(path, window, directory, cancelled):
    info = probe(path, cancelled)
    track = next((stream for stream in info["streams"] if stream["codec_type"] == "audio"), None)
    if track is None:
        raise ValueError("direction_audio_stream_missing")
    duration = finite_metric(info["format"]["duration"])
    start = window.start_frame / FPS if window else 0
    end = window.end_frame / FPS if window else duration
    if duration is None or not 0 <= start < end <= min(duration + 0.001, 600):
        raise ValueError("direction_audio_source_range")
    output = Path(directory) / "excerpt.wav"
    exe = resolve_tool("ffmpeg")
    common = [exe, "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info", "-xerror"]
    render = [*common, "-y", "-ss", str(start), "-protocol_whitelist", "file,pipe", "-i", str(path),
              "-t", str(end - start), "-map", "0:a:0", "-af",
              f"aresample=48000:async=1:first_pts=0,apad=whole_len={round((end - start) * 48000)}",
              "-ac", "2", "-c:a", "pcm_s24le", str(output)]
    media_command(render, Path(directory) / "excerpt.log", cancelled)
    measured = media_command([*common, "-i", str(output), "-af",
                             "silencedetect=noise=-45dB:d=0.25,loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
                             "-f", "null", "-"], Path(directory) / "excerpt-metrics.log", cancelled)
    log = measured.read_text(encoding="utf-8", errors="replace")
    stats = loudness_stats(log)
    intervals = quality_intervals(log, end - start)
    for interval in intervals:
        interval["startMs"] += round(start * 1000)
        interval["endMs"] += round(start * 1000)
    return output, {
        "sourceStartMs": round(start * 1000), "sourceEndMs": round(end * 1000),
        "sourceDurationMs": round(duration * 1000), "channels": track.get("channels"),
        "sampleRate": int(track["sample_rate"]), "previewSampleRate": 48000,
        "integratedLufs": finite_metric(stats["input_i"]), "truePeakDbtp": finite_metric(stats["input_tp"]),
        "loudnessRangeLu": finite_metric(stats["input_lra"]), "silenceIntervals": intervals,
    }
