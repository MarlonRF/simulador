/**
 * A exportação dos resultados: um .zip com os dados de cada rodada, o resumo entre sementes, os
 * parâmetros usados (para repetir o experimento) e os gráficos como imagens.
 */
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao } from "../nucleo/protocolo.ts";
import { em_csv, linhas_de_dados, linhas_de_resumo } from "../nucleo/tabela.ts";
import type { Faixa, Linha, Tabela } from "../nucleo/tabela.ts";
import { criar_zip } from "../nucleo/zip.ts";

/** A versão do aplicativo, gravada nos parâmetros exportados. Acompanha a do package.json. */
export const VERSAO_DO_APLICATIVO = "0.3.0";

/** Entrega um arquivo ao usuário, pelo navegador. */
export function baixar(conteudo: Blob, nome: string): void {
  const elo = document.createElement("a");
  elo.href = URL.createObjectURL(conteudo);
  elo.download = nome;
  elo.click();
  URL.revokeObjectURL(elo.href);
}

export interface Experimento {
  /** De onde vieram as rodadas: "" para os modelos do aplicativo, ou o endereço do motor. */
  motor: string;
  id_modelo: string;
  modelo: Descricao;
  valores: Valores;
  passos: number;
  /** O que mais descreve o experimento (o parâmetro varrido e os valores, por exemplo). */
  extra?: Record<string, unknown>;
}

/** O que é preciso para repetir o experimento: modelo, valores de todos os parâmetros, sementes e passos. */
export function parametros_usados(e: Experimento, sementes: number[], faixa: Faixa): Record<string, unknown> {
  return {
    aplicativo: "simulador", versao: VERSAO_DO_APLICATIVO, gerado_em: new Date().toISOString(),
    motor: e.motor || "modelos em TypeScript, no navegador", modelo: e.id_modelo, nome_do_modelo: e.modelo.nome,
    sementes, passos: e.passos, faixa_em_volta_da_media: faixa, valores: e.valores,
    // cada painel roda com os valores acima e mais os que ele fixa
    paineis: (e.modelo.paineis ?? []).map((p) => ({ nome: p.nome, fixa: p.fixa })), ...e.extra,
  };
}

const texto = (t: string) => new TextEncoder().encode(t);

/** Monta e entrega o .zip. `dados` e `resumo`, quando dados, substituem as tabelas tiradas de `tabela`. */
export async function exportar_zip(nome: string, o: {
  experimento: Experimento; tabela: Tabela; faixa: Faixa; imagens: { nome: string; png: Blob }[]; dados?: Linha[]; resumo?: Linha[];
}): Promise<void> {
  const arquivos = [
    { nome: "dados.csv", dados: texto(em_csv(o.dados ?? linhas_de_dados(o.tabela))) },
    { nome: "parametros.json", dados: texto(JSON.stringify(parametros_usados(o.experimento, o.tabela.sementes, o.faixa), null, 2) + "\n") },
  ];
  // com uma semente só, o resumo repetiria os dados
  if (o.tabela.sementes.length > 1) arquivos.push({ nome: "resumo.csv", dados: texto(em_csv(o.resumo ?? linhas_de_resumo(o.tabela, o.faixa))) });
  for (const imagem of o.imagens) arquivos.push({ nome: `graficos/${imagem.nome}`, dados: new Uint8Array(await imagem.png.arrayBuffer()) });
  baixar(new Blob([criar_zip(arquivos).buffer as ArrayBuffer], { type: "application/zip" }), nome);
}
