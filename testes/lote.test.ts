/** As rodadas em lote dão os mesmos números do modelo original em Python e combinam os parâmetros direito. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { rodar_lote } from "../lote.ts";
import { bando } from "../modelos/bando.ts";
import { vila } from "../modelos/vila.ts";
import { vila_anos } from "../modelos/vila_anos.ts";
import { em_csv } from "../nucleo/tabela.ts";

const gabarito = JSON.parse(readFileSync(new URL("./gabarito_vila.json", import.meta.url), "utf-8"));

test("o lote da vila repete o balanço do Python nas sementes do gabarito", () => {
  const linhas = rodar_lote({ modelo: vila, sementes: [18, 0, 7] });
  assert.equal(linhas.length, 6); // 3 sementes × 2 painéis
  for (const caso of gabarito.slice(0, 3)) {
    for (const [nome, alerta] of [["A", false], ["B", true]] as const) {
      const linha = linhas.find((l) => l.semente === caso.valores.semente && l.alerta === alerta)!;
      const esperado = caso.noites[nome].balanco;
      assert.deepEqual([linha.passo, linha["protegidas (famílias)"], linha["atingidas (famílias)"]], [48, esperado.protegidas, esperado.atingidas]);
    }
  }
});

test("as variações se combinam todas, e --cada-passo dá uma linha por passo", () => {
  const variacoes = { antecedencia: [0, 4, 8], social: [true, false] };
  assert.equal(rodar_lote({ modelo: vila, sementes: [1, 2], variacoes }).length, 3 * 2 * 2 * 2);
  const linhas = rodar_lote({ modelo: bando, sementes: [1], variacoes: { n: [500], ruido: [0.5, 4] }, passos: 20, cada_passo: true });
  assert.equal(linhas.length, 2 * 21);
  assert.deepEqual(Object.keys(linhas[0]), ["semente", "painel", "n", "ruido", "velocidade", "densidade", "passo", "ordem (0 a 1)"]);
  assert.equal(em_csv(linhas).split("\n").length, 2 * 21 + 2); // o cabeçalho e a quebra do fim
});

test("o lote recusa o que o modelo não prevê", () => {
  assert.throws(() => rodar_lote({ modelo: vila, sementes: [0], variacoes: { antecedencia: [99] } }), /vai de 0 a 15/);
  assert.throws(() => rodar_lote({ modelo: vila, sementes: [0], variacoes: { inexistente: [1] } }), /não tem o parâmetro/);
  assert.throws(() => rodar_lote({ modelo: bando, sementes: [0] }), /não tem fim/);
  assert.throws(() => rodar_lote({ modelo: vila_anos, sementes: [0], variacoes: { cheias: [[2, 99]] } }), /lista de passos de 0 a 29/);
});

test("o lote dos trinta anos aceita anos marcados e fórmulas", () => {
  const linhas = rodar_lote({ modelo: vila_anos, sementes: [0, 1], variacoes: { cheias: [[5, 25]], queda: ["c - q", "c * (1 - q)"] } });
  assert.equal(linhas.length, 2 * 2 * 2); // 2 fórmulas × 2 sementes × 2 painéis
  assert.equal(linhas[0].cheias, "5 25");
  assert.equal(linhas[0].passo, 29);
});

test("uma escolha entra pela linha de comando como lista de opções, e uma opção que não existe é recusada", () => {
  const lote = (param: string) => spawnSync(process.execPath, ["lote.ts", "economia", "--sementes", "0", "--passos", "2", "--param", param],
                                            { cwd: new URL("..", import.meta.url), encoding: "utf-8" });
  const certo = lote("ajuda=dinheiro,alimento_externo"), linhas = certo.stdout.trim().split("\n");
  assert.equal(certo.status, 0, certo.stderr);
  assert.equal(linhas.length, 1 + 2 * 2); // o cabeçalho, 2 opções × 2 painéis
  assert.ok(linhas[1].includes("dinheiro") && linhas[3].includes("alimento_externo"));
  const errado = lote("ajuda=dinheiro_indexado");
  assert.equal(errado.status, 1);
  assert.match(errado.stderr, /ajuda=dinheiro_indexado não vale: é uma destas/);
});
