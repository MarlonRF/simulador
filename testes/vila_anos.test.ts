/**
 * O porte dos trinta anos tem de acompanhar `decadas` do Python (gabarito_anos.json), e as regras
 * que só o simulador tem (fórmulas, cheia de teste, alarmes sorteados) têm de fazer o que dizem.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { vila_anos } from "../modelos/vila_anos.ts";
import { valores_iniciais } from "../nucleo/contrato.ts";
import type { Valores } from "../nucleo/contrato.ts";
import { compilar } from "../nucleo/formula.ts";
import { Sorteio } from "../nucleo/sorteio.ts";

const casos = JSON.parse(readFileSync(new URL("./gabarito_anos.json", import.meta.url), "utf-8"));
const CONFIANCA = "confiança média (0 a 1)", MEMORIA = "memória média da cheia (0 a 1)", SE_VIESSE = "atingidas se a cheia viesse neste ano (famílias)";

/** As séries de cada ano, de 0 a 29, num painel. */
function rodar(valores: Valores, semente: number): Record<string, number>[] {
  const sorteio = new Sorteio(semente), mundo = vila_anos.criar(valores, sorteio), anos = [vila_anos.series(mundo)];
  for (let t = 1; t <= vila_anos.passos!; t++) {
    vila_anos.passo(mundo, valores, sorteio);
    anos.push(vila_anos.series(mundo));
  }
  return anos;
}

for (const caso of casos) {
  const { semente, cheias, falsos, sem_esquecimento, queda, ...numeros } = caso;
  test(`trinta anos como no Python: semente ${semente}, cheias ${cheias}, alarmes falsos ${falsos}${sem_esquecimento ? ", sem esquecimento" : ""}${queda ? ", números mexidos" : ""}`, () => {
    const valores = {
      ...valores_iniciais(vila_anos), cheias, alarmes_falsos: falsos, ...(queda === undefined ? {} : { q: queda }),
      ...(numeros.ganho === undefined ? {} : { ganho: numeros.ganho }), ...(numeros.meia_vida === undefined ? {} : { meia_vida: numeros.meia_vida }),
      ...(sem_esquecimento ? { memoria_anual: "p" } : {}),
    };
    const a = rodar({ ...valores, alerta: false }, semente), b = rodar({ ...valores, alerta: true }, semente);
    for (let ano = 0; ano < 30; ano++) {
      // as médias somam em outra ordem que a do Python: iguais até a 12ª casa
      assert.ok(Math.abs(b[ano][CONFIANCA] - caso.confianca[ano]) < 1e-12, `confiança no ano ${ano}: ${b[ano][CONFIANCA]} e ${caso.confianca[ano]}`);
      assert.ok(Math.abs(b[ano][MEMORIA] - caso.percepcao[ano]) < 1e-12, `memória no ano ${ano}: ${b[ano][MEMORIA]} e ${caso.percepcao[ano]}`);
      assert.equal(a[ano][CONFIANCA], b[ano][CONFIANCA]); // A e B têm a mesma memória e a mesma confiança
      const na_cheia = caso.atingidas[ano];
      assert.equal(a[ano]["cheia neste ano (0 ou 1)"], cheias.includes(ano) ? 1 : 0);
      if (na_cheia.A !== undefined) { // nos anos de cheia, a cheia de teste é a cheia
        assert.deepEqual([a[ano][SE_VIESSE], b[ano][SE_VIESSE]], [na_cheia.A, na_cheia.B], `atingidas na cheia do ano ${ano}`);
        assert.equal(b[ano]["atingidas na cheia deste ano (famílias)"], na_cheia.B);
      }
    }
  });
}

test("a cheia de teste não altera nada: sem cheias nem alarmes, memória fixa, todo ano é igual ao ano 0", () => {
  const valores = { ...valores_iniciais(vila_anos), cheias: [], alarmes_falsos: [], memoria_anual: "p", alerta: true };
  const anos = rodar(valores, 18);
  for (const ano of anos) assert.deepEqual(ano, { ...anos[0] });
});

test('com a regra "proporcional à inicial", a confiança média cai em reta', () => {
  const todos = Array.from({ length: 30 }, (_, ano) => ano);
  const valores = { ...valores_iniciais(vila_anos), cheias: [], alarmes_falsos: todos, q: 0.04, queda: "c0 * (1 - n * q)", memoria_anual: "p", alerta: true };
  const anos = rodar(valores, 18), inicial = anos[0][CONFIANCA];
  for (let ano = 0; ano < 30; ano++) { // no começo do ano t já houve t alarmes
    assert.ok(Math.abs(anos[ano][CONFIANCA] - inicial * Math.max(0, 1 - ano * 0.04)) < 1e-12, `ano ${ano}`);
    assert.equal(anos[ano]["alarmes falsos até aqui"], ano);
  }
});

test('com a regra "fixa", a média cai em reta só enquanto nenhuma família chega a zero', () => {
  const todos = Array.from({ length: 30 }, (_, ano) => ano);
  const valores = { ...valores_iniciais(vila_anos), cheias: [], alarmes_falsos: todos, q: 0.04, queda: "c - q", memoria_anual: "p", alerta: true };
  const anos = rodar(valores, 18);
  assert.ok(anos[1][CONFIANCA] > anos[0][CONFIANCA] - 0.04); // alguma família já tinha menos de 0,04
  assert.ok(anos[29][CONFIANCA] < 0.01 && anos[29][CONFIANCA] >= 0);
});

test("os alarmes sorteados caem em anos livres, e a semente repete o sorteio", () => {
  const valores = { ...valores_iniciais(vila_anos), alarmes_sorteados: 10, alerta: true };
  const falsos = (semente: number) => rodar(valores, semente).map((ano) => ano["alarme falso neste ano (0 ou 1)"]);
  const a = falsos(1);
  assert.equal(a.reduce((s, x) => s + x, 0), 12); // os 2 marcados e os 10 sorteados
  assert.deepEqual([a[2], a[4], a[24], a[12], a[18]], [0, 0, 0, 1, 1]); // nunca num ano de cheia
  assert.deepEqual(falsos(1), a);
  assert.notDeepEqual(falsos(2), a);
});

test("as fórmulas: contas como no Python, e erros explicados", () => {
  const conta = (texto: string, valores: Record<string, number> = {}) => compilar(texto, Object.keys(valores))(Object.values(valores));
  assert.equal(conta("1 + 2 * 3"), 7);
  assert.equal(conta("-2 ** 2"), -4);
  assert.equal(conta("2 ** 3 ** 2"), 512);
  assert.equal(conta("(1 + 2) * 3 / 4 - 0.25"), 2);
  assert.equal(conta("max(0, min(c - q, 1))", { c: 0.3, q: 0.5 }), 0);
  assert.equal(conta("c0 * (1 - n * q)", { c0: 0.8, n: 5, q: 0.1 }), 0.8 * (1 - 5 * 0.1));
  assert.equal(conta("p * 0.5 ** (1 / meia_vida)", { p: 1, meia_vida: 1 }), 0.5);
  assert.equal(conta("1.5e-1 * 2"), 0.3);
  for (const [texto, motivo] of [["", /vazia/], ["c +", /termina/], ["c * (1 - q", /esperava "\)"/], ["x + 1", /não conheço "x"/],
                                 ["sen(c)", /função "sen"/], ["c ^ 2", /use "\*\*"/], ["2 c", /sobrou "c"/], ["c; alert(1)", /sobrou ";"/], ["* c", /não entendi "\*"/]] as const) {
    assert.throws(() => compilar(texto, ["c", "q"]), motivo, texto);
  }
});
