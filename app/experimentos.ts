/**
 * As abas de experimento. Conjunto: o modelo em várias sementes, com médias, faixas e a tabela do
 * fim das rodadas. Calibração: a varredura (um conjunto para cada valor de um parâmetro, com o
 * resultado final em função desse valor) e a tabela dos resultados da busca automática de
 * parâmetros (calibrar.ts), em que clicar numa linha carrega os parâmetros dela. Conjunto e
 * varredura exportam dados, parâmetros e gráficos.
 */
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao } from "../nucleo/protocolo.ts";
import { efeito, ler_csv, passos_da_tabela, resumir } from "../nucleo/tabela.ts";
import type { Faixa, Linha, Tabela } from "../nucleo/tabela.ts";
import { rodar_conjunto } from "./conjunto.ts";
import { exportar_zip } from "./exportar.ts";
import type { Experimento } from "./exportar.ts";
import { abrir_fonte } from "./fonte.ts";
import { vale_no_painel } from "../nucleo/referencia.ts";
import { Graficos, acompanhar_largura, ajustar_largura, imagem_da_peca, nome_de_arquivo, peca_de_linhas, referencia_tracada } from "./graficos.ts";
import type { Curva, Peca, Tracado } from "./graficos.ts";

/** O que as abas precisam saber da tela. */
export interface Contexto {
  /** O modelo escolhido e os valores dos controles, agora. */
  atual(): { id_modelo: string; modelo: Descricao; valores: Valores };
  escuro(): boolean;
  avisar(mensagem: string): void;
  /** Põe nos controles os valores de um parametros.json (ou de uma linha do CSV da busca) e volta à Simulação. */
  carregar(dados: Record<string, unknown>, origem: string): void;
}

/** Quantas linhas do CSV da busca vão para a tabela, as de menor erro. */
const LINHAS_DA_BUSCA = 300; // ponytail: acima disso a tabela pesa e ninguém rola até lá

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const escrito = (v: number) => (Number.isFinite(v) ? numero.format(v) : "—");
const inteiro = (id: string, minimo: number, maximo: number) => Math.round(Math.min(maximo, Math.max(minimo, el<HTMLInputElement>(id).valueAsNumber || minimo)));
const sementes_de = (prefixo: string) => {
  const primeira = inteiro(`${prefixo}_semente`, 0, 4294960000);
  return Array.from({ length: inteiro(`${prefixo}_n`, 2, 1000) }, (_, k) => primeira + k);
};

