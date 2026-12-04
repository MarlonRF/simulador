"""Exemplo de motor externo: o modelo original da vila, em Python, servido ao simulador pela ponte.

    python3 ponte/exemplo_vila.py            (e abra a página com ?motor=ws://localhost:8765)

O modelo é o de curso_agentes_e_alertas/ferramentas/numeros_fichas.py, só lido. Ele calcula a
noite inteira de uma vez; aqui `criar` guarda a história e cada `passo` só avança o relógio.
Tem os controles que o Python original aceita; o modelo em TypeScript (modelos/vila.ts) tem mais.
testes/ponte.test.ts exige deste motor o mesmo desenho e as mesmas contas do modelo em TypeScript.
"""
import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "Disciplinas" / "Introd._Mod._cplx I"
                       / "curso_agentes_e_alertas" / "ferramentas"))
import numeros_fichas as nf  # noqa: E402
from ponte import servir  # noqa: E402

AZUL = 0x1F6FB2
# não sabe do alerta; sabe, sem ação; em busca de confirmação; em preparação; protegida; atingida
CORES = np.array([0xE6E6E6, 0xE1D0A6, 0x8C8C8C, 0x95D0BC, 0x14966A, 0xB23A48], dtype="<u4")
CODIGO = {"sem ação": 0, "em busca de confirmação": 1, "em preparação": 2, "protegida": 3, "atingida": 4}
MARCA = np.array([0, 1, 0, 2, 3], dtype="u1")  # a marca de cada situação: ?, ✓ e ✗
PASSOS = 48


def hora(t):
    m = 18 * 60 + 15 * t
    return f"{m // 60 % 24:02d}h{m % 60:02d}"


