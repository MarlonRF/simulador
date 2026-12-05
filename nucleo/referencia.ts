/**
 * As curvas de referência (as do artigo) postas na escala da simulação: em que painel cada uma
 * vale, os valores prontos para traçar e o erro médio em relação à série simulada. Sem tela,
 * para os testes.
 */
import type { Painel, Referencia, Valores } from "./contrato.ts";

/** Como mostrar as curvas em dólares: ajustadas ao nível da véspera na simulação, em dólares, ou nenhuma curva. */
export type EscalaDoArtigo = "pre_choque" | "dolares" | "oculto";

/** A referência vale num painel quando cada chave de `quando` bate com os valores em vigor nele (uma lista é "um destes"). */
export function vale_no_painel(ref: Referencia, valores: Valores, painel?: Painel): boolean {
  const em_vigor: Record<string, unknown> = { ...valores, ...painel?.fixa };
  return Object.entries(ref.quando ?? {}).every(([nome, esperado]) =>
    Array.isArray(esperado) ? esperado.includes(em_vigor[nome]) : em_vigor[nome] === esperado);
}

/**
 * O fator que põe uma curva em dólares no nível da simulação: o valor simulado na véspera da
 * enchente dividido pelo primeiro ponto do artigo (que é a véspera, ou o estado sem choque).
 * NaN enquanto a véspera não foi simulada.
 */
export function fator_pre_choque(ref: Referencia, vespera: number): number {
  const base = ref.pontos[0]?.[1];
  return base ? vespera / base : NaN;
}

/**
 * A curva pronta para traçar sobre `x` (os passos, ou os valores do parâmetro na varredura): nula
 * onde o artigo não tem ponto. `fator` multiplica os valores (1 em dólares; o de `fator_pre_choque`
 * na escala ajustada). `erro` é a média de |artigo − simulação| nos pontos em que as duas existem.
 */
export function curva_de_referencia(ref: Referencia, x: number[], media: number[], fator: number, valores: Valores): { y: (number | null)[]; erro: number } {
  const escala = fator * (ref.vezes_parametro ? Number(valores[ref.vezes_parametro]) : 1);
  const y: (number | null)[] = x.map(() => null);
  let soma = 0, n = 0;
  if (Number.isFinite(escala)) {
    for (const [xr, valor] of ref.pontos) {
      const i = x.findIndex((v) => Math.abs(v - xr) < 1e-9);
      if (i < 0) continue;
      y[i] = valor * escala;
      if (Number.isFinite(media[i])) { soma += Math.abs(valor * escala - media[i]); n++; }
    }
  }
  return { y, erro: n ? soma / n : NaN };
}
