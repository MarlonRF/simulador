/**
 * Os gráficos. Cada modelo declara os seus (linhas, camadas empilhadas, barras, efeito de um
 * painel sobre o outro); aqui eles são traçados a partir da tabela de resultados, que tanto pode
 * ter uma rodada crescendo passo a passo quanto um conjunto de sementes. Com mais de uma
 * semente, as linhas são médias e ganham uma faixa em volta.
 */
import uPlot from "uplot";
import type { Grafico, Referencia, Valores } from "../nucleo/contrato.ts";
import type { Descricao } from "../nucleo/protocolo.ts";
import { curva_de_referencia, fator_pre_choque, vale_no_painel } from "../nucleo/referencia.ts";
import type { EscalaDoArtigo } from "../nucleo/referencia.ts";
import { efeito, passos_da_tabela, resumir, resumo_no_tempo } from "../nucleo/tabela.ts";
import type { Faixa, Resumo, Tabela } from "../nucleo/tabela.ts";
import { selo_de_ajuda } from "./controles.ts";

// Como as curvas do artigo aparecem, em todas as abas. A tela muda pelo seletor do cabeçalho.
let escala_do_artigo: EscalaDoArtigo = "pre_choque";
export const definir_escala_do_artigo = (escala: EscalaDoArtigo) => { escala_do_artigo = escala; };

/** A curva de uma referência sobre `x`, na escala escolhida; `vespera` é a simulação no passo da véspera, para o ajuste das em dólares. */
function referencia_tracada(ref: Referencia, x: number[], media: number[], vespera: number, valores: Valores): { y: (number | null)[]; erro: number } {
  if (escala_do_artigo === "oculto") return { y: x.map(() => null), erro: NaN };
  const fator = ref.dolares && escala_do_artigo === "pre_choque" ? fator_pre_choque(ref, vespera) : 1;
  return curva_de_referencia(ref, x, media, fator, valores);
}

const ALTURA = 230;
// Painéis lado a lado diferem pelo tom e pelo traço: o primeiro cinza tracejado, o último na cor
// do texto e contínuo. Séries diferentes num mesmo gráfico diferem pela cor.
const TEMAS = {
  claro: { tinta: "#1A1A1A", eixo: "#4D4D4D", grade: "#EDEDED", papel: "#FFFFFF", primeiro: "#7A7A7A",
           series: ["#1F6FB2", "#B23A48", "#14966A", "#A87900", "#7B3FBF", "#4D4D4D"] },
  escuro: { tinta: "#F2F2F2", eixo: "#BDBDBD", grade: "#2A3550", papel: "#101B33", primeiro: "#9A9A9A",
            series: ["#6FB1EA", "#E58A95", "#5CC9A1", "#D9B24A", "#B48AE8", "#BDBDBD"] },
};
type Tema = typeof TEMAS.claro;

/**
 * Uma linha de um gráfico: como se chama na legenda e como é traçada. Pontilhada é a curva de fora
 * (o artigo), com um ponto em cada leitura. Solta é só pontos, sem linha (as combinações da
 * calibração); esparsa liga os pontos por cima dos vazios, marcando cada um (o contorno delas).
 */
export interface Tracado { rotulo: string; cor: string; tracejada?: boolean; pontilhada?: boolean; solta?: boolean; esparsa?: boolean }
/** Os valores de uma linha: a média e a faixa em volta dela. */
export interface Curva { media: number[]; baixo: number[]; alto: number[] }

/** Um gráfico na página: o título, a legenda e um ou mais quadros (um por painel, nas camadas). */
export interface Peca {
  titulo: string;
  figura: HTMLElement;
  legenda: Tracado[];
  /** O nome em cima de cada quadro, quando há mais de um. */
  subtitulos: string[];
  quadros: uPlot[];
  desenhar(tabela: Tabela, faixa: Faixa): void;
}

const hex = (cor: number) => `#${cor.toString(16).padStart(6, "0")}`;
const numero = (v: number) => (Number.isFinite(v) ? v : null) as number; // o uPlot pula os nulos
const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const escrito = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? formato.format(v) : "—");