/** Liga os botões de uma aba a um trabalho demorado: mostra o progresso e permite cancelar. */
async function executar(prefixo: string, contexto: Contexto, trabalho: (progresso: (feito: number) => void, cancelado: () => boolean) => Promise<void>): Promise<void> {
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

/** Monta as duas abas e devolve o que a tela chama quando algo muda. */
export function montar_experimentos(contexto: Contexto): { ao_trocar_modelo(): void; ao_mudar_valores(): void; definir_tema(escuro: boolean): void; ao_mudar_escala_do_artigo(): void } {
  // ---------------------------------------------------------------- conjunto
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
    try {
      const experimento = { motor: fonte.origem, id_modelo, modelo, valores: structuredClone(valores), passos };
      const tabela = await rodar_conjunto({ fonte, id_modelo, modelo, valores: experimento.valores, sementes: sementes_de("conjunto"), passos, progresso, cancelado });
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

  // ---------------------------------------------------------------- varredura
  let varredura: { experimento: Experimento; parametro: string; valores: number[]; tabelas: Tabela[] } | null = null;
  let pecas: Peca[] = [];
  const faixa_v = () => el<HTMLSelectElement>("varredura_faixa").value as Faixa;
  acompanhar_largura(el("varredura_graficos"), () => pecas);
  const lista = el<HTMLSelectElement>("varredura_parametro");

  function ajustar_faixa_do_parametro(): void {
    const p = contexto.atual().modelo.parametros[lista.value];
    if (p?.tipo !== "numero") return;
    // uns 10 valores, em múltiplos do passo do controle
    const salto = Math.max(1, Math.round((p.max - p.min) / p.passo / 10)) * p.passo;
    for (const [id, valor] of [["varredura_de", p.min], ["varredura_ate", p.max], ["varredura_salto", Number(salto.toFixed(10))]] as const) {
      el<HTMLInputElement>(id).value = String(valor);
      el<HTMLInputElement>(id).step = String(p.passo);
    }
  }

  /** O passo em que o valor de cada rodada é lido: o do campo "ler no passo", ou o último. */
  const passo_lido = (tabela: Tabela) => {
    const fim = passos_da_tabela(tabela) - 1, pedido = el<HTMLInputElement>("varredura_passo").valueAsNumber;
    return Number.isFinite(pedido) ? Math.max(0, Math.min(fim, Math.round(pedido))) : fim;
  };
  /** O valor de uma série no passo lido de cada rodada, por painel: [painel][semente]. */
  const finais = (tabela: Tabela, serie: string) => (tabela.series[serie] ?? []).map((rodadas) => rodadas.map((r) => r[passo_lido(tabela)]));

  function mostrar_varredura(): void {
    if (!varredura) return;
    const { parametro, valores, tabelas, experimento } = varredura, serie = el<HTMLSelectElement>("varredura_serie").value, f = faixa_v();
    const caixa = el("varredura_graficos"), paineis = tabelas[0].paineis, rotulo = experimento.modelo.parametros[parametro].rotulo;
    for (const peca of pecas) for (const q of peca.quadros) q.destroy();
    caixa.replaceChildren();
    const escuro = contexto.escuro(), tinta = escuro ? "#F2F2F2" : "#1A1A1A", cinza = escuro ? "#9A9A9A" : "#7A7A7A";
    const curva = (por_valor: number[][]) => {
      const r = por_valor.map((v) => resumir(v, f));
      return { media: r.map((x) => x.media), baixo: r.map((x) => x.baixo), alto: r.map((x) => x.alto) };
    };
    const tracados: Tracado[] = paineis.map((nome, k) => ({ rotulo: nome || serie, cor: paineis.length > 1 && k === 0 ? cinza : tinta, tracejada: paineis.length > 1 && k === 0 }));
    const curvas: Curva[] = paineis.map((_, k) => curva(tabelas.map((t) => finais(t, serie)[k])));
    // as curvas do artigo para este parâmetro e esta série, no painel em que valem; o nível da véspera vem da primeira tabela
    const lido = passo_lido(tabelas[0]), erros: string[] = [];
    for (const ref of (experimento.modelo.referencias_de_parametro?.[parametro] ?? []).filter((r) => r.serie === serie)) {
      paineis.forEach((nome, k) => {
        if (!vale_no_painel(ref, experimento.valores, experimento.modelo.paineis?.[k])) return;
        const vespera = resumir(tabelas[0].series[serie][k].map((r) => r[ref.vespera ?? 0])).media;
        const { y, erro } = referencia_tracada(ref, valores, curvas[k].media, vespera, experimento.valores);
        const aviso = ref.passo !== undefined && ref.passo !== lido ? ` (lido no ${tabelas[0].rotulos[ref.passo] ?? `passo ${ref.passo}`})` : "";
        tracados.push({ rotulo: [ref.rotulo + aviso, paineis.length > 1 ? nome : ""].filter(Boolean).join(" · "), cor: tracados[k].cor, pontilhada: true });
        curvas.push({ media: y as number[], baixo: y as number[], alto: y as number[] });
        if (Number.isFinite(erro)) erros.push(escrito(erro));
      });
    }
    const quando = tabelas[0].rotulos[lido] ?? `passo ${lido}`;
    const principal = peca_de_linhas(caixa, escuro, `${serie}, no ${quando}, conforme o parâmetro`, tracados, { eixo_x: rotulo, eixo_y: serie, pontos: true });
    principal.por(valores, curvas);
    principal.erro.textContent = erros.length ? `erro médio vs. artigo: ${erros.join(", ")}` : "";
    pecas = [principal];
    if (paineis.length > 1) {
      const diferenca = peca_de_linhas(caixa, escuro, `Efeito conforme o parâmetro: ${serie}`, [{ rotulo: `${paineis[0]} menos ${paineis[paineis.length - 1]}`, cor: tinta }],
        { eixo_x: rotulo, eixo_y: "primeiro menos o último", pontos: true });
      diferenca.por(valores, [curva(tabelas.map((t) => efeito(t, serie).map((r) => r[r.length - 1])))]);
      pecas.push(diferenca);
    }
    ajustar_largura(pecas);
  }

  el("varredura_rodar").addEventListener("click", () => executar("varredura", contexto, async (progresso, cancelado) => {
    const { id_modelo, modelo, valores } = contexto.atual(), parametro = lista.value, p = modelo.parametros[parametro];
    if (p?.tipo !== "numero") throw new Error("escolha um parâmetro numérico");
    const de = el<HTMLInputElement>("varredura_de").valueAsNumber, ate = el<HTMLInputElement>("varredura_ate").valueAsNumber, salto = el<HTMLInputElement>("varredura_salto").valueAsNumber;
    if (!(de >= p.min && ate <= p.max && ate >= de && salto > 0)) throw new Error(`a faixa tem de ficar entre ${p.min} e ${p.max}, com um salto maior que zero`);
    const quantos = Math.floor((ate - de) / salto + 1e-9) + 1;
    if (quantos > 100) throw new Error(`a faixa dá ${quantos} valores; o máximo é 100`);
    const valores_x = Array.from({ length: quantos }, (_, k) => Number((de + k * salto).toFixed(10)));
    const passos = modelo.passos ?? inteiro("conjunto_passos", 1, 100000), sementes = sementes_de("varredura"), fonte = abrir_fonte();
    const base = structuredClone(valores), tabelas: Tabela[] = [];
    try {
      for (const [k, x] of valores_x.entries()) {
        const tabela = await rodar_conjunto({ fonte, id_modelo, modelo, valores: { ...base, [parametro]: x }, sementes, passos, cancelado,
                                              progresso: (feito) => progresso((k + feito) / quantos) });
        if (cancelado()) break; // um valor pela metade fica de fora
        tabelas.push(tabela);
      }
    } finally {
      fonte.fechar();
    }
    el<HTMLButtonElement>("varredura_exportar").disabled = tabelas.length === 0;
    if (tabelas.length === 0) return;
    const experimento = { motor: fonte.origem, id_modelo, modelo, valores: base, passos, extra: { varredura: { parametro, valores: valores_x.slice(0, tabelas.length), passo_lido: passo_lido(tabelas[0]) } } };
    varredura = { experimento, parametro, valores: valores_x.slice(0, tabelas.length), tabelas };
    const series = Object.keys(tabelas[0].series), escolha = el<HTMLSelectElement>("varredura_serie"), antes = escolha.value;
    escolha.innerHTML = series.map((s) => `<option>${s}</option>`).join("");
    escolha.value = series.includes(antes) ? antes : modelo.monitores?.[0] ?? series[0];
    mostrar_varredura();
  }));
  el("varredura_serie").addEventListener("change", mostrar_varredura);
  el("varredura_faixa").addEventListener("change", mostrar_varredura);
  el("varredura_passo").addEventListener("change", mostrar_varredura);
  lista.addEventListener("change", ajustar_faixa_do_parametro);
  el("varredura_exportar").addEventListener("click", async () => {
    if (!varredura) return;
    const { experimento, parametro, valores, tabelas } = varredura, f = faixa_v(), dados: Linha[] = [], resumo: Linha[] = [];
    tabelas.forEach((tabela, k) => {
      for (const serie of Object.keys(tabela.series)) {
        finais(tabela, serie).forEach((por_semente, painel) => {
          const r = resumir(por_semente, f);
          resumo.push({ [parametro]: valores[k], serie, painel: tabela.paineis[painel], sementes: por_semente.length, media: r.media, baixo: r.baixo, alto: r.alto, desvio: r.desvio });
        });
      }
      tabela.sementes.forEach((semente, s) => tabela.paineis.forEach((painel, i) => {
        dados.push({ [parametro]: valores[k], semente, painel, ...Object.fromEntries(Object.keys(tabela.series).map((serie) => [serie, finais(tabela, serie)[i][s]])) });
      }));
    });
    const imagens = await Promise.all(pecas.map(async (peca) => ({ nome: `${nome_de_arquivo(peca.titulo)}.png`, png: await imagem_da_peca(peca, contexto.escuro()) })));
    await exportar_zip(`varredura_${experimento.id_modelo}_${parametro}.zip`, { experimento, tabela: tabelas[0], faixa: f, imagens, dados, resumo });
  });

  // ---------------------------------------------------------------- calibração: os resultados da busca
  const tabela_da_busca = el("calibracao_tabela"), numero4 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
  el("calibracao_abrir").addEventListener("click", () => el("calibracao_arquivo").click());
  el("calibracao_arquivo").addEventListener("change", async () => {
    const entrada = el<HTMLInputElement>("calibracao_arquivo"), arquivo = entrada.files?.[0];
    entrada.value = ""; // para o mesmo arquivo poder ser aberto de novo
    if (!arquivo) return;
    const texto = await arquivo.text();
    if (!arquivo.name.toLowerCase().endsWith(".json")) return mostrar_busca(ler_csv(texto), arquivo.name);
    try {
      contexto.carregar(JSON.parse(texto), arquivo.name);
    } catch {
      contexto.avisar(`${arquivo.name} não é um JSON.`);
    }
  });

  /** A tabela das combinações do CSV da busca, da melhor para a pior; só as colunas que variam entre as linhas. */
  function mostrar_busca({ colunas, linhas }: ReturnType<typeof ler_csv>, nome: string): void {
    const { modelo } = contexto.atual();
    if (!colunas.includes("erro_total")) return contexto.avisar(`${nome} não é um CSV da busca: não tem a coluna erro_total.`);
    const parametros = colunas.filter((c) => modelo.parametros[c]?.tipo === "numero");
    const variam = parametros.filter((c) => new Set(linhas.map((l) => l[c])).size > 1), fixos = parametros.filter((c) => !variam.includes(c));
    const erros = colunas.filter((c) => c.startsWith("erro:"));
    const ordem = [...linhas].sort((a, b) => Number(a.erro_total) - Number(b.erro_total)).slice(0, LINHAS_DA_BUSCA);
    el("calibracao_estado").textContent = `${linhas.length} combinações em ${nome}` + (ordem.length < linhas.length ? `, as ${ordem.length} melhores abaixo` : "")
      + (fixos.length ? `. Iguais em todas: ${fixos.map((c) => `${c} = ${linhas[0][c]}`).join(", ")}` : "") + ".";
    const celulas = (l: Linha) => [numero4.format(Number(l.erro_total)), l.fase, ...variam.map((c) => l[c])].map((v) => `<td>${v}</td>`).join("");
    tabela_da_busca.innerHTML = `<caption>Clique numa linha para pôr os parâmetros dela nos controles. Aponte para o erro total para ver o erro de cada curva.</caption>`
      + `<thead><tr>${["erro total", "fase", ...variam.map((c) => modelo.parametros[c].rotulo)].map((c) => `<th>${c}</th>`).join("")}</tr></thead>`
      + `<tbody>${ordem.map((l, k) => `<tr data-linha="${k}" tabindex="0" title="${erros.map((c) => `${c.slice(5)}: ${escrito(Number(l[c]))}`).join("\n")}">${celulas(l)}</tr>`).join("")}</tbody>`;
    const escolher = (tr: HTMLTableRowElement) => {
      for (const outra of tabela_da_busca.querySelectorAll("tr[aria-selected]")) outra.removeAttribute("aria-selected");
      tr.setAttribute("aria-selected", "true");
      const k = Number(tr.dataset.linha), l = ordem[k];
      contexto.carregar({ valores: Object.fromEntries(parametros.map((c) => [c, l[c]])), erro_total: l.erro_total }, `${nome}, linha ${k + 1}`);
    };
    for (const tr of tabela_da_busca.querySelectorAll<HTMLTableRowElement>("tbody tr")) {
      tr.addEventListener("click", () => escolher(tr));
      tr.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); escolher(tr); } });
    }
  }

  return {
    ao_trocar_modelo() {
      const { modelo } = contexto.atual(), fixos = new Set((modelo.paineis ?? []).flatMap((p) => Object.keys(p.fixa)));
      conjunto = varredura = null;
      for (const id of ["conjunto_graficos", "varredura_graficos", "conjunto_tabela", "calibracao_tabela"]) el(id).replaceChildren();
      el("conjunto_estado").textContent = el("calibracao_estado").textContent = "";
      el<HTMLButtonElement>("conjunto_exportar").disabled = el<HTMLButtonElement>("varredura_exportar").disabled = true;
      const passos = el<HTMLInputElement>("conjunto_passos");
      passos.value = String(modelo.passos ?? 200);
      passos.max = String(modelo.passos ?? 100000);
      passos.disabled = modelo.passos !== undefined; // um modelo com fim roda sempre até o fim
      lista.innerHTML = Object.entries(modelo.parametros).filter(([nome, p]) => p.tipo === "numero" && !fixos.has(nome))
        .map(([nome, p]) => `<option value="${nome}">${p.grupo ? `${p.grupo}: ` : ""}${p.rotulo}</option>`).join("");
      ajustar_faixa_do_parametro();
    },
    ao_mudar_valores() {
      mostrar_conjunto(true);
    },
    definir_tema(escuro) {
      graficos.definir_tema(escuro);
      mostrar_varredura();
    },
    ao_mudar_escala_do_artigo() {
      graficos.atualizar();
      mostrar_varredura();
    },
  };
}
