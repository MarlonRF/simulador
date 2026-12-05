/**
 * A tela: monta os controles a partir da descrição do modelo, conduz o relógio da aba Simulação
 * (rodar, pausar, +1 passo, reiniciar) e liga a fonte de quadros à vista e aos gráficos. A aba
 * Conjunto fica em experimentos.ts; Calibração e Resultados, em calibracao.ts. Não conhece nenhum
 * modelo: tudo o que sabe deles chega pela fonte.
 */
import "uplot/dist/uPlot.min.css";
import "./estilo.css";
import { MARCAS, problema_do_valor, valores_iniciais } from "../nucleo/contrato.ts";
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao, Quadro } from "../nucleo/protocolo.ts";
import type { Tabela } from "../nucleo/tabela.ts";
import { anotar, nova_tabela } from "./conjunto.ts";
import { montar_calibracao } from "./calibracao.ts";
import { montar_controles, selo_de_ajuda } from "./controles.ts";
import { montar_experimentos } from "./experimentos.ts";
import { baixar, exportar_zip } from "./exportar.ts";
import { gravar_mp4 } from "./exportar_video.ts";
import { abrir_fonte } from "./fonte.ts";
import { Graficos, definir_escala_do_artigo } from "./graficos.ts";
import type { EscalaDoArtigo } from "../nucleo/referencia.ts";
import { Vista } from "./vista.ts";

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (cor: number) => `#${cor.toString(16).padStart(6, "0")}`;
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
const semente_da_tela = () => el<HTMLInputElement>("semente").valueAsNumber || 0;

// as explicações escritas em `title` no HTML viram o "?" dos parâmetros: o title só aparece para
// quem para o mouse em cima e espera, e quase ninguém sabe que ele está lá
for (const alvo of document.querySelectorAll<HTMLElement>("[title]")) {
  alvo.after(selo_de_ajuda(alvo.title));
  alvo.removeAttribute("title");
}

function avisar(mensagem: string): void {
  el("aviso").textContent = mensagem;
  el("aviso").hidden = false;
}

const fonte = abrir_fonte();
el("motor").textContent = fonte.origem && `motor: ${fonte.origem}`;
fonte.ao_falhar = avisar;
const MODELOS: Record<string, Descricao> = await fonte.listar().catch((erro) => {
  avisar(`${erro instanceof Error ? erro.message : erro}. Confira se a ponte está rodando, ou abra a página sem "?motor=".`);
  throw erro;
});
const vista = await Vista.criar(el("vista"));
const graficos = new Graficos(el("graficos"));

let id_modelo = Object.keys(MODELOS)[0];
let modelo = MODELOS[id_modelo];
let valores: Valores = valores_iniciais(modelo);
let geracao = 0; // identifica a rodada; os quadros de rodadas antigas são descartados
let anterior: Quadro | null = null, atual: Quadro | null = null;
let proximo: Quadro | null = null; // o passo seguinte, já calculado, à espera da vez
let fracao = 1; // quanto do caminho entre `anterior` e `atual` já foi desenhado
let rodando = false, aguardando = false;
let tabela: Tabela = nova_tabela(modelo); // as séries da rodada em curso, para os gráficos e a exportação

// as abas Conjunto, Calibração e Resultados: todas ouvem as mesmas mudanças da tela
const contexto = {
  atual: () => ({ id_modelo, modelo, valores }),
  escuro: () => el<HTMLInputElement>("tema").checked,
  avisar,
  carregar: carregar_parametros,
};
const experimentos = [montar_experimentos(contexto), montar_calibracao(contexto)];

function pedir_passo(): void {
  if (!aguardando && !proximo && atual && !atual.fim) {
    aguardando = true;
    fonte.pedir({ tipo: "passo", geracao });
  }
}

function reiniciar(): void {
  geracao++;
  anterior = atual = proximo = null;
  fracao = 1;
  aguardando = true;
  fonte.pedir({ tipo: "reiniciar", geracao, modelo: id_modelo, valores, semente: semente_da_tela() });
}

function definir_rodando(valor: boolean): void {
  rodando = valor;
  el("rodar").textContent = rodando ? "Pausar" : "Rodar";
}

/** Passa a mostrar o quadro como o passo atual: relógio, monitores e gráficos. */
function registrar(quadro: Quadro): void {
  atual = quadro;
  anotar(tabela, 0, quadro);
  el("relogio").textContent = quadro.rotulo;
  const series = modelo.monitores ?? Object.keys(quadro.paineis[0].series);
  el("monitores").innerHTML =
    `<tr><th></th>${tabela.paineis.map((n) => `<th>${n}</th>`).join("")}</tr>` +
    series.map((s) => `<tr><td>${s}</td>${quadro.paineis.map((p) => `<td>${numero.format(p.series[s])}</td>`).join("")}</tr>`).join("");
  graficos.atualizar();
  mostrar_ficha();
}

// A ficha: ao apontar para um agente no mapa, um anel o destaca e uma caixinha mostra os dados dele
let apontado: { painel: number; indice: number } | null = null;

