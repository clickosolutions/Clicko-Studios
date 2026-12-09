"""Verify sequence sample boundaries and source trimming in the real mixer."""

import struct
import wave
from fractions import Fraction
from types import SimpleNamespace

import pytest

from app.domain.studios.scene_cards import RenderSceneSound, SceneCard, SceneSoundRevision
from app.domain.studios.video_direction import AudioLayer, MixWindow, TimelineMix
from app.domain.studios.contracts import MediaTimelineV1
from app.providers.studios import direction_media
from app.services.studios import scene_sound
from test_music_ducking import samples


@pytest.mark.parametrize("numerator,denominator", [(24, 1), (25, 1), (30, 1), (24_000, 1001), (30_000, 1001)])
def test_window_stems_and_events_preserve_absolute_samples(tmp_path, numerator, denominator):
    clock = TimelineMix.model_validate({
        "durationFrames": 83, "timelineFingerprint": "f" * 64,
        "frameRate": {"numerator": numerator, "denominator": denominator},
    })
    rate = Fraction(numerator, denominator)

    def boundary(frame):
        return round(Fraction(frame * 48_000, 1) / rate)

    # Three one-sample audio timings in different ranges of the same sequence.
    pulse = tmp_path / "pulse.wav"
    with wave.open(str(pulse), "wb") as wav:
        wav.setparams((1, 2, 48_000, 0, "NONE", "not compressed"))
        wav.writeframes(struct.pack("<h", 10_000) + b"\0" * (4_799 * 2))
    events = [11, 41, 78]
    layers = [AudioLayer(asset_id="pulse", role="effects", offset_frames=frame) for frame in events]
    paths = {"pulse": pulse}
    path, result = direction_media.mix(clock, layers, paths, tmp_path, stems=True)
    pcm = samples(path)
    assert len(pcm) == result["sampleCount"] == boundary(clock.duration_frames)
    assert [i for i, value in enumerate(pcm) if abs(value) > .1] == [boundary(frame) for frame in events]

    window = MixWindow(start_frame=7, end_frame=80)
    path, result = direction_media.mix(clock, layers, paths, tmp_path, stems=True, window=window, stem_format="flac")
    assert result["sampleCount"] == boundary(window.end_frame) - boundary(window.start_frame)
    sliced = pcm[boundary(window.start_frame):boundary(window.end_frame)]
    assert samples(path) == sliced
    assert samples(tmp_path / "stem-effects.flac") == pytest.approx(sliced, abs=2e-6)


def test_source_time_is_independent_of_timeline_cadence():
    asset = "abc"
    voice = "voice"
    card = SceneCard.model_validate({
        "title": "Virada",
        "id": "01234567-89ab-4def-8123-0123456789ab",
        "evidenceClock": "source",
        "evidence": {"assetId": asset, "checksum": "d" * 64, "startMs": 400, "endMs": 1500},
    })
    card = card.model_copy(update={"sound": SceneSoundRevision.model_validate({
        "intent": "Marcar o momento da reação",
        "layers": [{"assetId": voice, "role": "effects",
                    "anchor": {"sourceMicroseconds": 875_000, "cue": "Reação"}, "offsetFrames": 3}],
    })})
    timeline = MediaTimelineV1.model_validate({
        "durationFrames": 80,
        "frameRate": {"numerator": 24_000, "denominator": 1001},
        "tracks": [{"id": "picture", "kind": "video", "clips": [
            {"id": "reaction", "assetId": asset, "timeline": {"startFrame": 13, "durationFrames": 30},
             "source": {"startMicroseconds": 500_000, "durationMicroseconds": 1_400_000}},
        ]}],
    })
    assert scene_sound.project_timeline(card, timeline, {asset: "d" * 64, voice: "a" * 64}) == [
        {"layerIndex": 0, "frame": 25, "issue": None},
    ]
    assert direction_media.source_samples(AudioLayer(
        asset_id=voice, role="voice", source_start_frame=30, source_duration_frames=15,
    )) == (48_000, 72_000)
    assert direction_media.source_samples(AudioLayer.model_validate({
        "assetId": voice, "role": "voice",
        "sourceRange": {"startMicroseconds": 875_000, "durationMicroseconds": 250_000},
    })) == (42_000, 54_000)


def test_sequence_mix_uses_selected_audio_tracks_with_own_cut_and_source():
    timeline = MediaTimelineV1.model_validate({
        "durationFrames": 120,
        "frameRate": {"numerator": 25, "denominator": 1},
        "tracks": [
            {"id": "picture", "kind": "video", "clips": [
                {"id": "image", "assetId": "talk", "timeline": {"startFrame": 40, "durationFrames": 60},
                 "transform": {"originalAudioEnabled": False}},
            ]},
            {"id": "dialogue", "kind": "audio", "clips": [
                {"id": "voice", "assetId": "talk", "timeline": {"startFrame": 36, "durationFrames": 68},
                 "source": {"startMicroseconds": 250_000, "durationMicroseconds": 3_000_000},
                 "fadeInFrames": 2, "fadeOutFrames": 4, "gainDb": -2},
            ]},
            {"id": "music", "kind": "audio", "muted": True, "clips": [
                {"id": "music-1", "assetId": "track", "timeline": {"startFrame": 0, "durationFrames": 120}},
            ]},
        ],
    })
    card = SceneCard.model_validate({"title": "Aguardar a resposta", "id": "01234567-89ab-4def-8123-0123456789ab"})
    card = card.model_copy(update={"sound": SceneSoundRevision(intent="Entrar com a fala antes do rosto")})
    contract = SimpleNamespace(composition=SimpleNamespace(
        media_timeline=timeline, narrative={"editingMode": "motion"},
    ))
    options = RenderSceneSound.model_validate({
        "expectedRevision": 1, "exportStems": True, "window": {"startFrame": 25, "endFrame": 66},
        "timelineAudioRoles": {"dialogue": "voice", "music": "music"},
    })
    assets = {"talk": SimpleNamespace(checksum_sha256="d" * 64, media_type="video/mp4", object_metadata={})}
    request, locations = scene_sound.render_request(card, contract, assets, options)
    assert locations == []
    assert request.export_stems and request.mix_window.start_frame == 25
    assert request.timeline_mix.rate == Fraction(25)
    assert request.timeline_mix.audio_track_fingerprint
    assert len(request.layers) == 1
    voice = request.layers[0]
    assert voice.offset_frames == 36 and voice.duration_frames == 68
    assert voice.use_original_audio and voice.fade_in_frames == 2 and voice.fade_out_frames == 4
    assert direction_media.source_samples(voice) == (12_000, 142_560)

    assets["talk"].object_metadata = {"timelineMix": {"role": "master"}}
    with pytest.raises(ValueError, match="direction_sound_audio_track_mix_not_source"):
        scene_sound.render_request(card, contract, assets, options)
