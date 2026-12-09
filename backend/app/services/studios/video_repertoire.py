"""Small server-side catalog. Guides are reference material, without permissions."""

import hashlib
import json
import os
import re
from pathlib import Path

from .scene_reference_search import words
from . import motion_guidance, sol_art

# Editorial interpretations of the observed cut. Reference IDs resolve in the existing repertoire.
VISUAL_DIRECTION = {
    "referenceStudy": sol_art.INDEX,
    "motionGuides": motion_guidance.INDEX,
    "brief": {"reference": "sol/gancho", "decision": "Formule a descoberta que a imagem deve provocar. Que objeto familiar abre a pergunta?"},
    "materials": {"reference": "sol/consequencia-humana", "decision": "Busque materiais com funções distintas. Entre 34 e 43 s, lista, envelopes e pessoa tornam visível o custo do acúmulo."},
    "design": {"reference": "sol/tipografia-e-hierarquia", "decision": "Compare quadros vizinhos em tamanho de celular. Observe ponto focal, luz, textura, escala e quanto espaço o texto deixa à imagem."},
    "motion": {"reference": "sol/acumular-prova", "decision": "Defina a força e a consequência do movimento. Aos 38 s a quantidade de envelopes ocupa espaço físico. Identifique o que o gesto transforma na sua cena."},
    "edit": {"reference": "sol/pausa-e-revelacao", "decision": "Na passagem de 56 a 65 s, frase, símbolo e interface recebem tempos próprios. Escolha o que o olho acompanha no corte e onde pode repousar."},
    "sound": {"reference": "sol/retomada-sonora", "decision": "Compare a virada muda e com som. Determine o que deve desaparecer, qual gesto merece o primeiro ataque e quanto tempo a resposta precisa para ser reconhecida."},
    "finish": {"reference": "sol/retorno-final", "decision": "Confronte abertura e fechamento. No museu, o produto entra na série de objetos da abertura. Julgue qual sentido a marca ganha ao voltar na sua peça."},
}


CORE = {
    "voice": ("Voz e leitura", "Marque onde cada fala de fato começa e acaba. Marque separadamente onde o texto fica legível. Reserve tempo para perceber a relação entre imagem e fala. Peça uma escuta sem legenda para conferir nomes e números."),
    "cuts": ("Decupagem e continuidade", "Escolha a informação que muda em cada plano. Compare cortes por gesto, direção do olhar e posição do objeto. Ouça a emenda sem olhar. Use a antecipação ou a cauda da fala quando ajudar a conectar as cenas."),
    "sound": ("Direção sonora", "Comece pela voz. Coloque música, ambiente e efeitos em faixas separadas. Na comparação, mantenha tempo e volume percebido próximos e troque apenas o elemento em análise. Veja se o efeito ajuda a entender a ação."),
    "motion": ("Motion e aha estético", "Apresente uma forma familiar, faça a transformação revelar a ideia e mantenha o resultado visível. Teste sem narração. Exemplo: a área iluminada muda ao girar a Lua, com câmera fixa para preservar a comparação."),
    "story": ("Roteiro e argumento", "Abra com uma pergunta demonstrável. Escolha uma evidência por cena. Use a virada para recontextualizar o começo. Em anúncios, preserve oferta, condições e CTA confirmados no briefing."),
}
FAMILIES = json.loads(Path(__file__).with_name("motion_catalog.json").read_text(encoding="utf-8"))
SOURCES = {family["repository"].lower(): family for family in FAMILIES}
SOL_EDITORIAL_CARDS = json.loads(Path(__file__).with_name("sol_editorial_cards.json").read_text(encoding="utf-8"))
SOL_SOURCE = "https://www.instagram.com/reel/DeOan0hvOol/"
AUDIO_CARDS = json.loads(Path(__file__).with_name("audio_direction_cards.json").read_text(encoding="utf-8"))


def lookup_catalog():
    cards = {key: {"title": title, "text": text, "source": "Clicko · Segundo Cérebro"}
             for key, (title, text) in CORE.items()}
    cards.update(sol_art.catalog_cards())
    cards.update(motion_guidance.catalog_cards())
    cards.update({
        "sol/" + key: {**card, "source": SOL_SOURCE, "availability": "guide"}
        for key, card in SOL_EDITORIAL_CARDS.items()
    })
    cards.update({
        "som/" + key: {**card, "availability": "guide"}
        for key, card in AUDIO_CARDS.items()
    })
    for family in FAMILIES:
        root_url = "https://github.com/" + family["repository"]
        source = root_url + ("/tree/" + family["revision"] if family["revision"] else "")
        cards["repertorio/" + family["id"]] = {
            "title": family["title"], "source": source,
            "purpose": family["purpose"], "availability": family["availability"],
            "text": json.dumps(family, ensure_ascii=False),
        }
    root = Path(os.getenv("CLICKO_DIRECTION_SKILLS_DIR") or Path(__file__).resolve().parents[4] / ".claude" / "skills")
    for path in sorted(root.glob("*/SKILL.md")):
        name = path.parent.name
        source = path.with_name("CLICKO-SOURCE.txt")
        if (not re.fullmatch(r"[a-z0-9-]{1,64}", name) or not source.is_file()
                or source.is_symlink() or path.is_symlink() or path.parent.is_symlink()):
            continue
        if path.stat().st_size > 256_000 or source.stat().st_size > 1024:
            continue
        try:
            raw = path.read_text(encoding="utf-8-sig")
            origin = source.read_text(encoding="utf-8").strip()
        except (OSError, UnicodeError):
            continue
        match = re.fullmatch(r"https://github\.com/([-\w.]+/[-\w.]+)/tree/([0-9a-f]{40})", origin)
        if not match:
            continue
        repo, revision = match.groups()
        family = SOURCES.get(repo.lower())
        if repo.lower().startswith("iart-ai/"):
            collection = SOURCES["iart-ai/motion-skills"]
            family = collection if collection["verifiedPacks"].get(repo.split("/", 1)[1]) == revision else None
        if not family or family["availability"] != "reference" or (family["revision"] and family["revision"] != revision):
            continue
        cards["motion/" + name] = {
            "title": name, "text": raw, "source": origin, "purpose": family["purpose"], "availability": "guide",
        }
    return cards


def read_card(cards, key, offset):
    card = cards.get(key)
    if not card:
        return {"status": "missing"}
    text = card["text"]
    return {
        "id": key, "title": card["title"], "source": card["source"],
        "availability": card.get("availability", "reference"),
        "sha256": hashlib.sha256(text.encode()).hexdigest(),
        "text": text[offset:offset + 6000],
        "nextOffset": offset + 6000 if offset + 6000 < len(text) else None,
    }


def search_sound_guides(query, limit=3):
    terms = set(words(query))
    ranked = []
    for key, card in AUDIO_CARDS.items():
        purpose = terms.intersection(words(card["purpose"]))
        title = terms.intersection(words(card["title"]))
        body = terms.intersection(words(card["text"]))
        matches = purpose | title | body
        score = 5 * len(purpose) + 3 * len(title) + len(body - purpose - title)
        if matches and len(matches) >= min(2, len(terms)):
            ranked.append((score, key, card, sorted(matches)))
    ranked.sort(key=lambda entry: (-entry[0], entry[1]))
    return [{"id": "som/" + key, "title": card["title"], "purpose": card["purpose"],
             "source": card["source"], "matchedTerms": matches}
            for _, key, card, matches in ranked[:limit]]