function mostrar_ficha(): void {
  const ficha = el("ficha"), retrato = apontado && atual?.paineis[apontado.painel]?.retrato;
  if (!apontado || !retrato || apontado.indice >= retrato.x.length) {
    ficha.hidden = true;
    return;
  }
  const i = apontado.indice, quem = [tabela.paineis[apontado.painel], `agente ${i}`].filter(Boolean).join(" · ");
  const linhas = (retrato.atributos ?? []).map((a) => `<tr><td>${a.nome}</td><td>${a.nomes ? a.nomes[a.valores[i]] ?? a.valores[i] : numero.format(a.valores[i])}</td></tr>`);
  ficha.innerHTML = `<strong>${quem}</strong>` + (linhas.length ? `<table>${linhas.join("")}</table>` : "<p>Com tantos agentes, a ficha de cada um não acompanha o desenho.</p>");
  ficha.hidden = false;
}

el("vista").addEventListener("pointermove", (evento) => {
  const caixa = el("vista").getBoundingClientRect(), x = evento.clientX - caixa.left, y = evento.clientY - caixa.top, ficha = el("ficha");
  apontado = vista.agente_em(x, y);
  vista.destacar(apontado);
  mostrar_ficha();
  // a ficha fica do lado do cursor em que há mais espaço, sem sair da vista
  const a_direita = x < caixa.width / 2;
  ficha.style.left = a_direita ? `${x + 18}px` : "";
  ficha.style.right = a_direita ? "" : `${caixa.width - x + 18}px`;
  ficha.style.top = `${Math.max(4, Math.min(y - 20, caixa.height - ficha.offsetHeight - 4))}px`;
});
el("vista").addEventListener("pointerleave", () => {
  apontado = null;
  vista.destacar(null);
  mostrar_ficha();
});

function avancar(): void {
  anterior = atual;
  registrar(proximo!);
  proximo = null;
  pedir_passo();
}

fonte.ao_receber = (quadro) => {
  if (quadro.geracao !== geracao) return;
  aguardando = false;
  if (atual) {
    proximo = quadro;
    return;
  }
  // o primeiro quadro de uma rodada: recomeça a tabela, a vista e os gráficos
  tabela = nova_tabela(modelo);
  tabela.sementes = [semente_da_tela()];
  for (const nome of Object.keys(quadro.paineis[0].series)) tabela.series[nome] = tabela.paineis.map(() => [[]]);
  vista.preparar(tabela.paineis);
  graficos.preparar(modelo, tabela, valores);
  anterior = quadro;
  registrar(quadro);
  pedir_passo();
};

// ponytail: no máximo um passo por quadro de tela (uns 60 por segundo); para rodar mais rápido
// que isso, pedir vários passos de uma vez à fonte
let instante = performance.now();
function quadro_de_tela(agora: number): void {
  const dt = Math.min(agora - instante, 100) / 1000; // uma aba em segundo plano não vira um salto
  instante = agora;
  requestAnimationFrame(quadro_de_tela);
  if (!atual || !anterior) return;
  if (rodando || fracao < 1) { // ao pausar, o passo em curso termina: a tela nunca para entre dois passos
    fracao += dt * el<HTMLInputElement>("velocidade").valueAsNumber;
    if (fracao >= 1) {
      if (rodando && proximo) {
        avancar();
        fracao = Math.min(fracao - 1, 1);
      } else {
        fracao = 1;
        if (atual.fim) definir_rodando(false);
      }
    }
  }
  vista.desenhar(anterior.paineis.map((p) => p.retrato), atual.paineis.map((p) => p.retrato), fracao);
}
requestAnimationFrame(quadro_de_tela);

function ao_mudar_valores(): void {
  for (const e of experimentos) e.ao_mudar_valores();
  reiniciar();
}

/**
 * Põe nos controles os valores de um parametros.json (o exportado daqui, o _melhor.json da busca ou
 * uma linha do CSV dela), volta à Simulação e reinicia. Se os dados dizem de que modelo são, troca
 * para ele. O que o modelo não reconhece é avisado. `origem` é o nome do arquivo, para o aviso.
 */
function carregar_parametros(dados: Record<string, unknown>, origem: string): void {
  if (typeof dados.modelo === "string" && dados.modelo !== id_modelo) {
    if (!MODELOS[dados.modelo]) return avisar(`${origem} é do modelo "${dados.modelo}", que esta página não tem.`);
    seletor.value = dados.modelo;
    escolher_modelo(dados.modelo);
  }
  const lidos = (dados.valores ?? dados) as Record<string, unknown>, ignorados: string[] = [];
  for (const [nome, v] of Object.entries(lidos)) {
    const p = modelo.parametros[nome];
    if (p && !problema_do_valor(p, v, modelo.passos)) valores[nome] = v as Valores[string];
    else ignorados.push(nome);
  }
  definir_rodando(false);
  montar_controles(el("parametros"), modelo, valores, ao_mudar_valores);
  ao_mudar_valores();
  el("aba_simulacao").click();
  const notas = [typeof dados.erro_total === "number" ? `erro total na busca: ${numero.format(dados.erro_total)}` : "", ignorados.length ? `ignorados: ${ignorados.join(", ")}` : ""].filter(Boolean);
  avisar(`Parâmetros carregados de ${origem}${notas.length ? `. ${notas.join("; ")}` : ""}.`);
}