/** O que a caixinha do cursor mostra: o ponto do eixo horizontal e o valor de cada linha nele. */
interface Dica { titulo: string; linhas: { cor: string; rotulo: string; valor: string }[] }

/** Liga a um quadro a caixinha que acompanha o cursor. `dica` recebe a posição do ponto mais próximo nos dados. */
function com_dica(dica: (indice: number) => Dica | null): uPlot.Hooks.Arrays {
  let caixa: HTMLElement | null = null;
  return { setCursor: [(u) => {
    if (!caixa) {
      caixa = u.over.appendChild(document.createElement("div"));
      caixa.className = "dica";
    }
    const i = u.cursor.idx, esquerda = u.cursor.left ?? -1, conteudo = i == null || esquerda < 0 ? null : dica(i);
    caixa.hidden = !conteudo;
    if (!conteudo) return;
    caixa.innerHTML = `<strong>${conteudo.titulo}</strong>` + conteudo.linhas.map((l) => `<span><i style="background:${l.cor}"></i>${l.rotulo}<b>${l.valor}</b></span>`).join("");
    // a caixinha fica do lado do cursor em que há mais espaço
    const a_direita = esquerda < u.over.clientWidth / 2;
    caixa.style.left = a_direita ? `${esquerda + 14}px` : "";
    caixa.style.right = a_direita ? "" : `${u.over.clientWidth - esquerda + 14}px`;
    caixa.style.top = `${Math.max(0, Math.min(u.cursor.top ?? 0, u.over.clientHeight - caixa.offsetHeight))}px`;
  }] };
}

const curva_de = (resumos: Resumo[]): Curva => ({ media: resumos.map((r) => r.media), baixo: resumos.map((r) => r.baixo), alto: resumos.map((r) => r.alto) });

/** A caixa de um gráfico na página. Com `subtitulos`, há um quadro para cada um, lado a lado, e a caixa é larga. */
function nova_figura(el: HTMLElement, titulo: string, legenda: Tracado[], subtitulos: string[] = [""], ajuda?: string): { figura: HTMLElement; areas: HTMLElement[]; erro: HTMLElement } {
  const figura = document.createElement("figure");
  figura.className = subtitulos.length > 1 ? "grafico largo" : "grafico";
  const cabecalho = figura.appendChild(document.createElement("figcaption"));
  cabecalho.textContent = titulo;
  if (ajuda) cabecalho.append(selo_de_ajuda(ajuda));
  const erro = cabecalho.appendChild(document.createElement("small")); // o erro médio em relação ao artigo, quando há curva dele
  erro.className = "erro";
  const linha = figura.appendChild(document.createElement("div"));
  linha.className = "quadros";
  const areas = subtitulos.map((subtitulo) => {
    const coluna = linha.appendChild(document.createElement("div"));
    if (subtitulo) coluna.appendChild(document.createElement("p")).textContent = subtitulo;
    return coluna.appendChild(document.createElement("div"));
  });
  const lista = figura.appendChild(document.createElement("ul"));
  lista.className = "legenda-do-grafico";
  for (const t of legenda) {
    const item = lista.appendChild(document.createElement("li")), amostra = item.appendChild(document.createElement("i"));
    amostra.style.borderTop = `3px ${t.pontilhada || t.solta ? "dotted" : t.tracejada ? "dashed" : "solid"} ${t.cor}`;
    item.append(t.rotulo);
  }
  el.append(figura);
  return { figura, areas, erro };
}

interface Eixos {
  eixo_y: string;
  eixo_x?: string;
  /** O texto de cada marca do eixo horizontal. */
  rotulo_x?: (v: number) => string;
  faixa_x?: [number, number];
  /** A escala vertical fixa; sem ela, a que cabe os dados. */
  faixa_y?: [number, number];
  /** De quantos em quantos valores o eixo horizontal ganha uma marca. */
  marca_x?: number;
}

