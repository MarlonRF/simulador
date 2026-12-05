"""Grava modelos/economia_artigo.json: as curvas das Figuras 11 a 20 de Naqvi e Rehm (2014), nas
unidades e no eixo do simulador, para traçar em cima dos gráficos.

A fonte é o CSV do curso SHELscape (PROJETOS/curso-naqvi-rehm/dados/artigo_figuras.csv), com
pontos lidos a olho do PDF ampliado (erro de uns 5 % do eixo). As conversões são as do curso:
- tempo: anos desde a enchente -> passo do simulador (dia 0 = passo 180, 1 ano = 360 dias);
- kcal -> kg, dividindo por 1730 (Tabela 2 do artigo);
- dólares ficam em dólares, marcados com "dolares": a tela escolhe entre mostrá-los ou ajustar o
  nível ao da véspera da enchente na simulação;
- migração (Fig. 13), em % dos trabalhadores num mês -> pessoas por dia por trabalhador
  (valor / 100 / 30), para multiplicar por n_trabalhadores na tela;
- Fig. 20: o eixo é o choque, em % -> fração, como o parâmetro `choque`; o artigo lê no dia 360.

    python3 modelos/economia_artigo.py
"""
import csv
import json
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CSV = AQUI.parents[2] / "curso-naqvi-rehm" / "dados" / "artigo_figuras.csv"
SAIDA = AQUI / "economia_artigo.json"

ANTES = 180  # dias mostrados antes da enchente (modelos/economia.ts)
ANO = 360
KCAL_POR_KG = 1730
DIA_DA_LEITURA = 360  # a Fig. 20 lê as medidas um ano depois da enchente


def converter(linha):
    """O ponto [x, valor] nas unidades do simulador e se está em dólares."""
    figura, unidade = linha["figura"], linha["unidade"]
    x, valor = float(linha["x"]), float(linha["valor"])
    dolares = unidade.startswith("USD")
    if unidade == "kcal":
        valor /= KCAL_POR_KG
    if figura == "13":
        valor = valor / 100 / 30
    x = x / 100 if figura == "20" else round(ANTES + x * ANO)
    return [x, round(valor, 6)], dolares


def main():
    curvas = {}
    with CSV.open(encoding="utf-8") as f:
        for linha in csv.DictReader(f):
            painel = "" if linha["painel"] == "-" else linha["painel"]
            chave = f"{linha['figura']}{painel}/{linha['serie']}"
            ponto, dolares = converter(linha)
            curva = curvas.setdefault(chave, {"rotulo": f"artigo, Fig. {linha['figura']}{painel}", "pontos": [], "dolares": dolares})
            curva["pontos"].append(ponto)
    for chave, curva in curvas.items():
        curva["pontos"].sort()
        if chave.startswith("20"):
            curva["passo"] = ANTES + DIA_DA_LEITURA
            curva["vespera"] = ANTES - 1
        if chave.startswith("13/"):
            curva["vezes_parametro"] = "n_trabalhadores"
    SAIDA.write_text(json.dumps(curvas, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(curvas)} curvas, {sum(len(c['pontos']) for c in curvas.values())} pontos -> {SAIDA.name}")


if __name__ == "__main__":
    main()
