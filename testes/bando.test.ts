/** A busca de vizinhos por células e o comportamento do bando de Vicsek. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bando } from "../modelos/bando.ts";
import { Celulas } from "../nucleo/espaco.ts";
import { Sorteio } from "../nucleo/sorteio.ts";

for (const lado of [7.3, 2.5, 1]) { // com 2,5 e 1 há menos de 3 células por lado
  test(`as células acham os mesmos vizinhos que a comparação de todos com todos (lado ${lado})`, () => {
    const sorteio = new Sorteio(1), n = 300, raio = 1;
    const x = Array.from({ length: n }, () => sorteio.uniforme(0, lado)), y = x.map(() => sorteio.uniforme(0, lado));
    const celulas = new Celulas(lado, raio, n);
    celulas.montar(x, y);
    for (let i = 0; i < n; i++) {
      const achados = [...celulas.perto.subarray(0, celulas.vizinhos(x, y, i))], esperados: number[] = [];
      for (let j = 0; j < n; j++) {
        const dx = Math.min(Math.abs(x[i] - x[j]), lado - Math.abs(x[i] - x[j]));
        const dy = Math.min(Math.abs(y[i] - y[j]), lado - Math.abs(y[i] - y[j]));
        if (dx * dx + dy * dy <= raio * raio) esperados.push(j);
      }
      assert.deepEqual(achados.sort((a, b) => a - b), esperados, `vizinhos do agente ${i}`);
    }
  });
}

/** A ordem média dos últimos 50 de 150 passos, como a aula 05 mede. */
function ordem_final(ruido: number, semente: number, n = 100): number {
  const valores = { n, densidade: 1, ruido, velocidade: 0.3 }, sorteio = new Sorteio(semente);
  const mundo = bando.criar(valores, sorteio);
  let soma = 0;
  for (let t = 1; t <= 150; t++) {
    bando.passo(mundo, valores, sorteio);
    if (t > 100) soma += mundo.ordem;
  }
  return soma / 50;
}

test("a mesma semente repete a rodada", () => {
  assert.equal(ordem_final(1, 4), ordem_final(1, 4));
  assert.notEqual(ordem_final(1, 4), ordem_final(1, 5));
});

// Média de 3 sementes de numeros_fichas.vicsek(ruido, s, n=100, lado=10), calculada em 27/11/2026.
// As trajetórias não batem número por número (o modelo é caótico e aqui as posições têm 32 bits);
// a média tem de ficar perto.
for (const [ruido, python] of [[0.5, 0.976], [2, 0.626], [4, 0.112], [6, 0.088]]) {
  test(`ruído ${ruido}: ordem perto da do modelo em Python (${python})`, () => {
    const media = [0, 1, 2].reduce((s, semente) => s + ordem_final(ruido, semente), 0) / 3;
    assert.ok(Math.abs(media - python) < 0.12, `ordem ${media.toFixed(3)}, e o Python dá ${python}`);
  });
}
