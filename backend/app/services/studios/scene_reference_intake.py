"""Import the original Commons file after its use is recorded on the scene card."""

import hashlib
import json
import re
import time
from datetime import UTC, date, datetime
from urllib.parse import urlsplit

from ...domain.studios.editing_resources import ResourceMetadataV1
from ...domain.studios.scene_cards import SceneCards
from ...providers.studios.resource_download import download_resource
from .craft_material_search import commons_file_info
from .scene_reference_search import declared_origin

MEDIA_KINDS = {
    "video/webm": "video", "video/mp4": "video", "image/png": "image", "image/jpeg": "image", "image/webp": "image",
    "audio/wav": "sound_effect", "audio/x-wav": "sound_effect", "audio/mpeg": "sound_effect",
    "audio/flac": "sound_effect", "audio/x-flac": "sound_effect", "audio/ogg": "sound_effect",
    "application/ogg": "sound_effect",
}
MAX_BYTES = 100 * 1024 * 1024
BINDING = "sceneReferenceBinding"


def fingerprint(reference):
    evidence = reference.model_dump(mode="json", exclude={"title"})
    return hashlib.sha256(json.dumps(evidence, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def binding(document_id, card_id, reference):
    return {"documentId": document_id, "cardId": str(card_id), "referenceId": str(reference.id),
            "fingerprint": fingerprint(reference)}


def current_binding(contract, saved):
    if not isinstance(saved, dict) or saved.get("documentId") != contract.document_id:
        return False
    cards = SceneCards.model_validate(contract.composition.narrative.get("sceneCards", {}))
    for card in cards.items:
        if str(card.id) != saved.get("cardId"):
            continue
        return any(str(ref.id) == saved.get("referenceId") and ref.usage == "permission_noted"
                   and fingerprint(ref) == saved.get("fingerprint") for ref in card.external_references)
    return False


def ensure_project_usage(contract, asset):
    metadata = asset.object_metadata or {}
    saved = metadata.get(BINDING)
    if saved and (not current_binding(contract, saved) or not any(item.id == asset.id for item in contract.assets)):
        raise ValueError("scene_reference_permission_required")
    resource = metadata.get("editingResource") or {}
    scope = resource.get("licensedDocumentId")
    end = resource.get("licenseExpiresOn")
    try:
        expired = bool(end and date.fromisoformat(end) < datetime.now(UTC).date())
    except (TypeError, ValueError):
        expired = True
    if (scope and scope != contract.document_id) or expired:
        raise ValueError("scene_reference_permission_required")


def prepare(reference, destination):
    if reference.usage != "permission_noted":
        raise ValueError("scene_reference_permission_required")
    url = str(reference.url)
    match = re.fullmatch(r"https://commons\.wikimedia\.org/\?curid=([1-9][0-9]{0,11})", url)
    if not match:
        raise ValueError("scene_reference_provider_unsupported")
    try:
        info = commons_file_info(int(match[1]), time.monotonic() + 10)
    except ValueError as error:
        raise ValueError("scene_reference_provider_unavailable") from error
    if not info or info.get("mime") not in MEDIA_KINDS:
        raise ValueError("scene_reference_format_unsupported")
    size = info.get("size")
    if not isinstance(size, int) or not 0 < size <= MAX_BYTES:
        raise ValueError("scene_reference_file_size_invalid")
    origin = declared_origin(info)
    if not origin.license or reference.origin and origin != reference.origin:
        raise ValueError("scene_reference_license_changed")
    file_url = info.get("url", "")
    parts = urlsplit(file_url)
    if parts.scheme != "https" or parts.netloc != "upload.wikimedia.org" or not parts.path.startswith("/wikipedia/commons/"):
        raise ValueError("scene_reference_provider_unsupported")
    sha1 = info.get("sha1", "")
    if not re.fullmatch(r"[0-9a-f]{40}", sha1):
        raise ValueError("scene_reference_file_version_unavailable")
    downloaded_url = download_resource(file_url, destination, ["upload.wikimedia.org"], max_bytes=MAX_BYTES)
    with destination.open("rb") as stream:
        if destination.stat().st_size != size or hashlib.file_digest(stream, "sha1").hexdigest() != sha1:
            raise ValueError("scene_reference_file_changed")

    license_line = f"Wikimedia Commons · {origin.author or 'Autoria não informada'} · {origin.license}"
    if origin.license_url:
        license_line += f" · {origin.license_url}"
    metadata = ResourceMetadataV1(kind=MEDIA_KINDS[info["mime"]], source_url=url,
        usage_evidence=f"{reference.usage_note}\n{license_line}", tags=["wikimedia-commons"], version=sha1)
    return metadata, {"origin": origin.model_dump(mode="json", by_alias=True), "pageUrl": url,
                      "mediaUrl": downloaded_url, "sourceSha1": sha1, "usageNote": reference.usage_note}
