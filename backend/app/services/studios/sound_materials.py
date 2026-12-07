"""Licensed workspace audio and project audio candidates."""

from sqlalchemy import select

from ...models import LibraryAsset
from .editing_resources import analysis_only
from .scene_materials import resource_metadata
from .scene_reference_intake import BINDING, ensure_project_usage
from .scene_reference_search import words


def eligible_workspace_audio(workspace_id):
    return select(LibraryAsset).where(
        LibraryAsset.workspace_id == workspace_id, LibraryAsset.lifecycle_status == "active",
        LibraryAsset.storage_key.is_not(None), LibraryAsset.media_type.startswith("audio/"),
    )


def attachable(asset):
    meta = asset.object_metadata or {}
    return bool(resource_metadata(asset).get("usageEvidence") and not meta.get(BINDING)
                and meta.get("rightsStatus") != "restricted" and not analysis_only(asset))


def search(contract, assets, query, *, pool=(), role=None, min_duration_ms=None, without_voice=False):
    refs = {item.id: item for item in contract.assets}
    terms = set(words(query))
    candidates = {**{asset.id: asset for asset in pool if attachable(asset)}, **assets}
    items = []
    for asset in candidates.values():
        if not (asset.media_type or "").startswith(("audio/", "video/")):
            continue
        meta = resource_metadata(asset)
        if meta.get("licensedDocumentId") not in (None, contract.document_id):
            continue
        inspection = (asset.object_metadata or {}).get("audioInspection") or {}
        traits = meta.get("audioTraits") or {}
        if role and (traits.get("role") or {"music": "music", "sound_effect": "effects"}.get(meta.get("kind"))) != role:
            continue
        if without_voice and traits.get("hasVoice") is not False:
            continue
        start = inspection.get("sourceStartMs")
        end = inspection.get("sourceEndMs")
        duration = end - start if type(start) is int and type(end) is int and 0 <= start < end else None
        technical_duration = (meta.get("technical") or {}).get("durationMicroseconds")
        if duration is None and type(technical_duration) is int and technical_duration > 0:
            duration = technical_duration // 1000
        if min_duration_ms is not None and (duration is None or duration < min_duration_ms):
            continue
        tokens = set(words(" ".join((asset.title, " ".join(asset.tags or []),
                                    str(meta.get("description", "")), str(meta.get("editorialFunction", "")),
                                    str(traits.get("texture", "")), str(traits.get("instrumentation", ""))))))
        matched = sorted(terms & tokens)
        if terms and not matched:
            continue
        rights = refs[asset.id].rights_status if asset.id in refs else "unknown"
        access = "linked" if asset.id in assets else "attach"
        if access == "attach":
            rights = "verified"
        try:
            ensure_project_usage(contract, asset)
        except ValueError:
            rights = "restricted"
        if analysis_only(asset) or (asset.object_metadata or {}).get("rightsStatus") == "restricted":
            rights = "restricted"
        items.append({"assetId": asset.id, "title": asset.title, "checksum": asset.checksum_sha256,
                      "mediaType": asset.media_type, "rightsStatus": rights, "access": access, "catalog": meta,
                      "audioInspection": inspection or None, "durationMs": duration,
                      "useOriginalAudio": asset.media_type.startswith("video/"), "matchedTerms": matched})
    items.sort(key=lambda item: (item["rightsStatus"] == "restricted", -len(item["matchedTerms"]), item["title"]))
    return items[:30]