function eixos(tema: Tema, e: Eixos): uPlot.Axis[] {
  const comum = { stroke: tema.eixo, grid: { stroke: tema.grade, width: 1 }, ticks: { stroke: tema.grade, width: 1 } };
  const m = e.marca_x;
  return [
    { ...comum, ...(e.eixo_x ? { label: e.eixo_x } : {}), ...(e.rotulo_x ? { values: (_u, marcas) => marcas.map(e.rotulo_x!) } : {}),
      ...(m ? { incrs: [m, 2 * m, 3 * m, 6 * m, 12 * m, 24 * m] } : {}) },
    { ...comum, label: e.eixo_y, size: 56 },
  ];
}

const base = (area: HTMLElement) => ({ width: area.clientWidth || 400, height: ALTURA, legend: { show: false }, cursor: { drag: { x: false, y: false } } });

/** Um quadro de linhas, cada uma com a sua faixa. Devolve o quadro e a função que põe os dados. */
function quadro_de_linhas(area: HTMLElement, tema: Tema, tracados: Tracado[], e: Eixos & { pontos?: boolean }): { quadro: uPlot; por: (x: number[], curvas: Curva[]) => void } {
  const invisivel = { stroke: "transparent", width: 0, points: { show: false } };
  let agora: { x: number[]; curvas: Curva[] } = { x: [], curvas: [] }; // o que está traçado, para a caixinha do cursor
  const quadro = new uPlot({
    ...base(area),
    hooks: com_dica((i) => ({
      titulo: e.eixo_x ? `${e.eixo_x}: ${escrito(agora.x[i])}` : e.rotulo_x?.(agora.x[i]) || escrito(agora.x[i]),
      linhas: tracados.flatMap((t, k) => {
        const c = agora.curvas[k];
        if (!c || !Number.isFinite(c.media[i])) return [];
        const faixa = c.alto[i] - c.baixo[i] > 1e-9 ? ` (de ${escrito(c.baixo[i])} a ${escrito(c.alto[i])})` : "";
        return [{ cor: t.cor, rotulo: t.rotulo, valor: escrito(c.media[i]) + faixa }];
      }),
    })),
    scales: { x: { time: false, ...(e.faixa_x ? { range: e.faixa_x } : {}) }, ...(e.faixa_y ? { y: { range: e.faixa_y } } : {}) },
    axes: eixos(tema, e),
    series: [{}, ...tracados.flatMap((t) => [
      t.solta ? { stroke: `${t.cor}99`, paths: () => null, points: { show: true, size: 5, fill: `${t.cor}66`, stroke: `${t.cor}99`, width: 1 } }
        : { stroke: t.cor, width: t.pontilhada ? 1.5 : 2.5, points: { show: !!e.pontos || !!t.pontilhada || !!t.esparsa, size: 6, fill: t.cor },
          ...(t.pontilhada ? { dash: [2, 4], spanGaps: true } : t.tracejada ? { dash: [8, 6] } : {}), ...(t.esparsa ? { spanGaps: true } : {}) }, invisivel, invisivel,
    ])],
    bands: tracados.map((t, k) => ({ series: [3 * k + 2, 3 * k + 3] as [number, number], fill: `${t.cor}26` })),
  }, [[], ...tracados.flatMap(() => [[], [], []])], area);
  return { quadro, por: (x, curvas) => {
    agora = { x, curvas };
    quadro.setData([x, ...curvas.flatMap((c) => [c.media.map(numero), c.alto.map(numero), c.baixo.map(numero)])]);
  } };
}

/** Um gráfico de linhas avulso, com os dados postos por quem chama (o erro conforme cada parâmetro, em Resultados). */
export function peca_de_linhas(el: HTMLElement, escuro: boolean, titulo: string, tracados: Tracado[], e: Eixos & { pontos?: boolean }): Peca & { por: (x: number[], curvas: Curva[]) => void; erro: HTMLElement } {
  const { figura, areas, erro } = nova_figura(el, titulo, tracados);
  const { quadro, por } = quadro_de_linhas(areas[0], escuro ? TEMAS.escuro : TEMAS.claro, tracados, e);
  return { titulo, figura, legenda: tracados, subtitulos: [], quadros: [quadro], desenhar: () => {}, por, erro };
}

