"""Read-only, versioned close reading of the local reference cut."""

import json
from pathlib import Path

STUDY = json.loads(Path(__file__).with_name("sol_art_study.json").read_text(encoding="utf-8"))
SOURCE = "https://www.instagram.com/reel/DeOan0hvOol/"
INDEX = {
    "essayId": "ensaio",
    "reference": "sol",
    "source": SOURCE,
    "sha256": STUDY["sha256"],
    "durationMs": STUDY["durationMs"],
    "decisions": [{key: section[key] for key in ("id", "question", "startMs", "endMs")}
                  for section in STUDY["sequences"]],
    "usage": "Escolha uma pergunta. Consulte a sequência por ID ou tempo e compare sua leitura com a alternativa. "
             "Na concepção, explicite a descoberta. Na pesquisa, identifique o que a matéria acrescenta. "
             "Na revisão, localize a evidência no próprio corte e considere manter a montagem.",
}


def consult(reference, decision=None, at_ms=None):
    if reference != "sol":
        return {"status": "missing", "reference": reference}
    if decision is None and at_ms is None:
        return {"status": "available", **INDEX}
    if decision == "ensaio" and at_ms is None:
        return {"status": "available", "source": SOURCE, "sha256": STUDY["sha256"],
                "text": Path(__file__).with_name("sol_art_essay.md").read_text(encoding="utf-8")}
    for section in STUDY["sequences"]:
        if decision is not None and decision != section["id"]:
            continue
        if at_ms is not None and not section["startMs"] <= at_ms < section["endMs"]:
            continue
        moments = [m for m in STUDY["moments"] if section["startMs"] <= m["startMs"] < section["endMs"]
                   and (at_ms is None or m["startMs"] <= at_ms < m["endMs"])]
        return {"status": "available", "reference": reference, "source": SOURCE, "sha256": STUDY["sha256"],
                "method": STUDY["method"], "sequence": section, "moments": moments}
    return {"status": "missing", "reference": reference, "decision": decision, "atMs": at_ms}


def catalog_cards():
    essay = consult("sol", "ensaio")
    cards = {"arte-sol/ensaio": {"title": "Sol · A forma que herda um lugar", "source": SOURCE,
                                "availability": "guide", "text": essay["text"]}}
    cards.update({"arte-sol/" + section["id"]: {
        "title": section["question"], "source": SOURCE, "availability": "guide",
        "text": json.dumps(consult("sol", section["id"]), ensure_ascii=False),
    } for section in STUDY["sequences"]})
    return cards
