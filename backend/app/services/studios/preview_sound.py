"""Project and mix a scene's sound over an immutable timeline alternative."""

from pathlib import Path

from ...domain.studios.scene_cards import RenderSceneSound, SceneCards
from ...domain.studios.video_direction import DirectionRequest, MixWindow
from ...providers.studios import direction_media, sequence_review
from ..object_storage import get_object_storage, sha256_file
from . import scene_sound, video_direction
from .media_storage import scoped_asset


def choose_layers(choice, layers, events, card, snapshot, assets):
    layers = list(layers)
    if take := choice.voice_take:
        index = take.layer_index
        line = next((entry for entry in scene_sound.voice_takes(card, snapshot, assets)
                     if entry["lineIndex"] == take.line_index), None)
        if index >= len(card.sound.layers) or layers[index].role != "voice" or line is None:
            raise ValueError("timeline_preview_voice_take_not_linked")
        takes = {entry["assetId"]: entry for entry in line["takes"] if "issue" not in entry}
        base = takes.get(layers[index].asset_id)
        alternate = takes.get(take.asset_id)
        if not base or not alternate:
            raise ValueError("timeline_preview_voice_take_not_linked")
        if "playbackGainDb" not in alternate:
            raise ValueError("timeline_preview_voice_take_loudness_unmeasured")
        layers[index] = layers[index].model_copy(update={
            "asset_id": take.asset_id, "gain_db": alternate["playbackGainDb"], "use_original_audio": False,
        })
    if choice.roles is not None:
        chosen = set(choice.roles)
        events = [event for event, layer in zip(events, layers, strict=False) if layer.role in chosen]
        layers = [layer for layer in layers if layer.role in chosen]
    if not layers:
        raise ValueError("timeline_preview_sound_choice_empty")
    return layers, events


def plan(db, record, snapshot, preview):
    cards = SceneCards.model_validate(snapshot.composition.narrative.get("sceneCards", {}))
    card = next((item for item in cards.items if str(item.id) == preview.sound_scene_id), None)
    if not card or not card.sound or not (card.sound.layers or preview.sound_track_roles):
        raise ValueError("timeline_preview_sound_missing")
    assets = video_direction.project_assets(db, record)
    request, events = scene_sound.render_request(card, snapshot, assets, RenderSceneSound(
        expected_revision=snapshot.revision,
        window=MixWindow(start_frame=preview.start_frame, end_frame=preview.end_frame),
        export_stems=True,
        timeline_audio_roles=preview.sound_track_roles,
    ))
    if not request.timeline_mix:
        raise ValueError("timeline_preview_requires_native_sound")
    if preview.sound_choice:
        layers, events = choose_layers(preview.sound_choice, request.layers, events, card, snapshot, assets)
        request = DirectionRequest.model_validate({**request.model_dump(), "layers": [layer.model_dump() for layer in layers]})
    return {
        "request": request.model_dump(mode="json", by_alias=True),
        "checksums": {layer.asset_id: assets[layer.asset_id].checksum_sha256 for layer in request.layers},
        "events": events,
        "tracks": sorted(preview.sound_track_roles),
        "embeddedInputs": sorted({layer.asset_id for layer in card.sound.layers if layer.use_original_audio}),
    }


def verified_sources(stack, db, contract, sound):
    from .timeline_editor import verify_assembly_usage

    paths = {}
    for asset_id, checksum in sound["checksums"].items():
        asset = scoped_asset(db, contract.workspace_id, asset_id, checksum)
        verify_assembly_usage(db, contract, asset)
        path = stack.enter_context(get_object_storage(asset.storage_backend).materialize(asset.storage_key))
        if sha256_file(path) != checksum:
            raise ValueError("timeline_preview_sound_changed")
        paths[asset_id] = path
    return paths


def render(sound, paths, directory, cancelled):
    request = DirectionRequest.model_validate(sound["request"])
    mix, _ = direction_media.mix(
        request.timeline_mix, request.layers, paths, directory, request.music_ducking,
        stems=True, stem_format=request.stem_format, window=request.mix_window, cancelled=cancelled,
    )
    return mix, Path(directory) / f"stem-voice.{request.stem_format}"


def waveform(source, preview, timeline):
    rate = timeline.frame_rate
    duration = round((preview.end_frame - preview.start_frame) * rate.denominator * 1000 / rate.numerator)
    return [entry["rmsDbfs"] for entry in sequence_review.review(source, 0, duration)["levels"]]
