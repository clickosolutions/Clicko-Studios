from typing import Annotated, Literal

from pydantic import UUID4, Field, HttpUrl, StringConstraints, model_validator

from .contracts import SHA256_PATTERN, StudioContract
from .video_assembly import VideoAssembly
from .video_direction import AudioLayer, AudioRole, MixWindow, MusicDucking, SceneCue

EditorialRole = Literal["contexto", "acao", "comparacao", "consequencia", "revelacao", "retorno"]
EvidenceClock = Literal["source", "cut"]
ReviewDecision = Literal["preserve", "reconsider", "insufficient"]


class SceneEvidenceWindow(StudioContract):
    asset_id: str = Field(min_length=1, max_length=128)
    start_ms: int = Field(ge=0)
    end_ms: int = Field(gt=0)

    @model_validator(mode="after")
    def validate_window(self):
        if not 0 < self.end_ms - self.start_ms <= 30_000:
            raise ValueError("sequence_invalid_window")
        return self


class SceneEvidence(SceneEvidenceWindow):
    checksum: str = Field(pattern=SHA256_PATTERN)


class ScriptExcerptRef(StudioContract):
    id: UUID4
    version: int = Field(ge=1)


class ScriptExcerptText(StudioContract):
    id: UUID4
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class ScriptExcerpt(ScriptExcerptText):
    version: int = Field(ge=1)


class SceneScript(StudioContract):
    schema_version: Literal[1] = 1
    items: list[ScriptExcerpt] = Field(default_factory=list, max_length=100)


class SaveScriptExcerpt(StudioContract):
    expected_revision: int = Field(ge=1)
    excerpt: ScriptExcerptText


class AssemblyDraft(StudioContract):
    schema_version: Literal[1] = 1
    assembly: VideoAssembly
    cues: list[SceneCue] = Field(default_factory=list, max_length=300)
    checksums: dict[str, str]


class SaveAssemblyDraft(StudioContract):
    expected_revision: int = Field(ge=1)
    assembly: VideoAssembly
    cues: list[SceneCue] = Field(default_factory=list, max_length=300)


class SceneReferenceOrigin(StudioContract):
    provider: Literal["wikimedia_commons"] = "wikimedia_commons"
    author: Annotated[str, StringConstraints(max_length=200)] = ""
    license: Annotated[str, StringConstraints(max_length=120)] = ""
    license_url: HttpUrl | None = None


class SearchSceneReferences(StudioContract):
    gap: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    role: EditorialRole | None = None
    terms: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)] | None = None
    media: Literal["visual", "audio"] = "visual"


class SceneExternalReference(StudioContract):
    id: UUID4
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    url: HttpUrl
    usage: Literal["reference_only", "pending", "permission_noted"]
    usage_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    origin: SceneReferenceOrigin | None = None

    @model_validator(mode="after")
    def validate_usage(self):
        if self.url.username is not None or self.url.password is not None:
            raise ValueError("scene_reference_url_credentials")
        if self.origin and self.origin.license_url and (self.origin.license_url.username or self.origin.license_url.password):
            raise ValueError("scene_reference_url_credentials")
        if self.usage == "permission_noted" and not self.usage_note:
            raise ValueError("scene_reference_usage_note_required")
        return self


class SceneAlternativeInput(StudioContract):
    id: UUID4
    evidence: SceneEvidence
    clock: EvidenceClock = "source"
    role: EditorialRole | None = None
    shows: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    missing: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""


class SceneAlternative(SceneAlternativeInput):
    title: str
    provenance: str | None = None


class SceneReadingWindow(StudioContract):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(gt=0)


class SceneShotInput(StudioContract):
    id: UUID4
    alternative_id: UUID4
    start_ms: int = Field(ge=0)
    end_ms: int = Field(gt=0)
    role: EditorialRole
    visible_state: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    reading_window: SceneReadingWindow | None = None
    cue: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    continuity_note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = Field(
        default="", exclude_if=lambda value: not value,
    )
    timeline_item_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)] | None = Field(
        default=None, exclude_if=lambda value: value is None,
    )

    @model_validator(mode="after")
    def validate_ranges(self):
        if not 0 < self.end_ms - self.start_ms <= 30_000:
            raise ValueError("scene_shot_invalid_window")
        if self.reading_window and not self.start_ms <= self.reading_window.start_ms < self.reading_window.end_ms <= self.end_ms:
            raise ValueError("scene_shot_invalid_reading_window")
        return self


class SceneShotSource(StudioContract):
    evidence: SceneEvidence
    clock: EvidenceClock
    title: str


class SceneShot(SceneShotInput):
    source: SceneShotSource


class SaveSceneShot(SceneShotInput):
    expected_evidence: SceneEvidence
    expected_clock: EvidenceClock


