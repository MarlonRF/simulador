/** A busca de parâmetros: a amostra, os vizinhos, a medida do erro e a retomada pelo CSV. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { preparar } from "../calibrar.ts";
import { economia } from "../modelos/economia.ts";
import { amostrar, chave, combinacoes, erro_do_artigo, grade, perfil, tamanho, vizinhos } from "../nucleo/calibracao.ts";
import { Sorteio } from "../nucleo/sorteio.ts";
import type { Buscado } from "../nucleo/calibracao.ts";
import type { Referencia } from "../nucleo/contrato.ts";
import { ler_csv } from "../nucleo/tabela.ts";

const buscados: Buscado[] = [{ nome: "a", min: 0, max: 1, passo: 0.1 }, { nome: "b", min: 10, max: 100, passo: 5 }];
const na_grade = (v: number, b: Buscado) => v >= b.min && v <= b.max && Math.abs((v - b.min) / b.passo - Math.round((v - b.min) / b.passo)) < 1e-9;

test("a amostra fica nas faixas e na grade, e a mesma semente repete a lista", () => {
  const lista = amostrar(buscados, 20, 1);
  assert.equal(lista.length, 20);
  for (const c of lista) for (const b of buscados) assert.ok(na_grade(c[b.nome], b), `${b.nome}=${c[b.nome]}`);
  assert.deepEqual(amostrar(buscados, 20, 1), lista);
  assert.notDeepEqual(amostrar(buscados, 20, 2), lista);
  assert.ok(new Set(lista.map((c) => c.b)).size > 10); // hipercubo: espalha pela faixa, não repete um canto
});

test("a grade inteira quando cabe no número pedido, um sorteio sem repetição quando não cabe", () => {
  const pequenos: Buscado[] = [{ nome: "a", min: 0, max: 0.1, passo: 0.1 }, { nome: "b", min: 10, max: 20, passo: 5 }];
  assert.deepEqual(pequenos.map(tamanho), [2, 3]);
  assert.equal(tamanho({ nome: "c", min: 3, max: 3, passo: 1 }), 1);
  const toda = grade(pequenos);
  assert.equal(toda.length, 6);
  assert.equal(new Set(toda.map((c) => chave(["a", "b"], c))).size, 6);
  assert.deepEqual(toda[0], { a: 0, b: 10 });
  assert.deepEqual(toda[5], { a: 0.1, b: 20 });
  const cabe = combinacoes(pequenos, 6, 1);
  assert.equal(cabe.inteira, true);
  assert.equal(cabe.total, 6);
  const nao_cabe = combinacoes(buscados, 20, 1); // 11 × 19 = 209 combinações
  assert.equal(nao_cabe.inteira, false);
  assert.equal(nao_cabe.total, 209);
  assert.ok(nao_cabe.lista.length <= 20 && nao_cabe.lista.length > 15);
  assert.equal(new Set(nao_cabe.lista.map((c) => chave(["a", "b"], c))).size, nao_cabe.lista.length);
});

test("o perfil acha o mínimo do erro conforme um parâmetro, na grade e na nuvem", () => {
  const curva = (x: number) => (x - 4) ** 2 + 1;
  // uma grade: um parâmetro só variando, cada valor uma faixa, e a parábola é a própria curva
  const exato = perfil(Array.from({ length: 11 }, (_, x): [number, number] => [x, curva(x)]), Infinity);
  assert.equal(exato.contorno.length, 11);
  assert.equal(exato.efeito, 36);
  assert.ok(Math.abs(exato.r2 - 1) < 1e-9);
  assert.ok(Math.abs(exato.minimo!.x - 4) < 1e-9 && Math.abs(exato.minimo!.erro - 1) < 1e-9, JSON.stringify(exato.minimo));
  assert.ok(Math.abs(exato.ajuste!(7) - curva(7)) < 1e-9);
  // uma nuvem: os outros parâmetros só pioram o erro; o contorno de baixo ainda acha o mínimo
  const sorteio = new Sorteio(3);
  const nuvem = Array.from({ length: 300 }, (): [number, number] => { const x = sorteio.uniforme(0, 10); return [x, curva(x) + 5 * sorteio.aleatorio() ** 3]; });
  const p = perfil([...nuvem, [5, Infinity]]);
  assert.equal(p.contorno.length, 15); // √300 passa de 15: o teto
  assert.ok(p.minimo && p.minimo.x > 3 && p.minimo.x < 5, JSON.stringify(p.minimo));
  assert.equal(perfil(nuvem.slice(0, 40)).contorno.length, 6); // poucas combinações, poucas faixas (√40)
  // uma linha em zigue-zague: a parábola explica pouco dela, e não há mínimo declarado
  const zigue = perfil(Array.from({ length: 12 }, (_, x): [number, number] => [x, 5 + (x % 2 ? 3 : 0) + 0.01 * (x - 6) ** 2]), Infinity);
  assert.ok(zigue.r2 < 0.5 && zigue.minimo === null, `${zigue.r2}`);
  assert.equal(exato.borda, null);
  // erro sempre crescente: a parábola teria vértice dentro da faixa, mas o menor erro está no começo
  const crescente = perfil(Array.from({ length: 10 }, (_, x): [number, number] => [x, Math.exp(x / 3)]));
  assert.equal(crescente.minimo, null);
  assert.equal(crescente.borda, "inicio");
  assert.equal(perfil(Array.from({ length: 10 }, (_, x): [number, number] => [x, 10 - x])).borda, "fim");
  // dois valores só: não dá para ajustar uma parábola
  assert.equal(perfil([[1, 2], [2, 3], [1, 1.5]]).ajuste, null);
  assert.deepEqual(perfil([]).contorno, []);
});

test("os vizinhos mexem um parâmetro por vez, um passo, sem sair da faixa", () => {
  assert.deepEqual(vizinhos({ a: 0, b: 50 }, buscados), [{ a: 0.1, b: 50 }, { a: 0, b: 45 }, { a: 0, b: 55 }]);
});

test("o erro relativo é zero sobre a própria curva e 1 quando a simulação é o dobro", () => {
  const ref: Referencia = { serie: "s", rotulo: "artigo, Fig. 1", pontos: [[2, 10], [4, 20]] };
  assert.equal(erro_do_artigo([ref], { s: [0, 0, 10, 0, 20] }, {}).total, 0);
  const { total, por_curva } = erro_do_artigo([ref], { s: [0, 0, 20, 0, 40] }, {});
  assert.deepEqual(por_curva, { "Fig. 1 · s": 1 });
  assert.equal(total, 1);
  // em dólares, a curva é ajustada ao nível da véspera (o passo antes do primeiro ponto)
  assert.equal(erro_do_artigo([{ ...ref, dolares: true }], { s: [0, 5, 5, 0, 10] }, {}).total, 0);
  assert.equal(erro_do_artigo([ref], { s: [] }, {}).total, Infinity); // nada simulado
  // uma curva que é zero no artigo é medida na escala das outras da mesma figura
  const zero: Referencia = { serie: "z", rotulo: "artigo, Fig. 1", pontos: [[2, 0], [4, 0]] };
  assert.deepEqual(erro_do_artigo([ref, zero], { s: [0, 0, 10, 0, 20], z: [0, 0, 5, 0, 10] }, {}).por_curva, { "Fig. 1 · s": 0, "Fig. 1 · z": 1 });
});

test("preparar: os numéricos entram na busca, menos os de custo e os fixados; --param estreita ou fixa", () => {
  const { buscados, fixos } = preparar(economia, { x_max: [20, 60], beta: 0.2 });
  const nomes = buscados.map((b) => b.nome);
  assert.ok(nomes.includes("lam") && nomes.includes("choque") && !nomes.includes("beta") && !nomes.includes("n_trabalhadores"));
  assert.deepEqual(buscados.find((b) => b.nome === "x_max"), { nome: "x_max", min: 20, max: 60, passo: 5 });
  assert.deepEqual(fixos, { beta: 0.2, n_trabalhadores: 1000, dias_aquecimento: 720 });
  assert.throws(() => preparar(economia, { ajuda: 1 }), /não é um parâmetro numérico/);
  assert.throws(() => preparar(economia, { x_max: [0, 60] }), /vai de 10 a 100/);
});

test("a busca grava cada resultado no CSV, retoma pulando as feitas e guarda o melhor em JSON", () => {
  const pasta = mkdtempSync(join(tmpdir(), "calibrar-")), saida = join(pasta, "busca.csv");
  const rodar = () => spawnSync(process.execPath, ["calibrar.ts", "economia", "--sortear", "2", "--sementes", "0", "--nucleos", "1",
    "--param", "n_trabalhadores=100", "--param", "dias_aquecimento=360", "--saida", saida], { cwd: new URL("..", import.meta.url), encoding: "utf-8" });
  const primeira = rodar();
  assert.equal(primeira.status, 0, primeira.stderr);
  assert.match(primeira.stderr, /sorteio: 2 combinações, 2 por fazer/);
  const { colunas, linhas } = ler_csv(readFileSync(saida, "utf-8"));
  assert.equal(linhas.length, 2);
  assert.ok(colunas.includes("erro:Fig. 11b · consumo médio (kg por dia)") && colunas.includes("x_max"));
  // uma combinação sorteada pode dar NaN na simulação (parâmetros extremos numa economia de 100): ela perde, com Infinity
  assert.ok(linhas.every((l) => l.fase === "sorteio" && l.n_trabalhadores === 100 && typeof l.erro_total === "number"));
  assert.ok(linhas.some((l) => Number.isFinite(l.erro_total)));
  const melhor = JSON.parse(readFileSync(join(pasta, "busca_melhor.json"), "utf-8"));
  assert.equal(melhor.modelo, "economia");
  assert.equal(melhor.erro_total, Math.min(...linhas.map((l) => Number(l.erro_total))));
  assert.equal(melhor.valores.n_trabalhadores, 100);
  const segunda = rodar();
  assert.equal(segunda.status, 0, segunda.stderr);
  assert.match(segunda.stderr, /2 combinações já feitas[\s\S]*2 combinações, 0 por fazer/);
  assert.equal(ler_csv(readFileSync(saida, "utf-8")).linhas.length, 2);
  assert.ok(existsSync(saida));
});
