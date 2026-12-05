/**
 * A aba Conjunto: o modelo em várias sementes, com médias, faixas e a tabela do fim das rodadas,
 * e a exportação de dados, parâmetros e gráficos. As abas Calibração e Resultados estão em
 * calibracao.ts e usam `executar` daqui.
 */
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao } from "../nucleo/protocolo.ts";
import { efeito, passos_da_tabela, resumir } from "../nucleo/tabela.ts";
import type { Faixa, Tabela } from "../nucleo/tabela.ts";
import { rodar_conjunto } from "./conjunto.ts";
import { exportar_zip } from "./exportar.ts";
import type { Experimento } from "./exportar.ts";
import { abrir_fonte } from "./fonte.ts";
import { Graficos } from "./graficos.ts";

/** O que as abas precisam saber da tela. */
export interface Contexto {
  /** O modelo escolhido e os valores dos controles, agora. */
  atual(): { id_modelo: string; modelo: Descricao; valores: Valores };
  escuro(): boolean;
  avisar(mensagem: string): void;
  /** Põe nos controles os valores de um parametros.json (ou de um resultado da calibração) e volta à Simulação. */
  carregar(dados: Record<string, unknown>, origem: string): void;
}

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const inteiro = (id: string, minimo: number, maximo: number) => Math.round(Math.min(maximo, Math.max(minimo, el<HTMLInputElement>(id).valueAsNumber || minimo)));

/** Liga os botões de uma aba a um trabalho demorado: mostra o progresso e permite cancelar. */
export async function executar(prefixo: string, contexto: Contexto, trabalho: (progresso: (feito: number) => void, cancelado: () => boolean) => Promise<void>): Promise<void> {
  const rodar = el<HTMLButtonElement>(`${prefixo}_rodar`), cancelar = el<HTMLButtonElement>(`${prefixo}_cancelar`), barra = el<HTMLProgressElement>(`${prefixo}_progresso`);
  let parar = false;
  cancelar.onclick = () => { parar = true; };
  rodar.disabled = true;
  cancelar.hidden = barra.hidden = false;
  barra.value = 0;
  try {
    await trabalho((feito) => { barra.value = feito; }, () => parar);
  } catch (erro) {
    contexto.avisar(`O experimento parou: ${erro instanceof Error ? erro.message : erro}`);
  } finally {
    rodar.disabled = false;
    cancelar.hidden = barra.hidden = true;
  }
}

/** Monta a aba Conjunto e devolve o que a tela chama quando algo muda. */
export function montar_experimentos(contexto: Contexto): { ao_trocar_modelo(): void; ao_mudar_valores(): void; definir_tema(escuro: boolean): void; ao_mudar_escala_do_artigo(): void } {
  const graficos = new Graficos(el("conjunto_graficos"));
  let conjunto: { experimento: Experimento; tabela: Tabela; segundos: number } | null = null;
  const faixa = () => el<HTMLSelectElement>("conjunto_faixa").value as Faixa;

  function mostrar_conjunto(desatualizado = false): void {
    if (!conjunto) return;
    const { tabela, segundos } = conjunto, n = tabela.sementes.length, fim = passos_da_tabela(tabela) - 1;
    el("conjunto_estado").textContent = n === 0 ? "Nenhuma simulação terminou."
      : `${n} simulações, sementes ${tabela.sementes[0]} a ${tabela.sementes[n - 1]}, em ${numero.format(segundos)} s.`
        + (desatualizado ? " Os controles mudaram depois deste conjunto: rode de novo para atualizar." : "");
    el<HTMLButtonElement>("conjunto_exportar").disabled = n === 0;
    if (n === 0 || desatualizado) return; // os gráficos e a tabela continuam os do conjunto rodado
    graficos.atualizar(faixa());
    // a tabela do fim das rodadas: uma linha por série, as contas de cada painel e a diferença entre eles
    const dois = tabela.paineis.length > 1, celulas = (v: number[]) => {
      const r = resumir(v);
      return [r.media, r.minimo, r.maximo, r.desvio].map((x) => `<td>${Number.isFinite(x) ? numero.format(x) : "—"}</td>`).join("");
    };
    el("conjunto_tabela").innerHTML =
      `<caption>No fim das rodadas (${tabela.rotulos[fim] ?? `passo ${fim}`})</caption>`
      + `<tr><th rowspan="2">série</th>${tabela.paineis.map((p) => `<th colspan="4">${p || "todas as simulações"}</th>`).join("")}${dois ? '<th colspan="4">primeiro menos o último</th>' : ""}</tr>`
      + `<tr>${"<th>média</th><th>mínimo</th><th>máximo</th><th>desvio-padrão</th>".repeat(tabela.paineis.length + (dois ? 1 : 0))}</tr>`
      + Object.keys(tabela.series).map((serie) => `<tr><td>${serie}</td>${tabela.series[serie].map((rodadas) => celulas(rodadas.map((r) => r[fim]))).join("")}`
        + `${dois ? celulas(efeito(tabela, serie).map((r) => r[fim])) : ""}</tr>`).join("");
  }

  el("conjunto_rodar").addEventListener("click", () => executar("conjunto", contexto, async (progresso, cancelado) => {
    const { id_modelo, modelo, valores } = contexto.atual(), fonte = abrir_fonte(), inicio = performance.now();
    const passos = inteiro("conjunto_passos", 1, modelo.passos ?? 100000);
    const primeira = inteiro("conjunto_semente", 0, 4294960000), sementes = Array.from({ length: inteiro("conjunto_n", 2, 1000) }, (_, k) => primeira + k);
    try {
      const experimento = { motor: fonte.origem, id_modelo, modelo, valores: structuredClone(valores), passos };
      const tabela = await rodar_conjunto({ fonte, id_modelo, modelo, valores: experimento.valores, sementes, passos, progresso, cancelado });
      conjunto = { experimento, tabela, segundos: (performance.now() - inicio) / 1000 };
      graficos.preparar(modelo, tabela, experimento.valores);
      mostrar_conjunto();
    } finally {
      fonte.fechar();
    }
  }));
  el("conjunto_faixa").addEventListener("change", () => mostrar_conjunto());
  el("conjunto_exportar").addEventListener("click", async () => {
    if (!conjunto) return;
    const { experimento, tabela } = conjunto;
    await exportar_zip(`conjunto_${experimento.id_modelo}_${tabela.sementes.length}_sementes.zip`, { experimento, tabela, faixa: faixa(), imagens: await graficos.imagens() });
  });

  return {
    ao_trocar_modelo() {
      const { modelo } = contexto.atual();
      conjunto = null;
      for (const id of ["conjunto_graficos", "conjunto_tabela"]) el(id).replaceChildren();
      el("conjunto_estado").textContent = "";
      el<HTMLButtonElement>("conjunto_exportar").disabled = true;
      const passos = el<HTMLInputElement>("conjunto_passos");
      passos.value = String(modelo.passos ?? 200);
      passos.max = String(modelo.passos ?? 100000);
      passos.disabled = modelo.passos !== undefined; // um modelo com fim roda sempre até o fim
    },
    ao_mudar_valores() {
      mostrar_conjunto(true);
    },
    definir_tema(escuro) {
      graficos.definir_tema(escuro);
    },
    ao_mudar_escala_do_artigo() {
      graficos.atualizar();
    },
  };
}
