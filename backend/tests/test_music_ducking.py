"""Exercise the actual FFmpeg sidechain and protect the original mix path."""

import array
import math
import subprocess

import pytest

from app.domain.studios.video_direction import DirectionRequest
from app.providers.studios import direction_media
from app.providers.studios.timeline_ffmpeg import tool
from test_video_timeline_real import command


def tone(path, frequency, volume=None):
    filters = ["-af", volume] if volume else []
    command(["-f", "lavfi", "-i", f"sine=frequency={frequency}:sample_rate=48000:duration=4",
             *filters, str(path)])


def samples(path):
    data = subprocess.check_output([tool("ffmpeg"), "-v", "error", "-i", str(path), "-ac", "1",
                                    "-f", "f32le", "pipe:1"])
    return array.array("f", data)


def amplitude(pcm, frequency, start, end):
    signal = pcm[round(start * 48000):round(end * 48000)]
    angular_step = 2 * math.pi * frequency / 48000
    in_phase = sum(value * math.cos(angular_step * index) for index, value in enumerate(signal))
    quadrature = sum(value * math.sin(angular_step * index) for index, value in enumerate(signal))
    return math.hypot(in_phase, quadrature) / len(signal)


def test_music_ducking_reduces_only_music_and_releases(tmp_path):
    paths = {name: tmp_path / f"{name}.wav" for name in ("voice", "music", "effect")}
    tone(paths["voice"], 1000, "volume=0:enable='not(between(t,1,2))'")
    tone(paths["music"], 400)
    tone(paths["effect"], 700)
    assembly = {"clips": [{"assetId": "example", "durationFrames": 120}]}
    layers = [{"assetId": label, "role": role, "gainDb": -4 if role == "music" else 0}
              for label, role in (("voice", "voice"), ("music", "music"), ("effect", "effects"))]
    payload = {"expectedRevision": 1, "operation": "mix", "assembly": assembly, "layers": layers}
    manual = DirectionRequest.model_validate(payload)
    ducked = DirectionRequest.model_validate({**payload, "musicDucking": {}})
    with pytest.raises(ValueError, match="faixas separadas"):
        DirectionRequest.model_validate({**payload, "layers": layers[:1], "musicDucking": {}})
    reference_path, _ = direction_media.mix(manual.assembly, manual.layers, paths, tmp_path)
    original = samples(reference_path)
    ducked_path, result = direction_media.mix(ducked.assembly, ducked.layers, paths, tmp_path, ducked.music_ducking)
    processed = samples(ducked_path)
    assert len(original) == len(processed) == 192000
    assert result["musicDucking"]["releaseMs"] == 300
    for frequency, start, end in ((400, .2, .6), (400, 3.2, 3.6), (1000, 1.4, 1.8), (700, 1.4, 1.8)):
        assert amplitude(processed, frequency, start, end) == pytest.approx(
            amplitude(original, frequency, start, end), rel=.03), (frequency, start, end)
    assert amplitude(processed, 400, 1.4, 1.8) < .6 * amplitude(original, 400, 1.4, 1.8)


def test_trim_loop_automation_and_stem_have_sample_aligned_bounds(tmp_path):
    source = tmp_path / "tone.wav"
    tone(source, 440)
    request = DirectionRequest.model_validate({
        "expectedRevision": 1, "operation": "mix", "exportStems": True,
        "assembly": {"clips": [{"assetId": "video", "durationFrames": 120}]},
        "layers": [{"assetId": "tone", "role": "ambience", "sourceStartFrame": 15,
                    "sourceDurationFrames": 30, "loopCrossfadeFrames": 3, "offsetFrames": 15,
                    "durationFrames": 90, "fadeInFrames": 3, "fadeOutFrames": 6,
                    "gainPoints": [{"frame": 0, "gainDb": 0}, {"frame": 45, "gainDb": -12}]}],
    })
    target, _ = direction_media.mix(request.assembly, request.layers, {"tone": source}, tmp_path, stems=True)
    track = samples(target)
    stem = samples(tmp_path / "stem-ambience.wav")
    assert len(track) == len(stem) == 192000
    assert max(map(abs, stem[:24000])) == 0
    assert max(map(abs, stem[168000:])) == 0
    assert amplitude(stem, 440, 2.6, 2.8) < .45 * amplitude(stem, 440, .7, .9)