function montar(el: HTMLElement, g: Grafico, modelo: Descricao, tabela: Tabela, tema: Tema, valores: Valores): Peca | null {
  const P = tabela.paineis.length, ultimo = P - 1;
  const rotulo_x = (t: number) => (Number.isInteger(t) ? tabela.rotulos[t] ?? modelo.rotulos?.[t] ?? String(t) : "");
  const no_tempo: Eixos = { eixo_y: g.eixo, rotulo_x, marca_x: modelo.passos_por_marca, ...(modelo.passos ? { faixa_x: [0, modelo.passos] as [number, number] } : {}) };
  const cor_da_serie = (a: number) => (g.cores?.[a] !== undefined ? hex(g.cores[a]) : tema.series[a % tema.series.length]);
  const nome_da_serie = (a: number) => g.rotulos?.[a] ?? g.series[a];
  const cor_do_painel = (k: number) => (P > 1 && k === 0 ? tema.primeiro : tema.tinta);
  const tempos = (n: number) => Array.from({ length: n }, (_, t) => t);

  if (g.tipo === "linhas") {
    const paineis = g.so_no_ultimo_painel ? [ultimo] : tempos(P), varias = g.series.length > 1;
    const linhas = g.series.flatMap((serie, a) => paineis.map((k) => ({ serie, k, tracado: {
      rotulo: [varias ? nome_da_serie(a) : "", paineis.length > 1 ? tabela.paineis[k] : ""].filter(Boolean).join(" · ") || nome_da_serie(a),
      cor: varias ? cor_da_serie(a) : cor_do_painel(k), tracejada: paineis.length > 1 && k === 0,
    } })));
    // as curvas do artigo: cada uma acompanha uma linha, no painel em que a sua condição vale
    const referencias = linhas.flatMap((l) => (g.referencias ?? []).filter((ref) => ref.serie === l.serie && vale_no_painel(ref, valores, modelo.paineis?.[l.k]))
      .map((ref) => ({ ref, linha: l, tracado: { rotulo: [ref.rotulo, l.tracado.rotulo].join(" · "), cor: l.tracado.cor, pontilhada: true } })));
    const legenda = [...linhas.map((l) => l.tracado), ...referencias.map((r) => r.tracado)], { figura, areas, erro } = nova_figura(el, g.titulo, legenda, undefined, g.ajuda);
    const { quadro, por } = quadro_de_linhas(areas[0], tema, legenda, no_tempo);
    return { titulo: g.titulo, figura, legenda, subtitulos: [], quadros: [quadro], desenhar: (tab, faixa) => {
      const x = tempos(passos_da_tabela(tab)), curvas = linhas.map((l) => curva_de(resumo_no_tempo(tab, l.serie, l.k, faixa)));
      const erros: string[] = [];
      const do_artigo = referencias.map(({ ref, linha }) => {
        const media = curvas[linhas.indexOf(linha)].media, vespera = media[ref.pontos[0][0] - 1];
        const { y, erro } = referencia_tracada(ref, x, media, vespera, valores);
        if (Number.isFinite(erro)) erros.push(escrito(erro) + (referencias.length > 1 ? ` (${linha.tracado.rotulo})` : ""));
        return { media: y as number[], baixo: y as number[], alto: y as number[] };
      });
      erro.textContent = erros.length ? `erro médio vs. artigo: ${erros.join(", ")}` : "";
      por(x, [...curvas, ...do_artigo]);
    } };
  }

  if (g.tipo === "efeito") {
    if (P < 2) return null;
    const legenda = [{ rotulo: `${tabela.paineis[0]} menos ${tabela.paineis[ultimo]}${g.em_porcento ? ", em % do primeiro" : ""}`, cor: tema.tinta }];
    const { figura, areas } = nova_figura(el, g.titulo, legenda, undefined, g.ajuda);
    const { quadro, por } = quadro_de_linhas(areas[0], tema, legenda, g.contra ? { eixo_y: g.eixo, eixo_x: g.contra, pontos: true } : no_tempo);
    return { titulo: g.titulo, figura, legenda, subtitulos: [], quadros: [quadro], desenhar: (tab, faixa) => {
      const por_semente = efeito(tab, g.series[0], g.em_porcento), n = passos_da_tabela(tab);
      const resumos = tempos(n).map((t) => resumir(por_semente.map((rodada) => rodada[t]), faixa));
      if (!g.contra) return por(tempos(n), [curva_de(resumos)]);
      // contra outra série: os passos com o mesmo valor dela viram um ponto só, e os pontos vão em ordem crescente
      const grupos = new Map<number, Resumo[]>();
      resumo_no_tempo(tab, g.contra, ultimo).forEach((r, t) => {
        if (Number.isFinite(r.media) && Number.isFinite(resumos[t].media)) grupos.set(r.media, [...(grupos.get(r.media) ?? []), resumos[t]]);
      });
      const x = [...grupos.keys()].sort((a, b) => a - b), meio = (campo: "media" | "baixo" | "alto") => x.map((v) => resumir(grupos.get(v)!.map((r) => r[campo])).media);
      por(x, [{ media: meio("media"), baixo: meio("baixo"), alto: meio("alto") }]);
    } };
  }

  if (g.tipo === "empilhado") {
    const legenda = g.series.map((_, a) => ({ rotulo: nome_da_serie(a), cor: cor_da_serie(a) })).reverse(); // a de cima primeiro
    const { figura, areas } = nova_figura(el, g.titulo, legenda, P > 1 ? tabela.paineis : undefined, g.ajuda);
    const camadas: number[][][] = areas.map(() => []); // por painel, a média de cada série a cada passo (sem somar)
    const quadros = areas.map((area, k) => new uPlot({
      ...base(area),
      hooks: com_dica((i) => ({
        titulo: rotulo_x(i),
        linhas: legenda.map((t, j) => ({ cor: t.cor, rotulo: t.rotulo, valor: escrito(camadas[k][legenda.length - 1 - j]?.[i]) })),
      })),
      scales: { x: { time: false, ...(no_tempo.faixa_x ? { range: no_tempo.faixa_x } : {}) } },
      axes: eixos(tema, no_tempo),
      // a camada de cima é traçada primeiro, cheia até o chão; as de baixo vão por cima dela
      series: [{}, ...legenda.map((t) => ({ stroke: tema.papel, width: 1, fill: t.cor, points: { show: false } }))],
    }, [[], ...legenda.map(() => [])], area));
    return { titulo: g.titulo, figura, legenda, subtitulos: P > 1 ? tabela.paineis : [], quadros, desenhar: (tab) => {
      const n = passos_da_tabela(tab);
      quadros.forEach((quadro, k) => {
        const soma = new Array<number>(n).fill(0);
        camadas[k] = g.series.map((serie) => resumo_no_tempo(tab, serie, k).map((r) => r.media));
        const acumuladas = camadas[k].map((medias) => medias.map((v, t) => (soma[t] += v)));
        quadro.setData([tempos(n), ...acumuladas.reverse()]);
      });
    } };
  }

  // barras: o fim da rodada, uma barra por painel em cada categoria
  const legenda = tabela.paineis.map((nome, k) => ({ rotulo: nome || g.eixo, cor: cor_do_painel(k) }));
  const { figura, areas } = nova_figura(el, g.titulo, P > 1 ? legenda : [], undefined, g.ajuda);
  let nomes: string[] = [], barras_de_agora: { nome: string; valores: number[] }[] = [];
  const quadro = new uPlot({
    ...base(areas[0]),
    hooks: com_dica((i) => {
      const barra = barras_de_agora[i];
      return barra ? {
        titulo: g.eixo_x ? `${g.eixo_x}: ${barra.nome}` : barra.nome,
        linhas: legenda.map((t, k) => ({ cor: t.cor, rotulo: t.rotulo, valor: escrito(barra.valores[k]) + (g.sobre && Number.isFinite(barra.valores[k]) ? " %" : "") })),
      } : null;
    }),
    scales: { x: { time: false, range: () => [0.5, nomes.length + 0.5] }, y: { range: (_u, _min, max) => [0, max > 0 ? max * 1.1 : 1] } },
    axes: [
      { stroke: tema.eixo, grid: { show: false }, ticks: { show: false }, splits: () => nomes.map((_, i) => i + 1), values: () => nomes,
        ...(g.eixo_x ? { label: g.eixo_x } : {}) },
      eixos(tema, { eixo_y: g.eixo })[1],
    ],
    series: [{}, ...legenda.map((t, k) => ({
      fill: t.cor, stroke: t.cor, width: 0, points: { show: false },
      paths: uPlot.paths.bars!({ size: [P > 1 ? 0.36 : 0.6, 60], align: P === 2 ? (k === 0 ? -1 : 1) : 0, gap: 2 }),
    }))],
  }, [[], ...legenda.map(() => [])], areas[0]);
  return { titulo: g.titulo, figura, legenda, subtitulos: [], quadros: [quadro], desenhar: (tab) => {
    const t = passos_da_tabela(tab) - 1, soma = (serie: string, k: number) => (tab.series[serie]?.[k] ?? []).reduce((s, rodada) => s + rodada[t], 0);
    const barras = g.series.map((serie, a) => ({ nome: nome_da_serie(a), valores: tab.paineis.map((_, k) => {
      if (!g.sobre) return soma(serie, k) / tab.sementes.length;
      const total = soma(g.sobre[a], k);
      return total > 0 ? (100 * soma(serie, k)) / total : NaN; // sem famílias na categoria, sem barra
    }) })).filter((b) => t >= 0 && b.valores.some(Number.isFinite));
    nomes = barras.map((b) => b.nome);
    barras_de_agora = barras;
    quadro.setData([barras.map((_, i) => i + 1), ...tab.paineis.map((_, k) => barras.map((b) => numero(b.valores[k])))]);
  } };
}