class SceneCoverageIntent(StudioContract):
    mode: Literal["continuous_action", "process", "motif"]
    anchor: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    required_roles: list[EditorialRole] = Field(min_length=1, max_length=6)

    @model_validator(mode="after")
    def validate_roles(self):
        if len(self.required_roles) != len(set(self.required_roles)):
            raise ValueError("scene_coverage_duplicate_role")
        return self


class SaveSceneCoverage(StudioContract):
    expected_revision: int = Field(ge=1)
    shots: list[SaveSceneShot] = Field(default_factory=list, max_length=12)
    intent: SceneCoverageIntent | None = None

    @model_validator(mode="after")
    def validate_shots(self):
        if len({shot.id for shot in self.shots}) != len(self.shots):
            raise ValueError("scene_shot_duplicate_id")
        return self


class ImportSceneReference(StudioContract):
    expected_revision: int = Field(ge=1)


class SceneMotif(StudioContract):
    key: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,79}$")]
    phase: Literal["setup", "return"]
    meaning: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class SceneEditorialPause(StudioContract):
    mode: Literal["anticipation", "comparison"]
    question_marker_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    resume_marker_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]

    @model_validator(mode="after")
    def validate_markers(self):
        if self.question_marker_id == self.resume_marker_id:
            raise ValueError("scene_pause_markers_must_differ")
        return self


class SceneEditorialDecision(StudioContract):
    familiar_state: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    open_question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    inference_limit: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    proof_marker_id: Annotated[str, StringConstraints(min_length=1, max_length=120)] | None = None
    answer_marker_id: Annotated[str, StringConstraints(min_length=1, max_length=120)] | None = None
    text_item_id: Annotated[str, StringConstraints(min_length=1, max_length=120)] | None = None
    motif: SceneMotif | None = None
    pause: SceneEditorialPause | None = Field(default=None, exclude_if=lambda value: value is None)


ActionPhrase = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]


class SceneActionObservation(StudioContract):
    subject: ActionPhrase
    action: ActionPhrase
    initial_state: ActionPhrase | None = None
    result: ActionPhrase | None = None


class SceneActionRequirement(SceneActionObservation):
    initial_state: ActionPhrase
    result: ActionPhrase


DirectionText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class SceneStyleFrame(StudioContract):
    phase: Literal["setup", "turn", "payoff"]
    description: DirectionText
    asset_id: str | None = Field(default=None, min_length=1, max_length=128)
    checksum: str | None = Field(default=None, pattern=SHA256_PATTERN)
    at_ms: int | None = Field(default=None, ge=0, le=86_400_000)

    @model_validator(mode="after")
    def validate_source(self):
        if (self.asset_id is None) != (self.checksum is None) or (self.at_ms is not None and self.asset_id is None):
            raise ValueError("scene_style_frame_source_required")
        return self


class SceneCompositionSource(StudioContract):
    kind: Literal["layers", "program"]
    revision_id: UUID4


class SceneArtOption(StudioContract):
    id: UUID4
    title: ActionPhrase
    approach: Literal["2d", "3d", "capture", "generated", "hybrid"]
    action: DirectionText
    reaction: DirectionText
    point_of_view: DirectionText
    brand_role: DirectionText
    style_frames: list[SceneStyleFrame] = Field(default_factory=list, max_length=6)
    reference_decision: str = Field(default="", max_length=500)
    original_application: str = Field(default="", max_length=500)
    composition_source: SceneCompositionSource | None = None


class SceneArtDirection(StudioContract):
    options: list[SceneArtOption] = Field(default_factory=list, max_length=4)
    selected_option_id: UUID4 | None = None
    choice_reason: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def validate_selection(self):
        identifiers = {option.id for option in self.options}
        if len(identifiers) != len(self.options) or (self.selected_option_id and self.selected_option_id not in identifiers):
            raise ValueError("scene_art_invalid_selection")
        return self


class SceneMotionProgression(StudioContract):
    inherited_state: DirectionText
    visible_change: DirectionText
    consequence: DirectionText
    framing_reason: DirectionText


class SceneDirectionIntent(StudioContract):
    expectation: DirectionText
    discovery: DirectionText
    evidence_to_see: DirectionText
    material_to_find: str = Field(default="", max_length=500)
    rhythm_and_sound: str = Field(default="", max_length=500)
    viewing_question: DirectionText
    reference_decision: str = Field(default="", max_length=500)
    motion_progression: SceneMotionProgression | None = Field(default=None, exclude_if=lambda value: value is None)


