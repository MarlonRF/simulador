/**
 * O bando de Vicsek: cada agente anda com velocidade constante e, a cada passo, toma a direção
 * média dos vizinhos a até uma unidade de distância, com um erro sorteado. Com pouco ruído o
 * bando inteiro se alinha; com muito, cada um vai para um lado. O mundo emenda nas bordas.
 *
 * Mesmas regras de `vicsek` em curso_agentes_e_alertas/ferramentas/numeros_fichas.py. Aqui a busca
 * de vizinhos usa células (nucleo/espaco.ts), para aguentar dezenas de milhares de agentes.
 */
import type { Modelo, Retrato, Valores } from "../nucleo/contrato.ts";
import { Celulas } from "../nucleo/espaco.ts";
import type { Sorteio } from "../nucleo/sorteio.ts";

const RAIO = 1; // a distância até onde um agente enxerga; é a unidade de comprimento do modelo

/** Uma cor para cada direção, em roda: direções próximas têm cores próximas. */
const RODA = Uint32Array.from({ length: 256 }, (_, k) => {
  const canal = (n: number) => { // HSL com saturação 0,7 e luminosidade 0,45
    const j = (n + k / 256 * 12) % 12;
    return Math.round(255 * (0.45 - 0.315 * Math.max(-1, Math.min(j - 3, 9 - j, 1))));
  };
  return (canal(0) << 16) | (canal(8) << 8) | canal(4);
});
const cor_da_direcao = (angulo: number) => RODA[Math.floor((angulo / (2 * Math.PI) % 1 + 1) % 1 * 256) & 255];

export interface Bando {
  lado: number;
  x: Float32Array;
  y: Float32Array;
  /** A direção de cada agente, em radianos. */
  angulo: Float32Array;
  cosseno: Float32Array;
  seno: Float32Array;
  novo: Float32Array;
  cor: Uint32Array;
  celulas: Celulas;
  /** O tamanho da velocidade média: 1 é o bando todo alinhado, 0 é cada um para um lado. */
  ordem: number;
  tamanho: number;
}

function medir_ordem(bando: Bando): void {
  let sx = 0, sy = 0;
  const n = bando.angulo.length;
  for (let i = 0; i < n; i++) {
    bando.cosseno[i] = Math.cos(bando.angulo[i]);
    bando.seno[i] = Math.sin(bando.angulo[i]);
    sx += bando.cosseno[i];
    sy += bando.seno[i];
  }
  bando.ordem = Math.hypot(sx, sy) / n;
}

function criar(valores: Valores, sorteio: Sorteio): Bando {
  const n = valores.n as number, densidade = valores.densidade as number, lado = Math.sqrt(n / densidade);
  const bando: Bando = {
    lado, x: new Float32Array(n), y: new Float32Array(n), angulo: new Float32Array(n), cosseno: new Float32Array(n),
    seno: new Float32Array(n), novo: new Float32Array(n), cor: new Uint32Array(n), celulas: new Celulas(lado, RAIO, n),
    ordem: 0, tamanho: 0.8 / Math.sqrt(densidade), // a seta ocupa boa parte do espaço médio entre agentes
  };
  for (let i = 0; i < n; i++) bando.x[i] = sorteio.uniforme(0, lado);
  for (let i = 0; i < n; i++) bando.y[i] = sorteio.uniforme(0, lado);
  for (let i = 0; i < n; i++) bando.angulo[i] = sorteio.uniforme(-Math.PI, Math.PI);
  medir_ordem(bando);
  return bando;
}

/** Um passo: todos escolhem a direção olhando o passo anterior, e só então andam. */
function passo(bando: Bando, valores: Valores, sorteio: Sorteio): void {
  const { x, y, cosseno, seno, novo, celulas, lado } = bando, n = x.length;
  const ruido = valores.ruido as number, velocidade = valores.velocidade as number;
  celulas.montar(x, y);
  const perto = celulas.perto;
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0;
    for (let k = celulas.vizinhos(x, y, i) - 1; k >= 0; k--) {
      sx += cosseno[perto[k]];
      sy += seno[perto[k]];
    }
    novo[i] = Math.atan2(sy, sx) + sorteio.uniforme(-ruido / 2, ruido / 2);
  }
  bando.novo = bando.angulo;
  bando.angulo = novo;
  medir_ordem(bando);
  for (let i = 0; i < n; i++) {
    const nx = x[i] + velocidade * bando.cosseno[i], ny = y[i] + velocidade * bando.seno[i];
    x[i] = nx >= lado ? nx - lado : nx < 0 ? nx + lado : nx; // quem sai por um lado entra pelo outro
    y[i] = ny >= lado ? ny - lado : ny < 0 ? ny + lado : ny;
  }
}

function retrato(bando: Bando): Retrato {
  for (let i = 0; i < bando.cor.length; i++) bando.cor[i] = cor_da_direcao(bando.angulo[i]);
  return {
    mundo: [0, 0, bando.lado, bando.lado], bordas_emendadas: true, forma: "seta", tamanho: bando.tamanho,
    x: bando.x, y: bando.y, cor: bando.cor, angulo: bando.angulo,
    atributos: [{ nome: "direção (graus, 0 é para a direita)", valores: bando.angulo.map((a) => ((a * 180) / Math.PI % 360 + 360) % 360) }],
  };
}

export const bando: Modelo<Bando> = {
  nome: "O bando de Vicsek",
  parametros: {
    n: { tipo: "numero", rotulo: "agentes", min: 500, max: 50000, passo: 500, inicial: 3000, ajuda: "Quantos agentes há no mundo." },
    ruido: { tipo: "numero", rotulo: "ruído (radianos)", min: 0, max: 6.2, passo: 0.1, inicial: 1,
             ajuda: "O tamanho do erro que cada agente comete ao copiar a direção dos vizinhos. Com 0, todos se alinham; perto de 6,28 (uma volta inteira), cada um vai para um lado." },
    velocidade: { tipo: "numero", rotulo: "velocidade (unidades por passo)", min: 0.05, max: 1, passo: 0.05, inicial: 0.3,
                  ajuda: "Quanto cada agente anda por passo. A unidade é a distância até onde ele enxerga os vizinhos." },
    densidade: { tipo: "numero", rotulo: "densidade (agentes por unidade de área)", min: 0.5, max: 5, passo: 0.5, inicial: 2,
                 ajuda: "Quantos agentes cabem, em média, num quadrado de 1 por 1. O mundo cresce com o número de agentes para manter esta densidade." },
  },
  passos_por_segundo: 15,
  legenda: [
    { rotulo: "vai para a direita", cor: cor_da_direcao(0) },
    { rotulo: "para cima", cor: cor_da_direcao(Math.PI / 2) },
    { rotulo: "para a esquerda", cor: cor_da_direcao(Math.PI) },
    { rotulo: "para baixo", cor: cor_da_direcao(-Math.PI / 2) },
  ],
  criar,
  passo,
  retrato,
  graficos: [{ titulo: "Ordem do bando", tipo: "linhas", series: ["ordem (0 a 1)"], eixo: "ordem (0 a 1)",
               ajuda: "O tamanho da velocidade média de todos os agentes. Vale 1 quando o bando inteiro vai na mesma direção e fica perto de 0 quando cada um vai para um lado." }],
  series: (bando) => ({ "ordem (0 a 1)": bando.ordem }),
};
