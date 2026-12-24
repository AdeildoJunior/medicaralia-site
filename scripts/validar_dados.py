#!/usr/bin/env python3
"""Barra o deploy se os dados de produção tiverem perfil sem verificação."""
import json, re, sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent / "site" / "data"
OBRIGATORIOS = ["slug", "nome", "especialidade", "especialidade_slug", "cidade", "cidade_slug",
                "estado", "bairro", "registro", "consentimento_em", "registro_verificado_em"]

def validar(dados, especialidades):
    erros, slugs = [], set()
    for i, p in enumerate(dados["profissionais"]):
        id_ = p.get("slug") or f"item {i}"
        erros += [f"{id_}: falta {c}" for c in OBRIGATORIOS if not p.get(c)]
        for c in ("consentimento_em", "registro_verificado_em"):
            if p.get(c) and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", p[c]):
                erros.append(f"{id_}: {c} deve ser AAAA-MM-DD")
        if "fict" in str(p.get("registro", "")).lower():
            erros.append(f"{id_}: registro fictício em produção")
        if re.search(r"9{0,1}0{6,}", str(p.get("whatsapp", ""))):
            erros.append(f"{id_}: número de exemplo")
        if p.get("especialidade_slug") and p["especialidade_slug"] not in especialidades:
            erros.append(f"{id_}: especialidade desconhecida")
        if p.get("slug") in slugs:
            erros.append(f"{id_}: slug repetido")
        slugs.add(p.get("slug"))
    return erros

if __name__ == "__main__":
    ler = lambda n: json.loads((RAIZ / n).read_text(encoding="utf-8"))
    esp = {e["slug"] for e in ler("especialidades.json")["especialidades"]}
    ler("demo/profissionais.json")
    erros = validar(ler("profissionais.json"), esp)
    print("\n".join(erros) or "dados de produção ok")
    sys.exit(1 if erros else 0)
