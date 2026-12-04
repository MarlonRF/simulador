/** O porte da vila tem de dar os mesmos números do modelo original em Python (gabarito_vila.json). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { balanco, vila } from "../modelos/vila.ts";
import { valores_iniciais } from "../nucleo/contrato.ts";
import { Rodada } from "../nucleo/rodada.ts";
import { Sorteio } from "../nucleo/sorteio.ts";

const casos = JSON.parse(readFileSync(new URL("./gabarito_vila.json", import.meta.url), "utf-8"));
const diferem = (valores: Record<string, unknown>) => Object.fromEntries(Object.entries(valores).filter(([nome, v]) => nome === "semente" || v !== valores_iniciais(vila)[nome]));

for (const caso of casos) {
  const { semente, ...valores } = caso.valores;
  for (const [nome, alerta] of [["A", false], ["B", true]] as const) {
    test(`vila ${JSON.stringify(diferem(caso.valores))}, comunidade ${nome}`, () => {
      const v = { ...valores_iniciais(vila), ...valores, alerta }, mundo = vila.criar(v, new Sorteio(semente));
      caso.familias.forEach((f: any, i: number) => {
        assert.deepEqual(
          [mundo.distancia[i], mundo.percepcao[i], mundo.confianca[i], mundo.limiar[i], mundo.tempo[i], !!mundo.recebe[i]],
          [f.distancia, f.percepcao, f.confianca, f.limiar, f.tempo, f.recebe], `família ${i}`);
      });
      assert.deepEqual(mundo.contatos, caso.contatos);
      const noite = caso.noites[nome];
      for (let t = 0; t <= vila.passos!; t++) {
        if (t > 0) vila.passo(mundo, v, new Sorteio(0)); // a noite não sorteia nada
        assert.equal(mundo.estado.join(""), noite.historia[t], `situações no passo ${t}`);
        assert.deepEqual([...mundo.sabe.keys()].filter((i) => mundo.sabe[i]), noite.sabiam[t], `quem sabe no passo ${t}`);
      }
      assert.deepEqual(balanco(mundo), noite.balanco);
      const s = vila.series(mundo); // as séries contam o mesmo que o balanço
      assert.deepEqual([s["protegidas (famílias)"], s["atingidas (famílias)"]], [noite.balanco.protegidas, noite.balanco.atingidas]);
    });
  }
}

test("a vila típica do vídeo (semente 18): 15 protegidas em A e 37 em B, de 50", () => {
  assert.deepEqual(casos[0].noites.A.balanco, { area: 50, protegidas: 15, atingidas: 35, sem_tempo: 34 });
  assert.deepEqual(casos[0].noites.B.balanco, { area: 50, protegidas: 37, atingidas: 13, sem_tempo: 13 });
});

test("a confiança e a memória iniciais saem da faixa pedida, sem mexer no resto da vila", () => {
  const padrao = vila.criar({ ...valores_iniciais(vila), alerta: true }, new Sorteio(18));
  const escolhida = vila.criar({ ...valores_iniciais(vila), alerta: true, confianca_min: 0.8, confianca_max: 0.8, percepcao_min: 0.2, percepcao_max: 0.4 }, new Sorteio(18));
  assert.ok(escolhida.confianca.every((c) => c === 0.8)); // os dois extremos iguais: todas com o mesmo valor
  assert.ok(escolhida.percepcao.every((p) => p >= 0.2 && p <= 0.4));
  assert.ok(Math.abs(escolhida.percepcao.reduce((s, p) => s + p, 0) / 100 - 0.3) < 0.03);
  for (const campo of ["limiar", "tempo", "recebe", "contatos"] as const) assert.deepEqual(escolhida[campo], padrao[campo], campo);
});

test("a ficha de cada família acompanha o desenho, a não ser quando há agentes demais", () => {
  const com_ficha = new Rodada(vila, valores_iniciais(vila), 18).quadro().paineis[1].retrato;
  assert.equal(com_ficha.atributos!.length, 12);
  assert.ok(com_ficha.atributos!.every((a) => a.valores.length === 100));
  const confianca = com_ficha.atributos!.find((a) => a.nome === "confiança no alerta (0 a 1)")!;
  assert.ok(Math.abs(confianca.valores[0] - 0.6614305484952444) < 1e-7); // a da família 0 da semente 18, com a precisão de 32 bits
  assert.equal(new Rodada(vila, { ...valores_iniciais(vila), lado: 100 }, 18).quadro().paineis[0].retrato.atributos, undefined);
});

test("as séries da noite fecham as contas da área inundável", () => {
  const v = { ...valores_iniciais(vila), alerta: true }, mundo = vila.criar(v, new Sorteio(18));
  for (let t = 1; t <= vila.passos!; t++) vila.passo(mundo, v, new Sorteio(0));
  const s = vila.series(mundo), soma = (trecho: string) => Object.entries(s).filter(([nome]) => nome.includes(trecho)).reduce((total, [, x]) => total + x, 0);
  const situacoes = ["não sabem do alerta", "sabem do alerta, sem ação", "em busca de confirmação", "em preparação", "protegidas", "atingidas"]
    .reduce((total, nome) => total + s[`${nome} (famílias)`], 0);
  assert.equal(situacoes, 50); // toda família da área está numa situação
  assert.equal(soma("famílias, proteção em"), 50); // e num tempo de proteção
  assert.equal(soma("atingidas, proteção em"), s["atingidas (famílias)"]);
  assert.equal(soma("e foram atingidas"), 13); // as 13 atingidas de B tinham decidido (o "sem_tempo" do Python)
});