def test_remaster_keeps_audio_attack_within_one_video_frame(tmp_path):
    source = tmp_path / "source.mp4"
    effect = tmp_path / "effect.wav"
    command(["-f", "lavfi", "-i", "color=red:size=160x160:rate=30:duration=4",
             "-c:v", "libx264", "-threads", "2", str(source)])
    command(["-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=0.25", str(effect)])
    clip = {"assetId": "video", "durationFrames": 120}
    request = DirectionRequest.model_validate({
        "expectedRevision": 1, "operation": "mix", "assembly": {"clips": [clip]},
        "layers": [{"assetId": "effect", "role": "effects", "offsetFrames": 45}],
    })
    mixed, _ = direction_media.mix(request.assembly, request.layers, {"effect": effect}, tmp_path)
    final = DirectionRequest.model_validate({
        "expectedRevision": 1, "operation": "remaster",
        "assembly": {"clips": [clip], "audioAssetId": "mix", "loudnessProfile": "social"},
    })
    output, report = direction_media.remaster(final.assembly, {"video": source, "mix": mixed}, tmp_path, lambda: False)
    signal = samples(output)
    onset = next(index for index, value in enumerate(signal) if abs(value) > .015)
    assert abs(onset - 45 * 1600) <= 1600
    assert report["videoStreamCopied"]


def test_voice_treatment_reduces_background_and_exports_aligned_flac(tmp_path):
    audio = tmp_path / "noise.wav"
    command(["-f", "lavfi", "-i", "anoisesrc=color=white:amplitude=0.004:sample_rate=48000:duration=2:seed=12", str(audio)])
    plan = {"clips": [{"assetId": "video", "durationFrames": 60}]}
    original = DirectionRequest.model_validate({"expectedRevision": 1, "operation": "mix", "assembly": plan,
                                                "layers": [{"assetId": "track", "role": "voice"}]})
    filtered = DirectionRequest.model_validate({"expectedRevision": 1, "operation": "mix", "assembly": plan,
        "layers": [{"assetId": "track", "role": "voice",
                    "treatment": {"noiseReductionDb": 14, "noiseFloorDb": -45, "deesserIntensity": .45}}]})
    master, _ = direction_media.mix(original.assembly, original.layers, {"track": audio}, tmp_path)
    raw = samples(master)
    edited, _ = direction_media.mix(filtered.assembly, filtered.layers, {"track": audio}, tmp_path,
                                   stems=True, stem_format="flac")
    treated = samples(edited)
    stem = samples(tmp_path / "stem-voice.flac")
    assert len(raw) == len(treated) == len(stem) == 96_000
    assert sum(v * v for v in treated[12000:]) < 0.5 * sum(v * v for v in raw[12000:])


def test_denoising_compensates_for_filter_latency(tmp_path):
    source = tmp_path / "attack.wav"
    command(["-f", "lavfi", "-i", r"aevalsrc=if(eq(n\,4800)\,0.5\,0):s=48000:d=1", str(source)])
    plan = DirectionRequest.model_validate({
        "expectedRevision": 1, "operation": "mix", "assembly": {"clips": [{"assetId": "video", "durationFrames": 30}]},
        "layers": [{"assetId": "attack", "role": "voice", "treatment": {"noiseReductionDb": 12}}],
    })
    path, _ = direction_media.mix(plan.assembly, plan.layers, {"attack": source}, tmp_path)
    signal = samples(path)
    assert max(range(len(signal)), key=lambda index: abs(signal[index])) == 4800
