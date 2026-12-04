/** As contas sobre a tabela de resultados (resumo, efeito, CSV) e o arquivo .zip da exportação. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { efeito, em_csv, linhas_de_dados, linhas_de_resumo, passos_da_tabela, resumir, resumo_no_tempo } from "../nucleo/tabela.ts";
import type { Tabela } from "../nucleo/tabela.ts";
import { criar_zip } from "../nucleo/zip.ts";

// 2 painéis, 3 sementes, 2 passos
const tabela: Tabela = {
  paineis: ["A", "B"], sementes: [0, 1, 2], rotulos: ["18h00", "18h15"],
  series: { "atingidas (famílias)": [[[0, 30], [0, 40], [0, 50]], [[0, 10], [0, 10], [0, 30]]] },
};

test("o resumo de uma lista: média, faixas e desvio-padrão da amostra", () => {
  const v = [2, 4, 4, 4, 5, 5, 7, 9];
  assert.deepEqual(resumir(v), { media: 5, baixo: 2, alto: 9, desvio: Math.sqrt(32 / 7), minimo: 2, maximo: 9 });
  assert.deepEqual([resumir(v, "quartis").baixo, resumir(v, "quartis").alto], [4, 5.5]);
  assert.deepEqual([resumir(v, "desvio").baixo, resumir(v, "desvio").alto], [5 - Math.sqrt(32 / 7), 5 + Math.sqrt(32 / 7)]);
  assert.equal(resumir([1, NaN, 3]).media, 2); // o que não é número fica de fora
  assert.ok(Number.isNaN(resumir([]).media));
  assert.equal(resumir([7]).desvio, 0);
});

test("o resumo no tempo e o efeito de um painel sobre o outro", () => {
  assert.equal(passos_da_tabela(tabela), 2);
  assert.deepEqual(resumo_no_tempo(tabela, "atingidas (famílias)", 0).map((r) => [r.media, r.baixo, r.alto]), [[0, 0, 0], [40, 30, 50]]);
  assert.deepEqual(efeito(tabela, "atingidas (famílias)"), [[0, 20], [0, 30], [0, 20]]); // A − B, semente a semente
  const em_porcento = efeito(tabela, "atingidas (famílias)", true);
  assert.ok(Number.isNaN(em_porcento[0][0])); // sem atingidas em A, não há porcentagem
  assert.deepEqual(em_porcento.map((r) => r[1]), [(100 * 20) / 30, 75, 40]);
});

test("as linhas para exportar", () => {
  const dados = linhas_de_dados(tabela);
  assert.equal(dados.length, 3 * 2 * 2);
  assert.deepEqual(dados[1], { semente: 0, painel: "A", passo: 1, rotulo: "18h15", "atingidas (famílias)": 30 });
  const { desvio, ...resumo } = linhas_de_resumo(tabela, "min_max")[3];
  assert.deepEqual(resumo, { serie: "atingidas (famílias)", painel: "B", passo: 1, rotulo: "18h15", sementes: 3, media: 50 / 3, baixo: 10, alto: 30 });
  assert.ok(Math.abs((desvio as number) - Math.sqrt(400 / 3)) < 1e-12);
  assert.equal(em_csv([{ a: 1, b: 'diz "oi", e sai' }]), 'a,b\n1,"diz ""oi"", e sai"\n');
});

test("o .zip abre no Python com os arquivos e os conteúdos certos", (t) => {
  const arquivos = [
    { nome: "dados.csv", dados: new TextEncoder().encode(em_csv(linhas_de_dados(tabela))) },
    { nome: "parâmetros.json", dados: new TextEncoder().encode('{"ação": "é"}') },
    { nome: "graficos/vazio.png", dados: new Uint8Array(0) },
    { nome: "graficos/bytes.bin", dados: Uint8Array.from({ length: 1000 }, (_, i) => i % 256) },
  ];
  const pasta = mkdtempSync(join(tmpdir(), "simulador-")), caminho = join(pasta, "teste.zip");
  try {
    writeFileSync(caminho, criar_zip(arquivos));
    const conferir = "import sys, zipfile, json\nz = zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\n"
      + "print(json.dumps({n: z.read(n).hex() for n in z.namelist()}))";
    const python = spawnSync("python3", ["-c", conferir, caminho], { encoding: "utf-8" });
    if (python.error) return t.skip(`python3 não rodou: ${python.error.message}`);
    assert.equal(python.status, 0, python.stderr);
    assert.deepEqual(JSON.parse(python.stdout), Object.fromEntries(arquivos.map((a) => [a.nome, Buffer.from(a.dados).toString("hex")])));
  } finally {
    rmSync(pasta, { recursive: true });
  }
});
