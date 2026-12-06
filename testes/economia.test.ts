/**
 * O porte da economia tem de acompanhar a função `simular` do notebook de Naqvi e Rehm
 * (gabarito_economia.json, com o gerador aleatório trocado), manter a contabilidade do notebook
 * em dia, e o que só o simulador tem tem de fazer o que diz.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANTES, SERIES_DO_NOTEBOOK, economia } from "../modelos/economia.ts";
import type { Economia } from "../modelos/economia.ts";
import { problema_do_valor, valores_iniciais } from "../nucleo/contrato.ts";
import type { Valores } from "../nucleo/contrato.ts";
import { Rodada } from "../nucleo/rodada.ts";
import { Sorteio } from "../nucleo/sorteio.ts";

const casos = JSON.parse(readFileSync(new URL("./gabarito_economia.json", import.meta.url), "utf-8"));
const AJUDAS = ["dinheiro", "alimento", "alimento_externo"];
const FOME = "abaixo do consumo mínimo (%)", CAPACIDADE = "capacidade de produção de alimento (%)";

/** Um painel só, fora da Rodada: o mundo e o sorteio, para avançar dia a dia. */
function mundo(mudancas: Valores, semente: number): { e: Economia; avancar(): void } {
  const valores = { ...valores_iniciais(economia), ...mudancas }, sorteio = new Sorteio(semente), e = economia.criar(valores, sorteio);
  return { e, avancar: () => economia.passo(e, valores, sorteio) };
}

for (const caso of casos) {
  test(`como no notebook: ${caso.nome}`, () => {
    const { dias_apos_choque: _so_no_notebook, ...mudancas } = caso.mudancas;
    const { e, avancar } = mundo({ ...mudancas, com_ajuda: caso.politica !== null, ajuda: caso.politica ?? "dinheiro" }, caso.semente);
    caso.dias.forEach((dia: number, j: number) => {
      while (e.dia < dia) avancar();
      const series = economia.series(e);
      for (const [nome, valores] of Object.entries(caso.series as Record<string, (number | null)[]>)) {
        const [serie, fator] = SERIES_DO_NOTEBOOK[nome], esperado = (valores[j] ?? 0) * fator, obtido = series[serie];
        // o numpy soma em pares, o porte em sequência: iguais até a 13ª casa
        assert.ok(Math.abs(obtido - esperado) <= 1e-9 * Math.max(1, Math.abs(esperado)), `${nome} no dia ${dia}: ${obtido} e ${esperado}`);
      }
    });
  });
}

for (const ajuda of AJUDAS) {
  test(`a contabilidade fecha todo dia, com ajuda em ${ajuda}`, () => {
    const { e, avancar } = mundo({ com_ajuda: true, ajuda, dias_aquecimento: 360 }, 5);
    for (let t = 0; t <= economia.passos!; t++) {
      if (t > 0) avancar();
      const dpl = e.r.donos_por_local;
      for (let k = 0; k < 12; k++) assert.ok(e.comprado_no_mercado[k] <= e.oferta_ontem![k] + 1e-6, `comprou-se mais do que havia (dia ${e.dia})`);
      assert.ok(Math.min(...e.dinheiro) >= -1e-9, `dinheiro negativo (dia ${e.dia})`);
      for (let h = 0; h < e.n_alim; h++) {
        assert.ok(e.theta.subarray(h * 12, h * 12 + 12).reduce((s, v) => s + v, 0) <= 1 + 1e-9, `proprietário ${h} mandou mais do que tinha (dia ${e.dia})`);
      }
      for (let i = 0; i < e.r.n; i++) assert.equal(Math.floor(e.dono_trab[i] / dpl), e.local_trab[i], `trabalhador ${i} empregado fora de onde mora`);
    }
  });

  test(`a rodada com ajuda em ${ajuda}: dois painéis até o fim, séries finitas, mapa e ficha`, () => {
    const rodada = new Rodada(economia, { ...valores_iniciais(economia), ajuda }, 2);
    let quadros = 1;
    while (!rodada.terminou) {
      rodada.passo();
      quadros++;
      for (const { series } of rodada.series()) for (const [nome, valor] of Object.entries(series)) assert.ok(Number.isFinite(valor), `${nome}: ${valor}`);
    }
    assert.equal(quadros, 1620);
    const quadro = rodada.quadro();
    assert.equal(quadro.rotulo, "dia 1439");
    assert.equal(quadro.paineis.length, 2);
    const { retrato, series } = quadro.paineis[1];
    assert.equal(retrato.discos?.length, 12);
    assert.equal(retrato.tracos?.length, 12);
    assert.equal(retrato.x.length, 1000);
    assert.equal(retrato.atributos?.length, 11);
    assert.ok(series[CAPACIDADE] === 100);
    // os discos somam a população: a área de todos é a de um disco de raio 0,5
    assert.ok(Math.abs(retrato.discos!.reduce((s, d) => s + d.raio ** 2, 0) - 0.25) < 1e-12);
  });
}

