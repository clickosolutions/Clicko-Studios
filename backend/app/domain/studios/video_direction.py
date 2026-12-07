"""Contracts for reviewing and producing clips before the final assembly."""

from typing import Literal

from pydantic import Field, model_validator

from .contracts import StudioContract
from .video_assembly import VideoAssembly
from ...providers.studios.direction_scene import SceneProgram
from ...providers.studios.direction_templates import BrandCard

FPS = 30


class SceneCue(StudioContract):
    clip_index: int = Field(ge=0, lt=100)
    kind: Literal["voice", "reading"]
    label: str = Field(min_length=1, max_length=200)
    start_frame: int = Field(ge=0, le=18_000)
    end_frame: int = Field(ge=1, le=18_000)
    start_ms: int | None = Field(default=None, ge=0, le=600_000)
    end_ms: int | None = Field(default=None, ge=1, le=600_000)

    @model_validator(mode="after")
    def check_range(self):
        if self.end_frame <= self.start_frame:
            raise ValueError("O intervalo precisa terminar depois do início.")
        if self.start_ms is not None or self.end_ms is not None:
            if self.start_ms is None or self.end_ms is None or self.end_ms <= self.start_ms:
                raise ValueError("Envie início e fim do tempo medido em milissegundos.")
            if abs(self.start_ms * FPS - self.start_frame * 1000) > 500 or abs(self.end_ms * FPS - self.end_frame * 1000) > 500:
                raise ValueError("O tempo medido precisa corresponder aos quadros mais próximos.")
        return self


AudioRole = Literal["voice", "music", "effects", "ambience"]


class AudioGainPoint(StudioContract):
    frame: int = Field(ge=0, lt=18_000)
    gain_db: float = Field(ge=-60, le=12)


class AudioTreatment(StudioContract):
    high_pass_hz: int | None = Field(default=None, ge=25, le=400)
    low_pass_hz: int | None = Field(default=None, ge=1000, le=22000)
    compression_threshold_db: float | None = Field(default=None, ge=-48, le=-6)
    compression_ratio: float = Field(default=2, ge=1, le=8)
    noise_reduction_db: float = Field(default=0, ge=0, le=30)
    noise_floor_db: float = Field(default=-50, ge=-80, le=-20)
    deesser_intensity: float = Field(default=0, ge=0, le=1)


class AudioLayer(StudioContract):
    asset_id: str = Field(min_length=1, max_length=128)
    role: AudioRole
    offset_frames: int = Field(default=0, ge=0, lt=18_000)
    gain_db: float = Field(default=0, ge=-60, le=12)
    source_start_frame: int = Field(default=0, ge=0, lt=18_000)
    source_duration_frames: int | None = Field(default=None, ge=1, le=18_000)
    duration_frames: int | None = Field(default=None, ge=1, le=18_000)
    fade_in_frames: int = Field(default=0, ge=0, le=1800)
    fade_out_frames: int = Field(default=0, ge=0, le=1800)
    loop_crossfade_frames: int = Field(default=0, ge=0, le=180)
    panorama: float = Field(default=0, ge=-1, le=1)
    gain_points: list[AudioGainPoint] = Field(default_factory=list, max_length=48)
    purpose: str = Field(default="", max_length=500)
    use_original_audio: bool = False
    treatment: AudioTreatment | None = None

    @model_validator(mode="after")
    def validate_edit(self):
        frames = [point.frame for point in self.gain_points]
        if frames != sorted(set(frames)):
            raise ValueError("Os pontos de volume devem ter quadros únicos em ordem crescente.")
        if self.fade_out_frames and self.duration_frames is None:
            raise ValueError("Informe a duração da faixa para definir sua saída gradual.")
        if self.duration_frames and (self.fade_in_frames + self.fade_out_frames > self.duration_frames
                                     or frames and frames[-1] >= self.duration_frames):
            raise ValueError("Os fades e a automação devem caber na duração da faixa.")
        if self.loop_crossfade_frames and (
            not self.source_duration_frames or not self.duration_frames
            or self.source_duration_frames <= 2 * self.loop_crossfade_frames
        ):
            raise ValueError("Informe o trecho de origem e a duração da repetição. A emenda deve caber no trecho.")
        return self