class Vila:
    descricao = {
        "nome": "A vila diante da cheia",
        "parametros": {
            "alerta": {"tipo": "chave", "grupo": "Alerta", "rotulo": "alerta oficial", "inicial": True},
            "antecedencia": {"tipo": "numero", "grupo": "Alerta", "rotulo": "antecedência do alerta (passos de 15 min)", "min": 0, "max": 15, "passo": 1, "inicial": 4},
            "alcance_alerta": {"tipo": "numero", "grupo": "Alerta", "rotulo": "famílias que recebem o alerta (fração)", "min": 0, "max": 1, "passo": 0.05, "inicial": 0.2},
            "repassa": {"tipo": "chave", "grupo": "Alerta", "rotulo": "quem decide também repassa o alerta", "inicial": False},
            "social": {"tipo": "chave", "grupo": "Famílias e contatos", "rotulo": "famílias olham os contatos", "inicial": True},
            "parentes": {"tipo": "chave", "grupo": "Famílias e contatos", "rotulo": "laços de parentesco", "inicial": True},
            "lado": {"tipo": "numero", "grupo": "Famílias e contatos", "rotulo": "casas por fileira", "min": 10, "max": 100, "passo": 10, "inicial": 10},
            "cheia": {"tipo": "chave", "grupo": "Cheia", "rotulo": "o rio transborda", "inicial": True},
            "vista": {"tipo": "numero", "grupo": "Decisão", "rotulo": "distância em que a água pesa (m)", "min": 5, "max": 200, "passo": 5, "inicial": 40},
            "banda": {"tipo": "numero", "grupo": "Decisão", "rotulo": "margem da busca de confirmação", "min": 0, "max": 1, "passo": 0.05, "inicial": 0.2},
        },
        "paineis": [
            {"nome": "Comunidade A (sem alerta)", "fixa": {"alerta": False}},
            {"nome": "Comunidade B (com alerta)", "fixa": {"alerta": True}},
        ],
        "passos": PASSOS,
        "passos_por_marca": 4,
        "legenda": [
            {"rotulo": "não sabe do alerta", "cor": 0xE6E6E6},
            {"rotulo": "sabe do alerta, sem ação", "cor": 0xE1D0A6},
            {"rotulo": "em busca de confirmação", "cor": 0x8C8C8C, "marca": 1},
            {"rotulo": "em preparação", "cor": 0x95D0BC},
            {"rotulo": "protegida", "cor": 0x14966A, "marca": 2},
            {"rotulo": "atingida antes de se proteger", "cor": 0xB23A48, "marca": 3},
            {"rotulo": "rio", "cor": AZUL, "alfa": 0.55},
            {"rotulo": "área já inundada", "cor": AZUL, "alfa": 0.2},
        ],
        "monitores": ["protegidas (famílias)", "atingidas (famílias)"],
        "rotulos": [hora(t) for t in range(PASSOS + 1)],
    }

    def rotulo(self, t):
        return hora(t)

    def criar(self, valores, semente):
        lado = int(valores["lado"])
        n = lado * lado
        contatos, familias = nf.vila(semente, valores["parentes"], lado, valores["alcance_alerta"])
        historia, sabiam, _ = nf.noite(contatos, familias, alerta=valores["alerta"], antecedencia=int(valores["antecedencia"]),
                                       social=valores["social"], cheia=valores["cheia"], vista=valores["vista"],
                                       banda=valores["banda"], repassa_quem_decide=valores["repassa"])
        sabe = np.zeros((PASSOS + 1, n), dtype=bool)
        for t, quem in enumerate(sabiam):
            sabe[t, list(quem)] = True
        indices = np.arange(n)
        # parente é o contato que não é vizinho de grade
        parentes = [(i, j) for i in range(n) for j in contatos[i]
                    if i < j and (abs(i // lado - j // lado) > 1 or abs(i % lado - j % lado) > 1)]
        # a ficha de cada família: o que o Python guarda e não muda durante a noite
        ficha = [{"nome": "distância do rio (m)", "valores": [f["distancia"] for f in familias]},
                 {"nome": "confiança no alerta (0 a 1)", "valores": [f["confianca"] for f in familias]},
                 {"nome": "memória da cheia (0 a 1)", "valores": [f["percepcao"] for f in familias]},
                 {"nome": "limiar para agir", "valores": [f["limiar"] for f in familias]},
                 {"nome": "tempo de proteção (min)", "valores": [15 * f["tempo"] for f in familias]},
                 {"nome": "recebe o alerta oficial", "valores": [int(f["recebe"]) for f in familias], "nomes": ["não", "sim"]}]
        return {"t": 0, "lado": lado, "cheia": valores["cheia"], "ficha": ficha, "x": 10 * (indices % lado), "distancia": np.array([f["distancia"] for f in familias]),
                "situacao": np.array([[CODIGO[e] for e in passo] for passo in historia], dtype="u1"), "sabe": sabe,
                "parentes": np.array(parentes, dtype="<u4").ravel()}

    def passo(self, estado, valores):
        estado["t"] += 1

    def retrato(self, estado):
        t, lado = estado["t"], estado["lado"]
        situacao = estado["situacao"][t]
        cor = situacao + 1  # a posição em CORES; quem está sem ação e não sabe do alerta fica na 0
        cor[(situacao == 0) & ~estado["sabe"][t]] = 0
        x0, x1 = -6, 10 * lado - 4
        return {"mundo": [x0, -9, x1, 10 * lado + 6], "forma": "casa", "tamanho": 6.5, "x": estado["x"], "y": estado["distancia"],
                "cor": CORES[cor], "marca": MARCA[situacao], "ligacoes": estado["parentes"], "atributos": estado["ficha"],
                "fundo": [{"x0": x0, "y0": -9, "x1": x1, "y1": 0, "cor": AZUL, "alfa": 0.55},  # o rio
                          {"x0": x0, "y0": 0, "x1": x1, "y1": nf.frente(t) if estado["cheia"] else 0, "cor": AZUL, "alfa": 0.2},  # a área já inundada
                          {"x0": x0, "y0": nf.ALCANCE + 4.8, "x1": x1, "y1": nf.ALCANCE + 5.2, "cor": AZUL, "alfa": 0.8}]}  # o limite

    def series(self, estado):
        na_area = estado["situacao"][estado["t"]][estado["distancia"] <= nf.ALCANCE]
        return {"protegidas (famílias)": int((na_area == 3).sum()), "atingidas (famílias)": int((na_area == 4).sum())}


if __name__ == "__main__":
    argumentos = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    argumentos.add_argument("--porta", type=int, default=8765)
    servir({"vila": Vila()}, argumentos.parse_args().porta)
