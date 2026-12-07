"""Read-only discovery of tracks offered for professional licensing."""

import json

import httpx

from ...config import get_settings
from .scene_reference_search import license_link

ENDPOINT = "https://api.jamendo.com/v3.0/tracks/"


def search(workspace_id, query, *, instrumental):
    settings = get_settings()
    key = settings.studio_jamendo_client_id
    if workspace_id not in settings.studio_jamendo_workspaces or not key:
        return {"available": False, "items": []}
    params = {"client_id": key.get_secret_value(), "format": "json", "prolicensing": "true",
              "include": "licenses+musicinfo", "search": query, "type": "single albumtrack", "limit": 12}
    if instrumental:
        params["vocalinstrumental"] = "instrumental"
    try:
        with httpx.Client(timeout=12, follow_redirects=False, trust_env=False) as client:
            with client.stream("GET", ENDPOINT, params=params) as response:
                response.raise_for_status()
                data = bytearray()
                for chunk in response.iter_bytes():
                    if len(data) + len(chunk) > 512_000:
                        raise ValueError("music_catalog_unavailable")
                    data.extend(chunk)
        answer = json.loads(data)
        if answer["headers"]["status"] != "success" or not isinstance(answer["results"], list):
            raise ValueError("music_catalog_unavailable")
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as error:
        raise ValueError("music_catalog_unavailable") from error
    items = []
    for track in answer["results"][:12]:
        if not isinstance(track, dict):
            continue
        identifier = str(track.get("id", ""))
        preview = license_link(str(track.get("audio", "")))
        license_url = license_link(str(track.get("license_ccurl", "")))
        commercial_url = license_link(str(track.get("prourl", "")))
        preview_allowed = (preview and preview.scheme == "https" and
                           (preview.host == "jamendo.com" or preview.host.endswith(".jamendo.com")))
        commercial_allowed = commercial_url and commercial_url.scheme == "https" and commercial_url.host == "licensing.jamendo.com"
        duration = track.get("duration")
        if not identifier.isascii() or not identifier.isdecimal() or len(identifier) > 16:
            continue
        items.append({
            "trackId": identifier, "title": str(track.get("name", ""))[:180], "author": str(track.get("artist_name", ""))[:180],
            "sourceUrl": f"https://www.jamendo.com/track/{identifier}",
            "previewUrl": str(preview) if preview_allowed else None,
            "publicLicenseUrl": str(license_url) if license_url else None,
            "commercialCatalog": str(commercial_url) if commercial_allowed else "https://licensing.jamendo.com/",
            "durationMs": duration * 1000 if type(duration) is int and duration > 0 else None,
            "rightsStatus": "license_required",
        })
    return {"available": True, "items": items}