class MusicDucking(StudioContract):
    threshold_db: float = Field(default=-30, ge=-50, le=-6)
    ratio: float = Field(default=5, ge=1.5, le=12)
    attack_ms: int = Field(default=20, ge=5, le=300)
    release_ms: int = Field(default=300, ge=80, le=1500)
    roles: set[Literal["music", "effects", "ambience"]] = Field(default_factory=lambda: {"music"}, min_length=1)


class MixWindow(StudioContract):
    start_frame: int = Field(ge=0, lt=18_000)
    end_frame: int = Field(ge=1, le=18_000)

    @model_validator(mode="after")
    def validate_window(self):
        if not 0 < self.end_frame - self.start_frame <= 900:
            raise ValueError("A prévia de som precisa ter até 30 segundos.")
        return self


class AudioExcerpt(StudioContract):
    asset_id: str = Field(min_length=1, max_length=128)
    window: MixWindow | None = None


class GenerateSoundEffect(StudioContract):
    prompt: str = Field(min_length=1, max_length=1500)
    duration_seconds: float = Field(ge=0.5, le=120)
    loop: bool = False
    kind: Literal["sound_effect", "music"] = "sound_effect"
    max_cost_microusd: int = Field(ge=1, le=100_000_000)

    @model_validator(mode="after")
    def validate_format(self):
        if (self.kind == "music" and (self.duration_seconds < 3 or self.loop)
                or self.kind == "sound_effect" and self.duration_seconds > 30):
            raise ValueError("sound_generation_invalid_duration_or_loop")
        return self


class DirectionRequest(StudioContract):
    expected_revision: int = Field(ge=1)
    operation: Literal["timing", "preview", "mix", "remaster", "extract_audio", "claude", "scene", "template", "decision", "analyze", "correct_word"]
    assembly: VideoAssembly | None = None
    cues: list[SceneCue] = Field(default_factory=list, max_length=300)
    layers: list[AudioLayer] = Field(default_factory=list, max_length=16)
    music_ducking: MusicDucking | None = None
    export_stems: bool = False
    stem_format: Literal["wav", "flac"] = "wav"
    mix_window: MixWindow | None = None
    audio_excerpt: AudioExcerpt | None = None
    commercial_audio: bool = False
    cut_index: int = Field(default=1, ge=1, lt=100)
    radius_frames: int = Field(default=45, ge=1, le=90)
    before_frames: int | None = Field(default=None, ge=1, le=90)
    after_frames: int | None = Field(default=None, ge=1, le=90)
    phase: Literal["voice", "cuts", "sound", "motion"] = "voice"
    direction: str = Field(default="", max_length=4000)
    prior_revision_id: str | None = Field(default=None, max_length=36)
    program: SceneProgram | None = None
    template: BrandCard | None = None
    selected_asset_id: str | None = Field(default=None, min_length=1, max_length=128)
    analysis_asset_id: str | None = Field(default=None, min_length=1, max_length=128)
    word_index: int | None = Field(default=None, ge=0, lt=10_000)
    word_text: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def check_operation(self):
        if self.operation not in {"claude", "scene", "template", "analyze", "correct_word", "extract_audio"} and not self.assembly:
            raise ValueError("Inclua um plano de montagem.")
        if (self.operation == "extract_audio") != (self.audio_excerpt is not None):
            raise ValueError("Selecione o material somente para extrair ou ouvir um trecho de áudio.")
        if (self.operation == "analyze") != bool(self.analysis_asset_id):
            raise ValueError("Selecione o material para a análise.")
        if self.operation == "correct_word":
            if not self.prior_revision_id or self.word_index is None or not (self.word_text or "").strip():
                raise ValueError("Informe a revisão, o índice e o texto corrigido.")
        elif self.word_index is not None or self.word_text is not None:
            raise ValueError("Use os campos de palavra somente para corrigir a transcrição.")
        if (self.operation == "scene") != (self.program is not None):
            raise ValueError("Inclua o programa somente ao renderizar uma cena.")
        if (self.operation == "template") != (self.template is not None):
            raise ValueError("Selecione o modelo e os dados da cartela.")
        if self.operation == "preview" and self.cut_index >= len(self.assembly.clips):
            raise ValueError("A emenda precisa ficar entre dois clipes.")
        if self.operation == "mix" and not self.layers:
            raise ValueError("Inclua pelo menos uma faixa de som.")
        if self.operation == "mix" and any(layer.offset_frames >= self.assembly.duration_frames
                                           for layer in self.layers):
            raise ValueError("O início da faixa precisa estar dentro da montagem.")
        if self.export_stems and self.operation != "mix":
            raise ValueError("As faixas separadas são exportadas junto à mixagem.")
        if self.mix_window and (self.operation != "mix" or self.export_stems
                                or self.mix_window.end_frame > self.assembly.duration_frames):
            raise ValueError("A prévia precisa estar dentro da montagem e usa apenas a faixa master.")
        if self.music_ducking and (
            self.operation != "mix"
            or not ({"voice"} | self.music_ducking.roles) <= {layer.role for layer in self.layers}
        ):
            raise ValueError("A redução automática precisa de faixas separadas de voz e dos grupos escolhidos.")
        if self.operation == "remaster" and (
            len(self.assembly.clips) != 1 or self.assembly.clips[0].start_frame
            or not self.assembly.audio_asset_id or self.assembly.captions
        ):
            raise ValueError("Informe um vídeo completo e uma mixagem para substituir o áudio.")
        if self.operation == "decision":
            if not self.prior_revision_id or not self.selected_asset_id or not self.direction.strip():
                raise ValueError("Informe a mixagem escolhida e a justificativa.")
            if self.assembly.audio_asset_id != self.selected_asset_id:
                raise ValueError("A montagem precisa usar a mixagem escolhida.")
        return self


