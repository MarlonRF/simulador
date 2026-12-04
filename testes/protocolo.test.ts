/** O formato binário do quadro não perde nada, e a descrição de um modelo é dado puro. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bando } from "../modelos/bando.ts";
import { economia } from "../modelos/economia.ts";
import { vila } from "../modelos/vila.ts";
import { valores_iniciais } from "../nucleo/contrato.ts";
import type { Modelo } from "../nucleo/contrato.ts";
import { descrever, gravar_quadro, ler_quadro } from "../nucleo/protocolo.ts";
import { Rodada } from "../nucleo/rodada.ts";

for (const [nome, modelo] of Object.entries({ vila, bando, economia } as Record<string, Modelo<any>>)) {
  test(`${nome}: um quadro gravado em binário e lido de volta é o mesmo quadro`, () => {
    const rodada = new Rodada(modelo, valores_iniciais(modelo), 18);
    for (let t = 0; t < 20; t++) rodada.passo();
    const quadro = rodada.quadro();
    assert.deepStrictEqual(ler_quadro(gravar_quadro(quadro)), quadro);
  });

  test(`${nome}: a descrição sobrevive a uma ida e volta em JSON`, () => {
    const descricao = descrever(modelo);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(descricao)), descricao);
    assert.equal(descricao.rotulos?.length, modelo.rotulo_do_passo ? modelo.passos! + 1 : undefined);
  });
}

test("um quadro cortado no meio é recusado com erro, e não lido pela metade", () => {
  const dados = gravar_quadro(new Rodada(vila, valores_iniciais(vila), 18).quadro());
  assert.throws(() => ler_quadro(dados.slice(0, dados.byteLength - 64)), RangeError);
  assert.throws(() => ler_quadro(dados.slice(0, 40)), RangeError);
});

test("economia: os discos e os traços do fundo atravessam o formato binário", () => {
  const { retrato } = ler_quadro(gravar_quadro(new Rodada(economia, valores_iniciais(economia), 3).quadro())).paineis[0];
  assert.equal(retrato.discos?.length, 12);
  assert.equal(retrato.discos![9].rotulo, "Cidade 1");
  assert.equal(retrato.tracos?.length, 12);
});

test("sem desenho, a rodada dá as mesmas séries e um retrato vazio", () => {
  const com = new Rodada(vila, valores_iniciais(vila), 18), sem = new Rodada(vila, valores_iniciais(vila), 18, 0, true);
  for (let t = 0; t < 30; t++) {
    const a = com.quadro(), b = sem.quadro();
    assert.deepStrictEqual(b.paineis.map((p) => p.series), a.paineis.map((p) => p.series));
    for (const p of b.paineis) assert.equal(p.retrato.x.length, 0);
    com.passo();
    sem.passo();
  }
  assert.deepStrictEqual(ler_quadro(gravar_quadro(sem.quadro())).paineis[0].retrato.x.length, 0);
});
