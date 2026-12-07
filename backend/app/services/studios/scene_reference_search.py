"""Read-only editorial suggestions from the Wikimedia Commons metadata index."""

import re
import time
import unicodedata
from html import unescape

from pydantic import HttpUrl, ValidationError

from ...domain.studios.scene_cards import SceneReferenceOrigin
from .craft_material_search import commons_file_pages

STOP_WORDS = set("uma umas para pelo pela sobre como antes depois entre onde quando mesmo mesma manter precisa visivel aparece ainda cada isso sem que dos das com por nos nas aos and the with for from into before after same showing show keep".split())
ROLE_TERMS = {
    "contexto": {"overview", "panorama", "mapa", "map", "contexto", "visao"},
    "acao": {"processo", "process", "acao", "action", "steps", "passos", "demonstracao"},
    "comparacao": {"comparacao", "comparison", "grafico", "chart", "diagram", "graph", "versus"},
    "consequencia": {"restauracao", "restoration", "resultado", "result", "change", "mudanca", "recovery", "restore"},
    "revelacao": {"transformacao", "transformation", "transicao", "transition", "reveal", "resultado"},
    "retorno": {"restauracao", "revision", "history", "historico", "return", "restore", "restoration"},
}


def words(text):
    normalized = unicodedata.normalize("NFKD", text.casefold())
    text = "".join(char for char in normalized if not unicodedata.combining(char))
    return list(dict.fromkeys(word for word in re.findall(r"[^\W_]+", text) if len(word) >= 3 and word not in STOP_WORDS))


def metadata_text(metadata, key):
    value = metadata.get(key, {}).get("value", "")
    return " ".join(unescape(re.sub(r"<[^>]*>", " ", str(value))).split())


def license_link(value):
    if value.startswith("//"):
        value = "https:" + value
    try:
        url = HttpUrl(value)
        return url if not url.username and not url.password else None
    except ValidationError:
        return None


def declared_origin(info):
    metadata = info.get("extmetadata", {})
    return SceneReferenceOrigin(author=metadata_text(metadata, "Artist")[:200], license=metadata_text(metadata, "LicenseShortName")[:120],
                                license_url=license_link(metadata_text(metadata, "LicenseUrl")))


def search(request):
    gap_words = words(request.gap)
    terms = words(request.terms) if request.terms else gap_words[:7]
    if not terms:
        raise ValueError("scene_reference_search_terms_required")
    query = " ".join(terms) if request.terms else " OR ".join(terms)
    if request.media == "audio":
        query = f"({query}) filetype:audio"
    pages = commons_file_pages(query, time.monotonic() + 10, reference_only=True)
    ranked = []
    for page in pages:
        info = next(iter(page.get("imageinfo", [])), {})
        mime = info.get("mime", "")
        prefixes = ("audio/", "application/ogg") if request.media == "audio" else ("image/", "video/")
        if not mime.startswith(prefixes) or not isinstance(page.get("pageid"), int):
            continue
        metadata = info.get("extmetadata", {})
        title = page["title"].removeprefix("File:")
        description = metadata_text(metadata, "ImageDescription")[:600]
        title_words = set(words(title))
        indexed_words = title_words | set(words(description))
        matched = [term for term in terms if term in indexed_words]
        if not matched:
            continue
        role_words = ROLE_TERMS.get(request.role, set()) & indexed_words
        score = 4 * len(set(matched) & title_words) + 2 * len(matched) + len(set(gap_words) & indexed_words) + len(role_words)
        origin = declared_origin(info)
        ranked.append((score, {
            "title": title[:160], "url": f"https://commons.wikimedia.org/?curid={page['pageid']}",
            "kind": "audio" if request.media == "audio" else ("video" if mime.startswith("video/") else "image"),
            "description": description, "matchedTerms": matched,
            "usage": "pending" if origin.license else "reference_only",
            "usageNote": "Conferir os termos na página de origem antes de usar." if origin.license else "O catálogo não informou licença para o arquivo.",
            "origin": origin.model_dump(mode="json", by_alias=True),
        }))
    ranked.sort(key=lambda item: item[0], reverse=True)
    items = [item for _, item in ranked]
    closer = [item for item in items if len(item["matchedTerms"]) > 1]
    return {"items": (closer or items)[:6], "terms": terms, "role": request.role}