class SceneCardDraft(StudioContract):
    id: UUID4
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    discovery: str = Field(default="", max_length=1000)
    visual_proof: str = Field(default="", max_length=1000)
    direction: str = Field(default="", max_length=1000)
    editorial_role: EditorialRole | None = None
    material_gap: str = Field(default="", max_length=500)
    evidence_clock: EvidenceClock = "source"
    external_references: list[SceneExternalReference] = Field(default_factory=list, max_length=12)
    visual_anchor: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] = ""
    timeline_item_ids: list[Annotated[str, StringConstraints(min_length=1, max_length=120)]] = Field(
        default_factory=list, max_length=32,
    )
    proof_hold_frames: int | None = Field(default=None, ge=1, le=18_000)
    motion_layer_id: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,80}$")] | None = Field(
        default=None, exclude_if=lambda value: value is None,
    )
    editorial_decision: SceneEditorialDecision | None = Field(default=None, exclude_if=lambda value: value is None)
    action_requirement: SceneActionRequirement | None = Field(default=None, exclude_if=lambda value: value is None)
    observed_action: SceneActionObservation | None = Field(default=None, exclude_if=lambda value: value is None)
    art_direction: SceneArtDirection | None = Field(default=None, exclude_if=lambda value: value is None)
    direction_intent: SceneDirectionIntent | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def validate_references(self):
        if len({item.id for item in self.external_references}) != len(self.external_references):
            raise ValueError("scene_reference_duplicate_id")
        if len(set(self.timeline_item_ids)) != len(self.timeline_item_ids):
            raise ValueError("scene_timeline_item_duplicate_id")
        return self


class SceneCardInput(SceneCardDraft):
    evidence: SceneEvidenceWindow | None = None
    script: ScriptExcerptRef | None = None
    alternatives: list[SceneAlternativeInput] = Field(default_factory=list, max_length=6)

    @model_validator(mode="after")
    def validate_alternatives(self):
        if len({item.id for item in self.alternatives}) != len(self.alternatives):
            raise ValueError("scene_alternative_duplicate_id")
        return self


class SoundSilence(StudioContract):
    start_frame: int = Field(ge=0, lt=18_000)
    end_frame: int = Field(ge=1, le=18_000)
    purpose: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]

    @model_validator(mode="after")
    def validate_interval(self):
        if self.end_frame <= self.start_frame:
            raise ValueError("O intervalo de silêncio precisa terminar depois do início.")
        return self


class SoundAnchor(StudioContract):
    source_frame: int | None = Field(default=None, ge=0, le=324_000, exclude_if=lambda value: value is None)
    source_microseconds: int | None = Field(
        default=None, ge=0, le=86_400_000_000, exclude_if=lambda value: value is None,
    )
    shot_id: UUID4 | None = None
    cue: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]

    @model_validator(mode="after")
    def validate_source_clock(self):
        if (self.source_frame is None) == (self.source_microseconds is None):
            raise ValueError("direction_sound_anchor_source_clock_required")
        return self


class SoundEventAnchor(StudioContract):
    marker_id: str = Field(min_length=1, max_length=120)
    offset_frames: int = Field(default=0, ge=-18_000, le=18_000)
    cue: str = Field(default="", max_length=240)


class SceneSoundLayer(AudioLayer):
    anchor: SoundAnchor | None = None
    event_anchor: SoundEventAnchor | None = None

    @model_validator(mode="after")
    def validate_event_anchor(self):
        if self.event_anchor and (self.anchor or self.offset_frames):
            raise ValueError("direction_sound_event_anchor_conflict")
        return self


class SceneVoiceLine(StudioContract):
    text: str = Field(min_length=1, max_length=1000)
    intention: str = Field(default="", max_length=240)
    emphasis: str = Field(default="", max_length=240)
    pronunciation: str = Field(default="", max_length=240)
    pause_after_frames: int = Field(default=0, ge=0, le=900)
    take_asset_ids: list[Annotated[str, StringConstraints(min_length=1, max_length=128)]] = Field(
        default_factory=list, max_length=2,
    )
    selected_take_asset_id: str | None = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def validate_takes(self):
        if len(set(self.take_asset_ids)) != len(self.take_asset_ids):
            raise ValueError("direction_voice_take_duplicate")
        if self.selected_take_asset_id and self.selected_take_asset_id not in self.take_asset_ids:
            raise ValueError("direction_voice_take_not_listed")
        return self


class SceneSoundPlan(StudioContract):
    intent: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    focus: str = Field(default="", max_length=500)
    continuity: str = Field(default="", max_length=500)
    voice_direction: str = Field(default="", max_length=1000)
    voice_lines: list[SceneVoiceLine] = Field(default_factory=list, max_length=30)
    layers: list[SceneSoundLayer] = Field(default_factory=list, max_length=16)
    silence: list[SoundSilence] = Field(default_factory=list, max_length=12)
    guide_ids: list[Annotated[str, StringConstraints(pattern=r"^som/[a-z0-9-]+$", max_length=90)]] = Field(
        default_factory=list, max_length=12,
    )