def scene_timing(assembly, cues):
    ranges = []
    for index, (start, end) in enumerate(assembly.clip_ranges()):
        notes = [
            {
                **cue.model_dump(by_alias=True, mode="json"),
                "durationFrames": cue.end_frame - cue.start_frame,
                "beforeFrames": max(0, start - cue.start_frame),
                "afterFrames": max(0, cue.end_frame - end),
                "holdFrames": max(0, end - cue.end_frame),
                **measured_timing(cue, start, end),
            }
            for cue in cues if cue.clip_index == index
        ]
        ranges.append({"clipIndex": index, "startFrame": start, "endFrame": end, "cues": notes})
    if any(cue.clip_index >= len(ranges) for cue in cues):
        raise ValueError("direction_cue_scene_missing")
    return {"frameRate": FPS, "totalFrames": assembly.duration_frames, "scenes": ranges}


def measured_timing(cue, start, end):
    if cue.start_ms is None:
        return {}
    start_ms = round(start * 1000 / FPS)
    end_ms = round(end * 1000 / FPS)
    return {
        "durationMs": cue.end_ms - cue.start_ms,
        "beforeMs": max(0, start_ms - cue.start_ms),
        "afterMs": max(0, cue.end_ms - end_ms),
        "holdMs": max(0, end_ms - cue.end_ms),
    }


def cut_window(assembly, cut_index, radius, *, before=None, after=None):
    cut = sum(clip.duration_frames for clip in assembly.clips[:cut_index])
    start = max(0, cut - (before or radius))
    end = min(sum(clip.duration_frames for clip in assembly.clips), cut + (after or radius))
    clips = []
    position = 0
    for clip in assembly.clips:
        clip_end = position + clip.duration_frames
        left, right = max(position, start), min(clip_end, end)
        if right > left:
            clips.append(clip.model_copy(update={
                "start_frame": clip.start_frame + left - position,
                "duration_frames": right - left,
            }))
        position = clip_end
    return assembly.model_copy(update={"clips": clips}), start, end, cut
