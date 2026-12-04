"""Grava os gabaritos dos testes: a noite e os trinta anos calculados pelo modelo original em Python.

Os testes vila.test.ts e vila_anos.test.ts exigem dos portes em TypeScript exatamente estes
números. Rode de novo só se o modelo em Python mudar:

    python3 simulador/testes/gerar_gabaritos.py
"""
import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parents[1] / "Disciplinas" / "Introd._Mod._cplx I" / "curso_agentes_e_alertas" / "ferramentas"))
import numeros_fichas as nf  # noqa: E402

CODIGO = {"sem ação": "0", "em busca de confirmação": "1", "em preparação": "2", "protegida": "3", "atingida": "4"}
# Os valores do notebook, com os nomes dos parâmetros do simulador
PADRAO = dict(parentes=True, lado=10, alcance_alerta=0.2, antecedencia=4, social=True, vista=40, banda=0.2, repassa=False,
              cheia=True, transbordamento=16, velocidade_agua=4.0, alcance_agua=50)
# A vila típica do vídeo (18), outras sementes e combinações que mexem em cada parâmetro
NOITES = [
    dict(semente=18), dict(semente=0), dict(semente=7),
    dict(semente=3, parentes=False, antecedencia=8, alcance_alerta=0.5),
    dict(semente=5, lado=20, antecedencia=1, social=False),
    dict(semente=11, lado=12, antecedencia=15, alcance_alerta=0.05),
    dict(semente=2, vista=80, banda=0.05, repassa=True),
    dict(semente=4, cheia=False, alcance_alerta=0.6),
    dict(semente=9, transbordamento=10, velocidade_agua=2.5, alcance_agua=70, antecedencia=6),
]


def gravar(nome, casos):
    (AQUI / nome).write_text(json.dumps(casos, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{nome}: {len(casos)} casos")


noites = []
for caso in NOITES:
    v = {**PADRAO, **caso}
    # o transbordamento, a velocidade e o alcance da água são constantes do módulo em Python
    nf.INICIO, nf.VELOCIDADE, nf.ALCANCE = v["transbordamento"], v["velocidade_agua"], v["alcance_agua"]
    contatos, familias = nf.vila(v["semente"], v["parentes"], v["lado"], v["alcance_alerta"])
    resultado = {}
    for nome, alerta in (("A", False), ("B", True)):
        historia, sabiam, motivo = nf.noite(contatos, familias, alerta=alerta, antecedencia=v["antecedencia"], social=v["social"],
                                            cheia=v["cheia"], vista=v["vista"], banda=v["banda"], repassa_quem_decide=v["repassa"])
        resultado[nome] = {"historia": ["".join(CODIGO[e] for e in passo) for passo in historia],
                           "sabiam": [sorted(s) for s in sabiam], "balanco": nf.balanco(familias, historia, motivo)}
    noites.append({"valores": v, "familias": familias, "contatos": [contatos[i] for i in range(len(familias))], "noites": resultado})
nf.INICIO, nf.VELOCIDADE, nf.ALCANCE = 16, 4.0, 50
gravar("gabarito_vila.json", noites)

# Os trinta anos: os cenários da aula 12 e um com todos os números mexidos
ANOS = [
    dict(semente=18, cheias=[2, 4, 24], falsos=[12, 18]),
    dict(semente=0, cheias=[2, 4, 24], falsos=[12, 18]),
    dict(semente=18, cheias=[2, 4, 24], falsos=[]),
    dict(semente=18, cheias=[2, 4, 24], falsos=[12, 18], sem_esquecimento=True),
    dict(semente=7, cheias=[5, 7], falsos=[1, 2, 3, 20], meia_vida=5.0, ganho=0.5, queda=0.1),
]
anos = []
for caso in ANOS:
    opcoes = {k: caso[k] for k in ("meia_vida", "ganho", "queda") if k in caso}
    if caso.get("sem_esquecimento"):
        opcoes["meia_vida"] = float("inf")
    registros = nf.decadas(caso["semente"], set(caso["cheias"]), set(caso["falsos"]), **opcoes)
    anos.append({**caso, "percepcao": [r["percepcao"] for r in registros], "confianca": [r["confianca"] for r in registros],
                 "atingidas": [r["atingidas"] for r in registros]})
gravar("gabarito_anos.json", anos)