class SceneSoundRevision(SceneSoundPlan):
    assembly_fingerprint: str | None = Field(default=None, pattern=SHA256_PATTERN)
    timeline_fingerprint: str | None = Field(default=None, pattern=SHA256_PATTERN)
    script_version: int | None = Field(default=None, ge=1)
    evidence_checksum: str | None = Field(default=None, pattern=SHA256_PATTERN)
    source_checksums: dict[str, str] = Field(default_factory=dict, max_length=76)
    anchor_sources: dict[int, SceneEvidence] = Field(default_factory=dict, max_length=16)


class SaveSceneSound(StudioContract):
    expected_revision: int = Field(ge=1)
    plan: SceneSoundPlan


class RenderSceneSound(StudioContract):
    expected_revision: int = Field(ge=1)
    window: MixWindow | None = None
    export_stems: bool = False
    commercial_audio: bool = False
    music_ducking: MusicDucking | None = None
    timeline_audio_roles: dict[Annotated[str, StringConstraints(min_length=1, max_length=120)], AudioRole] = Field(
        default_factory=dict, max_length=16, exclude_if=lambda value: not value,
    )


class SceneCard(SceneCardDraft):
    evidence: SceneEvidence | None = None
    script: ScriptExcerpt | None = None
    alternatives: list[SceneAlternative] = Field(default_factory=list, max_length=6)
    shots: list[SceneShot] = Field(default_factory=list, max_length=12)
    coverage_intent: SceneCoverageIntent | None = Field(default=None, exclude_if=lambda value: value is None)
    sound: SceneSoundRevision | None = None


class SceneCards(StudioContract):
    schema_version: Literal[1] = 1
    items: list[SceneCard] = Field(default_factory=list, max_length=100)


class SaveSceneCard(StudioContract):
    expected_revision: int = Field(ge=1)
    card: SceneCardInput
    attach_from_library: bool = False
    candidate_checksum: str | None = Field(default=None, pattern=SHA256_PATTERN)


class InspectScenePauseSound(StudioContract):
    expected_revision: int = Field(ge=1)
    asset_id: str = Field(min_length=1, max_length=128)
    checksum: str = Field(pattern=SHA256_PATTERN)
    signal: Literal["mix", "voice", "music", "effects", "ambience"] = "mix"
    source_pause_start_ms: int = Field(ge=0, le=86_400_000)
    before_ms: int = Field(ge=100, le=6000)
    after_ms: int = Field(ge=100, le=6000)
    minimum_drop_db: float | None = Field(default=None, ge=0, le=90, allow_inf_nan=False)


class SceneScreenText(StudioContract):
    start_ms: int = Field(ge=0)
    end_ms: int = Field(gt=0)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class SceneReviewMoment(StudioContract):
    id: UUID4
    at_ms: int = Field(ge=0)
    kind: Literal["cue", "proof", "turn", "return"]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class SaveSceneReview(StudioContract):
    id: UUID4
    expected_revision: int = Field(ge=1)
    evidence: SceneEvidence
    clock: EvidenceClock = "source"
    screen_text: list[SceneScreenText] = Field(default_factory=list, max_length=100)
    moments: list[SceneReviewMoment] = Field(default_factory=list, max_length=30)
    observation: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""
    decision: ReviewDecision | None = None

    @model_validator(mode="after")
    def validate_review(self):
        if not self.screen_text and not self.moments and not self.observation and self.decision is None:
            raise ValueError("scene_review_empty")
        if any(not self.evidence.start_ms <= note.start_ms < note.end_ms <= self.evidence.end_ms
               for note in self.screen_text):
            raise ValueError("scene_review_annotation_outside_window")
        if any(not self.evidence.start_ms <= moment.at_ms <= self.evidence.end_ms for moment in self.moments):
            raise ValueError("scene_review_moment_outside_window")
        if len({moment.id for moment in self.moments}) != len(self.moments):
            raise ValueError("scene_review_moment_duplicate_id")
        self.moments.sort(key=lambda moment: moment.at_ms)
        return self


class ProductionBudget(StudioContract):
    cap_microusd: int = Field(ge=0, le=1_000_000_000)


class SaveProductionBudget(ProductionBudget):
    expected_revision: int = Field(ge=1)


class VideoPlanningPatch(StudioContract):
    scene_cards: SceneCards | None = None
    scene_script: SceneScript | None = None
    assembly_draft: AssemblyDraft | None = None
    production_budget: ProductionBudget | None = None