/**
 * A imagem de um gráfico: o título, os quadros e a legenda, no fundo do tema.
 * ponytail: a imagem sai no tamanho em que o gráfico está na tela; para uma imagem maior, basta
 * aumentar o zoom do navegador antes de exportar. Se isso incomodar, redesenhar em tamanho fixo.
 */
export async function imagem_da_peca(peca: Peca, escuro: boolean): Promise<Blob> {
  const tema = escuro ? TEMAS.escuro : TEMAS.claro, telas = peca.quadros.map((q) => q.ctx.canvas);
  const u = telas[0].width / peca.quadros[0].width, largura = telas.reduce((s, t) => s + t.width, 0); // u: pixels da imagem por pixel da tela
  const topo = (peca.subtitulos.length ? 62 : 40) * u, altura_da_linha = 24 * u;
  const tela = document.createElement("canvas"), c = tela.getContext("2d")!;
  c.font = `${14 * u}px system-ui, sans-serif`;
  // a legenda quebra de linha quando não cabe
  let x = 12 * u, linhas = peca.legenda.length ? 1 : 0;
  const lugares = peca.legenda.map((t) => {
    const tamanho = 34 * u + c.measureText(t.rotulo).width + 18 * u;
    if (x + tamanho > largura && x > 12 * u) { x = 12 * u; linhas++; }
    const lugar = { x, linha: linhas - 1 };
    x += tamanho;
    return lugar;
  });
  tela.width = largura;
  tela.height = topo + telas[0].height + linhas * altura_da_linha + 10 * u;
  c.fillStyle = tema.papel;
  c.fillRect(0, 0, tela.width, tela.height);
  c.fillStyle = tema.tinta;
  c.textBaseline = "middle";
  c.font = `600 ${16 * u}px system-ui, sans-serif`;
  c.fillText(peca.titulo, 12 * u, 20 * u);
  c.font = `${14 * u}px system-ui, sans-serif`;
  let esquerda = 0;
  telas.forEach((t, k) => {
    if (peca.subtitulos[k]) c.fillText(peca.subtitulos[k], esquerda + 12 * u, 48 * u);
    c.drawImage(t, esquerda, topo);
    esquerda += t.width;
  });
  peca.legenda.forEach((t, k) => {
    const y = topo + telas[0].height + (lugares[k].linha + 0.5) * altura_da_linha;
    c.strokeStyle = t.cor;
    c.lineWidth = 3 * u;
    c.setLineDash(t.pontilhada ? [2 * u, 4 * u] : t.tracejada ? [6 * u, 4 * u] : []);
    c.beginPath();
    c.moveTo(lugares[k].x, y);
    c.lineTo(lugares[k].x + 26 * u, y);
    c.stroke();
    c.fillText(t.rotulo, lugares[k].x + 34 * u, y, largura - lugares[k].x - 46 * u); // um rótulo comprido demais é espremido para caber
  });
  return new Promise((resolver, rejeitar) => tela.toBlob((png) => (png ? resolver(png) : rejeitar(new Error("não foi possível gerar a imagem"))), "image/png"));
}

