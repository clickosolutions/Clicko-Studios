"""Workspace video search over catalog descriptions and saved scene annotations."""

import re
import unicodedata

from pydantic import ValidationError
from sqlalchemy import select

from ...domain.studios.scene_cards import SceneAlternative, SceneCards
from ...models import CreativeDocument, LibraryAsset
from .asset_read_projection import project_assets
from .editing_resources import analysis_only, resource_tokens
from .scene_reference_intake import BINDING, current_binding

ROLE_TERMS = {
    "contexto": {"contexto", "situacao", "ambiente"},
    "acao": {"acao", "gesto", "movimento"},
    "comparacao": {"comparacao", "comparar", "contraste"},
    "consequencia": {"consequencia", "reacao", "resultado"},
    "revelacao": {"revelacao", "revelar", "virada"},
    "retorno": {"retorno", "fechamento", "retomada"},
}
COMMON_TERMS = {"este", "esta", "isso", "dos", "das", "nos", "nas", "mesmo", "pela", "pelo", "aos", "ainda"}
ACTION_CONNECTORS = COMMON_TERMS | {"a", "as", "da", "de", "do", "e", "em", "na", "no", "o", "os", "para", "com", "um", "uma"}
ACTION_NEGATIONS = {"nao", "sem", "nunca"}
REGULAR_PLURAL = re.compile(r"([aeiou])s$")


def eligible_library_video(workspace_id):
    return select(LibraryAsset).where(
        LibraryAsset.workspace_id == workspace_id,
        LibraryAsset.lifecycle_status == "active",
        LibraryAsset.storage_key.is_not(None),
        LibraryAsset.media_type.startswith("video/"),
    )


def resource_metadata(asset):
    value = (asset.object_metadata or {}).get("editingResource")
    return value if isinstance(value, dict) else {}


def video_access(asset, project_ids, restricted_ids):
    metadata = asset.object_metadata or {}
    if (asset.id in restricted_ids or metadata.get("rightsStatus") == "restricted" or analysis_only(asset)
            or metadata.get(BINDING) and asset.id not in project_ids):
        return "reference"
    if metadata.get("derivation") and metadata.get("visualReview") != "passed":
        return "review_required"
    if asset.id in project_ids:
        return "linked"
    if resource_metadata(asset).get("usageEvidence"):
        return "attach"
    return "usage_required"


def restricted_asset_ids(contract):
    return {asset.id for asset in contract.assets if asset.rights_status == "restricted"
            or asset.provenance.get(BINDING) and not current_binding(contract, asset.provenance[BINDING])}


def comparison_assets(db, workspace_id, alternatives):
    ids = {item.evidence.asset_id for item in alternatives}
    if not ids:
        return {}
    return {asset.id: asset for asset in db.scalars(eligible_library_video(workspace_id).where(LibraryAsset.id.in_(ids)))}


def alternative_snapshot(item, asset):
    metadata = resource_metadata(asset)
    provenance = metadata.get("sourceUrl") or metadata.get("source_url")
    return SceneAlternative(**item.model_dump(), title=asset.title, provenance=provenance if isinstance(provenance, str) else None)


def comparison_access(item, assets, project_ids, restricted):
    asset = assets.get(item.evidence.asset_id)
    if not asset:
        return "unavailable"
    if asset.checksum_sha256 != item.evidence.checksum:
        return "changed"
    return video_access(asset, project_ids, restricted)


def search_terms(value):
    terms = resource_tokens(value) - COMMON_TERMS
    normalized = {REGULAR_PLURAL.sub(r"\1", term) if len(term) >= 5 else term for term in terms}
    return normalized | set(re.findall(r"\b[0-9]+\b", value))


def action_terms(value):
    normalized = unicodedata.normalize("NFKD", value.casefold()).encode("ascii", "ignore").decode()
    tokens = set(re.findall(r"[a-z0-9]+", normalized)) - ACTION_CONNECTORS
    return {REGULAR_PLURAL.sub(r"\1", token) if len(token) >= 5 else token for token in tokens}


def action_fit(requirement, observed):
    required = requirement.model_dump(by_alias=True)
    annotation = observed.model_dump(by_alias=True, exclude_none=True) if observed else {}
    matched = []
    for field, value in required.items():
        expected = action_terms(value)
        actual = action_terms(annotation.get(field, ""))
        if expected and expected <= actual and expected & ACTION_NEGATIONS == actual & ACTION_NEGATIONS:
            matched.append(field)
    missing = [field for field in required if field not in matched]
    status = "unverified"
    if annotation:
        status = "annotation_match" if not missing else "partial" if matched else "context_only"
    return {
        "status": status,
        "matchedFields": matched, "missingFields": missing, "observation": annotation or None,
    }


