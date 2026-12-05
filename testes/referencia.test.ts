/**
 * As curvas do artigo em cima dos gráficos: a conta que as põe na escala da simulação e o JSON
 * gerado por modelos/economia_artigo.py.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import ARTIGO from "../modelos/economia_artigo.json" with { type: "json" };
import { economia } from "../modelos/economia.ts";
import type { Referencia } from "../nucleo/contrato.ts";
import { curva_de_referencia, fator_pre_choque, vale_no_painel } from "../nucleo/referencia.ts";

const CURVAS = ARTIGO as Record<string, { pontos: number[][]; dolares: boolean; passo?: number; vespera?: number; vezes_parametro?: string }>;
const ref: Referencia = { serie: "s", rotulo: "artigo", pontos: [[2, 10], [4, 20], [6, 30]], dolares: true };
const x = [0, 1, 2, 3, 4, 5, 6];

test("a curva fica nula fora dos pontos do artigo e o erro é a média das distâncias onde há os dois", () => {
  const { y, erro } = curva_de_referencia(ref, x, [0, 0, 12, 0, 20, 0, NaN], 1, {});
  assert.deepEqual(y, [null, null, 10, null, 20, null, 30]);
  assert.equal(erro, 1); // |10 − 12| e |20 − 20|; o passo 6 ainda não foi simulado
});

test("a escala pré-choque multiplica pelo nível da véspera dividido pelo primeiro ponto", () => {
  const fator = fator_pre_choque(ref, 5); // a simulação vale 5 onde o artigo vale 10
  assert.equal(fator, 0.5);
  assert.deepEqual(curva_de_referencia(ref, x, x.map(() => 0), fator, {}).y, [null, null, 5, null, 10, null, 15]);
  assert.ok(Number.isNaN(fator_pre_choque(ref, NaN)));
  assert.ok(curva_de_referencia(ref, x, [], NaN, {}).y.every((v) => v === null)); // véspera não simulada: curva vazia
});

test("vezes_parametro multiplica pelo valor do controle", () => {
  const r = { ...ref, vezes_parametro: "n" };
  assert.deepEqual(curva_de_referencia(r, [2], [0], 1, { n: 3 }).y, [30]);
});

test("quando: valores de fora do painel e fixados por ele; uma lista é um destes", () => {
  const r = { ...ref, quando: { com_ajuda: true, ajuda: ["alimento", "alimento_externo"] } };
  const painel = { nome: "Com ajuda", fixa: { com_ajuda: true } };
  assert.ok(vale_no_painel(r, { ajuda: "alimento_externo" }, painel));
  assert.ok(!vale_no_painel(r, { ajuda: "dinheiro" }, painel));
  assert.ok(!vale_no_painel(r, { ajuda: "alimento" }, { nome: "Sem ajuda", fixa: { com_ajuda: false } }));
  assert.ok(vale_no_painel(ref, {}, undefined)); // sem `quando`, vale em todos
});

test("o JSON do artigo: 68 curvas nas unidades do simulador", () => {
  assert.equal(Object.keys(CURVAS).length, 68);
  const consumo = CURVAS["11b/media"].pontos;
  assert.equal(consumo[0][0], 180); // o dia da enchente é o passo 180
  assert.ok(Math.abs(consumo[0][1] - 2600 / 1730) < 1e-3); // kcal virou kg
  assert.ok(CURVAS["11a/media"].dolares && !CURVAS["11d/media"].dolares);
  for (const [chave, c] of Object.entries(CURVAS)) {
    if (chave.startsWith("20")) {
      assert.equal(c.passo, 540); // a Fig. 20 lê um ano depois da enchente
      assert.equal(c.vespera, 179);
      assert.ok(c.pontos.every(([choque]) => choque >= 0 && choque <= 0.75), chave);
    } else assert.ok(c.pontos.every(([passo]) => passo >= 180 && passo <= 1260), chave); // 0 a 3 anos
  }
  assert.equal(CURVAS["13/vila_cidade"].vezes_parametro, "n_trabalhadores");
});

test("toda referência do modelo aponta para uma série que ele registra", () => {
  const series = new Set((economia.graficos ?? []).flatMap((g) => g.series));
  for (const g of economia.graficos ?? []) for (const r of g.referencias ?? []) assert.ok(g.series.includes(r.serie), `${g.titulo}: ${r.serie}`);
  for (const r of Object.values(economia.referencias_de_parametro ?? {}).flat()) assert.ok(series.has(r.serie), r.serie);
});
