"""Media operations at the same timebase as the final assembly."""

import subprocess
from pathlib import Path

from .media_runtime import resolve_tool, wait_for_media_process
from .assembly_finishing import audio_filter, finite_metric, loudness_stats, quality_intervals, quality_report
from .assembly_ffmpeg import FPS, probe, render, validate_audio_duration, verify_video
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


SAMPLES_PER_FRAME = 1600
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


def gain_expression(points):
    expression = str(points[-1].gain_db)
    for left, right in reversed(list(zip(points, points[1:]))):
        start = left.frame / FPS
        end = right.frame / FPS
        linear = f"{left.gain_db}+({right.gain_db - left.gain_db})*(t-{start})/({end - start})"
        expression = f"if(lt(t,{end}),{linear},{expression})"
    return f"volume='pow(10,if(lt(t,{points[0].frame / FPS}),{points[0].gain_db},{expression})/20)':eval=frame"


def edit_layer(filters, index, layer, aligned):
    start = layer.source_start_frame * SAMPLES_PER_FRAME
    length = (layer.source_duration_frames or 0) * SAMPLES_PER_FRAME
    end = f":end_sample={start + length}" if length else ""
    source = f"[{index}:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
    source += f",atrim=start_sample={start}{end},asetpts=N/SR/TB"
    if layer.loop_crossfade_frames:
        crossfade = layer.loop_crossfade_frames * SAMPLES_PER_FRAME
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
    if layer.duration_frames:
        source += f",atrim=end_sample={layer.duration_frames * SAMPLES_PER_FRAME}"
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
        source += f",afade=t=in:ns={layer.fade_in_frames * SAMPLES_PER_FRAME}"
    if layer.fade_out_frames:
        position = (layer.duration_frames - layer.fade_out_frames) * SAMPLES_PER_FRAME
        source += f",afade=t=out:ss={position}:ns={layer.fade_out_frames * SAMPLES_PER_FRAME}"
    if layer.gain_points:
        source += f",asetnsamples=n=480:p=0,{gain_expression(layer.gain_points)}"
    if layer.panorama:
        source += f",stereotools=balance_out={layer.panorama}"
    return (f"{source},volume={layer.gain_db}dB,adelay={layer.offset_frames * SAMPLES_PER_FRAME}S:all=1"
            f"{aligned}[a{index}]")


def mix(assembly, layers, paths, directory, ducking=None, *, stems=False, stem_format="wav", window=None,
        cancelled=lambda: False):
    samples_per_frame = SAMPLES_PER_FRAME
    samples = assembly.duration_frames * samples_per_frame
    inputs = ["-filter_complex_threads", "1"] if ducking else []
    filters = []
    # Both inputs of the sidechain must reach it with matching PCM blocks and timestamps.
    aligned = f",apad,atrim=end_sample={samples},asetnsamples=n={samples_per_frame}:p=0,asetpts=N/SR/TB"
    for index, layer in enumerate(layers):
        path = paths[layer.asset_id]
        if layer.source_duration_frames:
            info = probe(path, cancelled)
            track = next((stream for stream in info["streams"] if stream["codec_type"] == "audio"), None)
            length = float(track.get("duration", info["format"]["duration"])) if track else 0
            if (layer.source_start_frame + layer.source_duration_frames) / FPS > length + 0.001:
                raise ValueError("direction_audio_source_range")
        inputs.extend(["-protocol_whitelist", "file,pipe", "-i", str(path)])
        filters.append(edit_layer(filters, index, layer, aligned if ducking else ""))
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
            filters.append(f"[source{role}]apad,atrim=end_sample={samples}[stem{role}]")
            labels.append(f"master{role}")
            stem_paths[role] = directory / f"stem-{role}.{stem_format}"
    named = "".join(f"[{label}]" for label in labels)
    preview = ""
    if window:
        preview = (f",atrim=start_sample={window.start_frame * samples_per_frame}:"
                   f"end_sample={window.end_frame * samples_per_frame},asetpts=N/SR/TB")
    filters.append(
        f"{named}amix=inputs={len(labels)}:normalize=0,alimiter=limit=0.95:level=0:latency=1,"
        f"apad,atrim=end_sample={samples}{preview}[mix]"
    )
    target = directory / "mix.wav"
    command = [resolve_tool("ffmpeg"), "-nostdin", "-v", "error", "-y", *inputs,
               "-filter_complex", ";".join(filters), "-map", "[mix]", "-c:a", "pcm_s24le", str(target)]
    for role, path in stem_paths.items():
        codec = ["-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"] if stem_format == "flac" else ["-c:a", "pcm_f32le"]
        command.extend(["-map", f"[stem{role}]", *codec, str(path)])
    media_command(command, directory / "mix.log", cancelled)
    return target, {"durationSeconds": (window.end_frame - window.start_frame) / FPS if window else samples / 48000,
                    "sampleRate": 48000, **({"window": window.model_dump(by_alias=True)} if window else {}),
                    **({"musicDucking": ducking.model_dump(by_alias=True, mode="json")} if ducking else {})}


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
