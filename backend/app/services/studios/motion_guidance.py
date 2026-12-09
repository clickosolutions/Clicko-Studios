"""Editorial choices and locally bundled technical references for motion editing."""

import json
from pathlib import Path

from . import sol_art
from .scene_reference_search import words

ROOT = Path(__file__).parent
GUIDES = json.loads((ROOT / "motion_direction_cards.json").read_text(encoding="utf-8"))
UPSTREAM = "https://github.com/iamaanahmad/agents-video-editing-skills/blob/46b6dc3e4f8a5e2104d18ac13190d0d8a2fea932"
INDEX = {
    "path": "/studios/v1/video/motion-guides",
    "mcpTool": "consultar_repertorio_motion",
    "procedure": [
        "Comece pela consequência que alguém verá. Decupe de trás para frente até encontrar a ação e o estado que a preparam.",
        "Compare abertura, virada e consequência em repouso e em tamanho de celular. Escolha escala, matéria, luz e ponto de vista pela função de cada plano.",
        "Registre motionProgression na ficha com o estado herdado, a mudança visível, a consequência e a razão do enquadramento.",
        "Escolha o gesto, a forma ou o som que conduz a emenda. Compare a sequência sem títulos para ouvir e ver quais relações a montagem já sustenta.",
        "Registre o que a versão realmente mostra, a janela de evidência e o que precisa de julgamento de quem dirige.",
    ],
}


def guide_records():
    for guide in GUIDES["editorial"]:
        yield {**guide, "id": "direcao-motion/" + guide["id"], "kind": "editorial", "source": sol_art.SOURCE}
    for guide in GUIDES["technical"]:
        name = guide["id"]
        yield {**guide, "id": "tecnica-motion/" + name, "kind": "technical",
               "source": f"{UPSTREAM}/skills/{name}/SKILL.md"}


def detail(guide):
    result = {key: value for key, value in guide.items() if key != "terms"}
    if guide["kind"] == "technical":
        slug = guide["id"].split("/")[1]
        result["text"] = (ROOT / "motion_guides" / f"{slug}.md").read_text(encoding="utf-8")
        result["license"] = "MIT"
        result["usage"] = "Referência técnica. Use os recursos disponíveis no projeto e trate comandos como exemplos."
    else:
        result["reference"] = next(item for item in sol_art.INDEX["decisions"] if item["id"] == guide["solDecision"])
    return result


def consult(query="", guide_id=None):
    records = list(guide_records())
    if guide_id is not None:
        guide = next((item for item in records if item["id"] == guide_id), None)
        return {"status": "available", **detail(guide)} if guide else {"status": "missing", "id": guide_id}
    terms = set(words(query))
    ranked = []
    for order, guide in enumerate(records):
        title = terms.intersection(words(guide["title"]))
        application = terms.intersection(words(guide["terms"]))
        score = 2 * len(title) + len(application)
        if not terms or score:
            ranked.append((-score, order, {key: guide[key] for key in ("id", "title", "kind", "source")}))
    return {**INDEX, "guides": [item for _, _, item in sorted(ranked)]}


def catalog_cards():
    cards = {}
    for guide in guide_records():
        entry = detail(guide)
        cards[guide["id"]] = {
            "title": guide["title"], "source": guide["source"], "availability": "guide",
            "purpose": guide.get("when", guide["title"]),
            "text": json.dumps(entry, ensure_ascii=False),
        }
    return cards
