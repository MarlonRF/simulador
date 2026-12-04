"""Grava o gabarito do modelo da economia: as séries calculadas pela função `simular` do notebook
de Naqvi e Rehm (2014), com o gerador aleatório trocado.

O notebook sorteia com `np.random.default_rng` (PCG64), que o simulador não tem. Este programa
executa as células do próprio notebook e, depois, troca `np.random.default_rng` por um dublê
feito sobre `random.Random` (Mersenne Twister), que `nucleo/sorteio.ts` reproduz. A ordem dos
sorteios do dublê é o contrato com o porte em `modelos/economia.ts`. O notebook não é alterado.

    python3 testes/gerar_gabarito_economia.py
"""
import contextlib
import io
import json
import math
import random
import warnings
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
warnings.filterwarnings("ignore", message="FigureCanvasAgg is non-interactive")
import numpy as np  # noqa: E402

AQUI = Path(__file__).resolve().parent
NOTEBOOK = AQUI.parents[1] / "Disciplinas" / "Modelagem Baseada em Agentes" / "modelo_naqvi_rehm_2014.ipynb"


class Duble:
    """O lugar de `np.random.default_rng(semente)`, com as três chamadas que o notebook usa."""

    def __init__(self, semente):
        self.r = random.Random(semente)

    def integers(self, a, b, n):
        return np.array([a + self.r.randrange(b - a) for _ in range(n)], dtype=np.int64)

    def random(self, forma):
        forma = (int(forma),) if np.ndim(forma) == 0 else tuple(int(k) for k in forma)
        return np.array([self.r.random() for _ in range(math.prod(forma))], dtype=float).reshape(forma)

    def choice(self, m, size, p):
        # como o numpy: a acumulada, dividida pelo último valor, e a busca à direita
        acumulada = np.cumsum(p)
        acumulada /= acumulada[-1]
        return np.searchsorted(acumulada, self.random(size), side="right")


def carregar():
    """Executa as células de código do notebook até a que define `simular`, e devolve o que elas criaram."""
    celulas = json.loads(NOTEBOOK.read_text(encoding="utf-8"))["cells"]
    nomes = {}
    with contextlib.redirect_stdout(io.StringIO()):
        for celula in celulas:
            if celula["cell_type"] != "code":
                continue
            codigo = "".join(celula["source"])
            exec(compile(codigo, "notebook", "exec"), nomes)
            if "def simular(" in codigo:
                break
    np.random.default_rng = Duble
    return nomes


nb = carregar()
P = nb["P"]
DIRECOES = ["vila_cidade", "cidade_vila", "vila_vila", "cidade_cidade"]


def caso(nome, semente, politica=None, **mudancas):
    p = {**P, **mudancas}
    res = nb["simular"](p, semente=semente, politica=politica)
    aq = p["dias_aquecimento"]
    total = aq + p["dias_apos_choque"]
    # de 30 em 30 dias a partir do primeiro que o simulador mostra, e todos os 60 em volta do choque
    dias = sorted(set(range(aq - 180, total, 30)) | set(range(aq - 30, min(aq + 30, total))))
    series = {}
    for serie, valores in res.items():
        if serie == "consumo_quintil":
            continue  # o notebook ordena empates em ordem indefinida (ver o plano)
        if serie == "migracao":
            for k, direcao in enumerate(DIRECOES):
                series[f"migracao_{direcao}"] = [int(valores[d, k]) for d in dias]
            continue
        series[serie] = [None if math.isnan(valores[d]) else float(valores[d]) for d in dias]
    print(f"{nome}: {len(dias)} dias")
    return {"nome": nome, "semente": semente, "politica": politica, "mudancas": mudancas, "dias": dias, "series": series}


casos = [caso("padrão, sem ajuda", 0)]
for semente in (1, 3):
    for politica in ("dinheiro", "alimento", "alimento_externo"):
        casos.append(caso(f"semente {semente}, {politica}", semente, politica, dias_aquecimento=360, dias_apos_choque=500))
casos.append(caso("números mexidos", 2, None, choque=0.5, prob_avaliar=0.2, horizonte_poupanca=90, n_trabalhadores=400,
                  donos_por_local=3, n_sorteios=1, beta=0.1, x_max=30, dias_apos_choque=800))
(AQUI / "gabarito_economia.json").write_text(json.dumps(casos, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"gabarito_economia.json: {len(casos)} casos")