/**
 * Põe cada quadro na largura da sua caixa. É preciso chamar depois de montar um grupo de
 * gráficos: cada um mede a caixa ao nascer, quando os vizinhos ainda não estão na página.
 */
export function ajustar_largura(pecas: Peca[]): void {
  for (const peca of pecas) for (const q of peca.quadros) q.setSize({ width: q.root.parentElement!.clientWidth, height: ALTURA });
}

/** Mantém os quadros na largura das suas caixas quando a página muda de tamanho. */
export function acompanhar_largura(el: HTMLElement, pecas: () => Peca[]): void {
  new ResizeObserver(() => ajustar_largura(pecas())).observe(el);
}

/** Um nome de arquivo a partir de um título: sem acentos, espaços nem sinais. */
export const nome_de_arquivo = (titulo: string) => titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

export class Graficos {
  private el: HTMLElement;
  private pecas: Peca[] = [];
  private modelo: Descricao | null = null;
  private tabela: Tabela | null = null;
  private valores: Valores = {};
  private faixa: Faixa = "min_max";
  private escuro = false;

  constructor(el: HTMLElement) {
    this.el = el;
    acompanhar_largura(el, () => this.pecas);
  }

  /** Troca as cores dos gráficos, mantendo o que já foi traçado. */
  definir_tema(escuro: boolean): void {
    this.escuro = escuro;
    if (this.modelo && this.tabela) {
      this.preparar(this.modelo, this.tabela, this.valores);
      this.atualizar();
    }
  }