function escolher_modelo(id: string): void {
  id_modelo = id;
  modelo = MODELOS[id];
  valores = valores_iniciais(modelo);
  el<HTMLInputElement>("velocidade").value = el("velocidade_valor").textContent = String(modelo.passos_por_segundo ?? 4);
  const passos_do_video = el<HTMLInputElement>("passos_do_video");
  passos_do_video.value = String(modelo.passos ?? 200);
  passos_do_video.max = String(modelo.passos ?? 100000);
  definir_rodando(false);
  montar_controles(el("parametros"), modelo, valores, ao_mudar_valores);
  el("legenda").innerHTML = (modelo.legenda ?? [])
    .map((item) => `<li><i style="--cor:${hex(item.cor)}${Math.round((item.alfa ?? 1) * 255).toString(16).padStart(2, "0")}">${MARCAS[item.marca ?? 0]}</i>${item.rotulo}</li>`).join("");
  for (const e of experimentos) e.ao_trocar_modelo();
  reiniciar();
}

/** O tema claro ou escuro, na página, na vista e nos gráficos; a escolha fica guardada no navegador. */
function definir_tema(escuro: boolean): void {
  document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
  el<HTMLInputElement>("tema").checked = escuro;
  vista.definir_tema(escuro);
  graficos.definir_tema(escuro);
  for (const e of experimentos) e.definir_tema(escuro);
  try { localStorage.setItem("tema", escuro ? "escuro" : "claro"); } catch { /* navegação privada: só não guarda */ }
}

async function gravar(): Promise<void> {
  const botao = el<HTMLButtonElement>("gravar"), campo = el<HTMLInputElement>("passos_do_video");
  const passos = Math.max(1, Math.min(campo.valueAsNumber || 1, Number(campo.max)));
  definir_rodando(false);
  botao.disabled = true;
  try {
    const video = await gravar_mp4({
      fonte: abrir_fonte(), id_modelo, modelo, valores: structuredClone(valores), semente: semente_da_tela(), passos,
      passos_por_segundo: el<HTMLInputElement>("velocidade").valueAsNumber,
      escuro: el<HTMLInputElement>("tema").checked,
      progresso: (feito) => { botao.textContent = `Gravando ${Math.round(feito * 100)}%`; },
    });
    baixar(video, `${id_modelo}_semente${semente_da_tela()}.mp4`);
  } catch (erro) {
    alert(`Não foi possível gravar o vídeo. ${erro instanceof Error ? erro.message : erro}`);
  } finally {
    botao.disabled = false;
    botao.textContent = "Gravar MP4";
  }
}

// As abas: mostra o painel da aba escolhida e esconde os outros
const abas = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
for (const aba of abas) {
  aba.addEventListener("click", () => {
    for (const outra of abas) {
      outra.setAttribute("aria-selected", String(outra === aba));
      el(outra.getAttribute("aria-controls")!).hidden = outra !== aba;
    }
    if (aba.id !== "aba_simulacao") definir_rodando(false); // a animação não corre escondida
  });
}

const seletor = el<HTMLSelectElement>("modelo");
seletor.innerHTML = Object.entries(MODELOS).map(([id, m]) => `<option value="${id}">${m.nome}</option>`).join("");
seletor.addEventListener("change", () => escolher_modelo(seletor.value));
el("rodar").addEventListener("click", () => {
  if (!rodando && atual?.fim && fracao >= 1) reiniciar(); // no fim da rodada, "Rodar" começa outra
  definir_rodando(!rodando);
});
el("um_passo").addEventListener("click", () => {
  definir_rodando(false);
  if (proximo) avancar();
  fracao = 1;
});
el("reiniciar").addEventListener("click", () => { definir_rodando(false); reiniciar(); });
el("semente").addEventListener("change", reiniciar);
el("velocidade").addEventListener("input", () => {
  el("velocidade_valor").textContent = el<HTMLInputElement>("velocidade").value;
});
el("gravar").addEventListener("click", gravar);
el("exportar_simulacao").addEventListener("click", async () => {
  const experimento = { motor: fonte.origem, id_modelo, modelo, valores: structuredClone(valores), passos: atual?.t ?? 0 };
  await exportar_zip(`rodada_${id_modelo}_semente${semente_da_tela()}.zip`, { experimento, tabela, faixa: "min_max", imagens: await graficos.imagens() });
});
el("tema").addEventListener("change", () => definir_tema(el<HTMLInputElement>("tema").checked));
el("artigo").addEventListener("change", () => {
  definir_escala_do_artigo(el<HTMLSelectElement>("artigo").value as EscalaDoArtigo);
  graficos.atualizar();
  for (const e of experimentos) e.ao_mudar_escala_do_artigo();
});

let tema_guardado: string | null = null;
try { tema_guardado = localStorage.getItem("tema"); } catch { /* sem acesso: começa no claro */ }
definir_tema(tema_guardado === "escuro");
escolher_modelo(id_modelo);