def action_search_summary(requirement, items):
    matches = [item for item in items if item["actionFit"]["status"] == "annotation_match"]
    usable = any(item["access"] in {"linked", "attach"} for item in matches)
    return {"requirement": requirement.model_dump(by_alias=True),
            "status": "candidate_available" if usable else "candidate_unavailable" if matches else "missing_evidence"}


def annotations(db, workspace_id, assets):
    path = CreativeDocument.canonical_document["composition"]["narrative"]["sceneCards"]
    rows = db.execute(select(CreativeDocument.id, CreativeDocument.title, path.label("cards")).where(
        CreativeDocument.workspace_id == workspace_id,
    ).execution_options(yield_per=100))
    for document_id, title, raw in rows:
        if not raw:
            continue
        try:
            cards = SceneCards.model_validate(raw)
        except ValidationError:
            continue
        for card in cards.items:
            window = card.evidence
            asset = assets.get(window.asset_id) if window else None
            if asset and window.checksum == asset.checksum_sha256:
                yield document_id, title, card, asset


def search(db, document, project_ids, restricted_ids, query, role, exclude_card, project_only, *, requirement=None):
    statement = eligible_library_video(document.workspace_id)
    if project_only:
        statement = statement.where(LibraryAsset.id.in_(project_ids))
    projection = project_assets(db, statement, [
        ("editingResource",), ("usageRole",), ("craftReferenceEvidence",), ("rightsStatus",),
        ("derivation",), ("visualReview",), (BINDING,),
    ])
    items = projection if projection is not None else db.scalars(statement).yield_per(100)
    assets = {asset.id: asset for asset in items if asset.checksum_sha256}
    terms = search_terms(query)
    if requirement is not None:
        for value in requirement.model_dump().values():
            terms |= search_terms(value)
    candidates = []

    def add(asset, description, function, matched, score, window=None, source_title=None,
            editorial_role=None, clock=None, observed=None):
        fit = action_fit(requirement, observed) if requirement is not None else None
        if terms and not matched and not (fit and fit["matchedFields"]):
            return
        candidate = {
            "assetId": asset.id, "title": asset.title, "description": description, "editorialFunction": function,
            "editorialRole": editorial_role, "matchedTerms": sorted(matched), "score": score,
            "evidenceSource": "scene_card" if window else "catalog",
            "sourceTitle": source_title, "access": video_access(asset, project_ids, restricted_ids),
            "checksum": asset.checksum_sha256,
            "provenance": resource_metadata(asset).get("sourceUrl") or resource_metadata(asset).get("source_url"),
            "window": window, "evidenceClock": clock,
        }
        if fit is not None:
            candidate["actionFit"] = fit
        candidates.append(candidate)

    for asset in assets.values():
        data = resource_metadata(asset)
        function = str(data.get("editorialFunction") or data.get("editorial_function") or "")
        if role and not (resource_tokens(function) & ROLE_TERMS[role]):
            continue
        description = str(data.get("description") or "")
        title_matches = terms & search_terms(asset.title)
        function_matches = terms & search_terms(function)
        fields = ("framing", "focalPoint", "focal_point", "motionDescription", "motion_description",
                  "negativeSpace", "negative_space")
        notes = " ".join([description, *(asset.tags or []), *(str(data.get(field, "")) for field in fields)])
        notes_matches = terms & search_terms(notes)
        score = 4 * len(title_matches) + 3 * len(function_matches) + len(notes_matches)
        add(asset, description, function, title_matches | function_matches | notes_matches, score, editorial_role=role)

    for source_id, source_title, card, asset in annotations(db, document.workspace_id, assets):
        if (exclude_card and source_id == document.id and str(card.id) == exclude_card
                or role and role != card.editorial_role):
            continue
        proof_matches = terms & search_terms(card.visual_proof)
        context_matches = terms & search_terms(" ".join((card.title, card.discovery, card.direction)))
        score = 5 * len(proof_matches) + 2 * len(context_matches)
        add(asset, card.visual_proof, card.title, proof_matches | context_matches, score,
            card.evidence.model_dump(by_alias=True), source_title, card.editorial_role, card.evidence_clock,
            card.observed_action)

    def action_order(item):
        if requirement is None:
            return ()
        fit = item["actionFit"]
        return (fit["status"] != "annotation_match", item["access"] not in {"linked", "attach"},
                -len(fit["matchedFields"]))

    candidates.sort(key=lambda item: (
        *action_order(item),
        -item["score"], item["evidenceSource"] != "scene_card", item["access"] != "linked",
        item["title"].casefold(), item["assetId"], (item["window"] or {}).get("startMs", 0),
        item["editorialFunction"], item["description"], item["sourceTitle"] or "",
    ))
    unique = {}
    for item in candidates:
        window = item["window"] or {}
        key = (item["assetId"], window.get("startMs"), window.get("endMs"))
        unique.setdefault(key, item)
    return list(unique.values())[:12]