  /** Monta os gráficos do modelo para uma tabela rodada com `valores`; sem gráficos declarados, um de linhas por série. */
  preparar(modelo: Descricao, tabela: Tabela, valores: Valores): void {
    this.modelo = modelo;
    this.tabela = tabela;
    this.valores = valores;
    for (const peca of this.pecas) for (const q of peca.quadros) q.destroy();
    this.el.replaceChildren();
    const tema = this.escuro ? TEMAS.escuro : TEMAS.claro;
    const graficos = modelo.graficos ?? Object.keys(tabela.series).map((serie): Grafico => ({ titulo: serie, tipo: "linhas", series: [serie], eixo: serie }));
    this.pecas = graficos.map((g) => montar(this.el, g, modelo, tabela, tema, valores)).filter((p) => p !== null);
    ajustar_largura(this.pecas);
  }

  /** Redesenha os gráficos com o que a tabela tem agora. */
  atualizar(faixa: Faixa = this.faixa): void {
    this.faixa = faixa;
    if (this.tabela) for (const peca of this.pecas) peca.desenhar(this.tabela, faixa);
  }

  /** Os gráficos como imagens, para exportar. */
  imagens(): Promise<{ nome: string; png: Blob }[]> {
    return Promise.all(this.pecas.map(async (peca) => ({ nome: `${nome_de_arquivo(peca.titulo)}.png`, png: await imagem_da_peca(peca, this.escuro) })));
  }
}
