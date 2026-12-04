/**
 * Um conjunto de rodadas: o mesmo modelo, com os mesmos valores, em várias sementes. As rodadas
 * são pedidas pela fonte de quadros, passo a passo, e por isso servem a qualquer motor.
 */
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao, PedidoDeQuadro, Quadro } from "../nucleo/protocolo.ts";
import type { Tabela } from "../nucleo/tabela.ts";
import type { Fonte } from "./fonte.ts";

export interface PedidoDeConjunto {
  /** Uma fonte só para o conjunto; quem chama a fecha no fim. */
  fonte: Fonte;
  id_modelo: string;
  modelo: Descricao;
  valores: Valores;
  sementes: number[];
  /** Quantos passos cada rodada dá. */
  passos: number;
  /** Chamada a cada passo, com a parte já feita (0 a 1). */
  progresso(feito: number): void;
  /** Consultada a cada passo: se devolver verdadeiro, o conjunto para e devolve as rodadas completas. */
  cancelado(): boolean;
}

/** Uma tabela vazia para as rodadas de um modelo. */
export function nova_tabela(modelo: Descricao): Tabela {
  return { paineis: (modelo.paineis ?? [{ nome: "" }]).map((p) => p.nome), sementes: [], rotulos: [], series: {} };
}

/** Acrescenta à rodada de índice `s` da tabela as séries de um quadro. */
export function anotar(tabela: Tabela, s: number, quadro: Quadro): void {
  tabela.rotulos[quadro.t] = quadro.rotulo;
  quadro.paineis.forEach((painel, k) => {
    for (const [nome, valor] of Object.entries(painel.series)) {
      const da_serie = (tabela.series[nome] ??= tabela.paineis.map(() => []));
      (da_serie[k][s] ??= []).push(valor);
    }
  });
}

/** Roda o conjunto e devolve a tabela com as séries de todas as rodadas. Pede os quadros sem o desenho. */
export async function rodar_conjunto(p: PedidoDeConjunto): Promise<Tabela> {
  const pedir = (pedido: PedidoDeQuadro) => new Promise<Quadro>((resolver, rejeitar) => {
    p.fonte.ao_receber = resolver;
    p.fonte.ao_falhar = (mensagem) => rejeitar(new Error(mensagem));
    p.fonte.pedir(pedido);
  });
  const tabela = nova_tabela(p.modelo), total = p.sementes.length * (p.passos + 1);
  for (const [s, semente] of p.sementes.entries()) {
    for (let t = 0; t <= p.passos; t++) {
      if (p.cancelado()) { // a rodada pela metade fica de fora
        for (const paineis of Object.values(tabela.series)) for (const rodadas of paineis) rodadas.length = s;
        return tabela;
      }
      anotar(tabela, s, await pedir(t === 0
        ? { tipo: "reiniciar", geracao: s, modelo: p.id_modelo, valores: p.valores, semente, sem_desenho: true } : { tipo: "passo", geracao: s }));
      p.progresso((s * (p.passos + 1) + t + 1) / total);
    }
    tabela.sementes.push(semente);
  }
  return tabela;
}