test("as duas chaves da enchente: fundo e recuperação fazem o que dizem, e recuperação 0 não divide por zero", () => {
  for (const [fundo, recuperacao] of [[100, 50], [60, 0]]) {
    const { e, avancar } = mundo({ dias_no_fundo: fundo, dias_de_recuperacao: recuperacao, choque: 0.7 }, 1);
    for (let t = 0; t <= 400; t++) {
      if (t > 0) avancar();
      const d = t - ANTES, capacidade = economia.series(e)[CAPACIDADE];
      const esperado = d < 0 ? 100 : d < fundo ? 30 : d < fundo + recuperacao ? 100 * (1 - 0.7 * (1 - (d - fundo) / recuperacao)) : 100;
      assert.ok(Math.abs(capacidade - esperado) < 1e-9, `dia ${d}: ${capacidade} e ${esperado}`);
    }
  }
});

test('com a fórmula da distância "1", a distância não freia a migração: mais gente muda de vila para vila', () => {
  const de_vila_para_vila = (efeito_da_distancia: string) => {
    const { e, avancar } = mundo({ efeito_da_distancia }, 0);
    let soma = 0;
    for (let t = 1; t <= 600; t++) {
      avancar();
      soma += economia.series(e)["migração de vila para vila (pessoas por dia)"];
    }
    return soma;
  };
  const com_freio = de_vila_para_vila(valores_iniciais(economia).efeito_da_distancia as string), sem_freio = de_vila_para_vila("1");
  assert.ok(sem_freio > 1.5 * com_freio, `${sem_freio} e ${com_freio}`);
});

test("as duas rodadas são iguais até a enchente, e a ajuda só muda o painel da direita depois dela", () => {
  const rodada = new Rodada(economia, valores_iniciais(economia), 4);
  for (let t = 0; t < ANTES; t++) rodada.passo();
  const [sem, com] = rodada.series();
  assert.deepEqual(sem.series, com.series);
  for (let t = 0; t < 30; t++) rodada.passo();
  const [sem_30, com_30] = rodada.series();
  assert.ok(com_30.series[FOME] < sem_30.series[FOME]);
});

test("com 10 dias por passo, o modelo calcula a cada 10 dias, em degraus, estável e perto do de 1 dia", () => {
  const rodar = (dias_por_passo: string) => {
    const { e, avancar } = mundo({ dias_por_passo }, 3), consumo: number[] = [], preco: number[] = [];
    for (let t = 0; t <= economia.passos!; t++) {
      if (t > 0) avancar();
      const s = economia.series(e);
      for (const v of Object.values(s)) assert.ok(Number.isFinite(v));
      consumo.push(s["consumo médio (kg por dia)"]);
      preco.push(s["preço do alimento (moeda por kg)"]);
    }
    return { consumo, preco };
  };
  const um = rodar("1"), dez = rodar("10");
  // os dias de um período repetem as contas: o passo 0 é o dia 540, o começo de um período
  for (let t = 0; t < dez.consumo.length; t++) assert.equal(dez.consumo[t], dez.consumo[t - (t % 10)], `dia ${t}`);
  assert.ok(Math.abs(dez.consumo[ANTES - 1] / um.consumo[ANTES - 1] - 1) < 0.05, "o consumo na véspera fica perto");
  assert.ok(Math.max(...dez.preco) < 2 * Math.max(...um.preco), "o preço não explode");
});

test("escolha: só as opções valem", () => {
  const p = economia.parametros.ajuda;
  assert.equal(problema_do_valor(p, "dinheiro"), "");
  assert.match(problema_do_valor(p, "dinheiro_indexado"), /é uma destas: dinheiro, alimento, alimento_externo/);
  assert.match(problema_do_valor(p, "toString"), /é uma destas/);
  assert.match(problema_do_valor(p, 1), /é uma destas/);
});

test("o quintil de renda é a posição pelo salário do dia, com o índice no empate", () => {
  const { e } = mundo({}, 6), n = e.r.n;
  const posicoes = Array.from({ length: n }, (_, i) => i).sort((a, b) => e.salario[a] - e.salario[b] || a - b);
  posicoes.forEach((i, posicao) => assert.equal(e.quintil[i], Math.floor((posicao * 5) / n), `trabalhador ${i}`));
});
