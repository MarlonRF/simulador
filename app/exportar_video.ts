/**
 * Grava a rodada em MP4, quadro a quadro: a simulação é refeita do passo 0 numa fonte própria e
 * cada quadro do vídeo é desenhado e codificado no seu tempo exato. O resultado não depende da
 * velocidade da máquina, ao contrário de uma gravação da tela.
 */
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo } from "mediabunny";
import type { Valores } from "../nucleo/contrato.ts";
import type { Descricao, PedidoDeQuadro, Quadro } from "../nucleo/protocolo.ts";
import type { Fonte } from "./fonte.ts";
import { Vista } from "./vista.ts";

const LARGURA = 1920, ALTURA = 1080, QUADROS_POR_SEGUNDO = 30;
const SEGUNDOS_NO_FIM = 1; // o último quadro fica parado, para o vídeo não acabar de repente

export interface Gravacao {
  /** Uma fonte só para o vídeo, do mesmo tipo da que alimenta a tela; é fechada no fim. */
  fonte: Fonte;
  id_modelo: string;
  modelo: Descricao;
  valores: Valores;
  semente: number;
  /** Quantos passos da rodada entram no vídeo. */
  passos: number;
  passos_por_segundo: number;
  escuro: boolean;
  /** Chamada a cada quadro gravado, com a parte já feita (0 a 1). */
  progresso(feito: number): void;
}

/**
 * Devolve o vídeo da rodada, em 1920 × 1080 a 30 quadros por segundo, com o relógio no canto.
 * Lança um erro se o navegador não codificar H.264 (precisa de WebCodecs: Chrome, Edge ou
 * versões recentes de Firefox e Safari).
 */
export async function gravar_mp4(g: Gravacao): Promise<Blob> {
  const pedir = (pedido: PedidoDeQuadro) => new Promise<Quadro>((resolver, rejeitar) => {
    g.fonte.ao_receber = resolver;
    g.fonte.ao_falhar = (mensagem) => rejeitar(new Error(mensagem));
    g.fonte.pedir(pedido);
  });
  let vista: Vista | null = null;
  try {
    if (!(await canEncodeVideo("avc", { width: LARGURA, height: ALTURA }))) {
      throw new Error("Este navegador não grava MP4. Use uma versão recente do Chrome ou do Edge.");
    }
    vista = await Vista.criar({ largura: LARGURA, altura: ALTURA });
    vista.definir_tema(g.escuro, true);
    vista.preparar((g.modelo.paineis ?? [{ nome: "" }]).map((p) => p.nome));
    const saida = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const fonte = new CanvasSource(vista.app.canvas, { codec: "avc", bitrate: QUALITY_HIGH });
    saida.addVideoTrack(fonte, { frameRate: QUADROS_POR_SEGUNDO });
    await saida.start();

    let anterior = await pedir({ tipo: "reiniciar", geracao: 0, modelo: g.id_modelo, valores: g.valores, semente: g.semente });
    let atual = anterior;
    const em_movimento = Math.round((g.passos / g.passos_por_segundo) * QUADROS_POR_SEGUNDO);
    const total = em_movimento + SEGUNDOS_NO_FIM * QUADROS_POR_SEGUNDO;
    for (let k = 0; k <= total; k++) {
      const posicao = Math.min((k / QUADROS_POR_SEGUNDO) * g.passos_por_segundo, g.passos); // em passos, com fração
      const chegada = Math.max(1, Math.ceil(posicao)); // o passo para o qual a tela caminha
      while (atual.t < chegada) {
        anterior = atual;
        atual = await pedir({ tipo: "passo", geracao: 0 });
      }
      const fracao = posicao - (chegada - 1);
      vista.desenhar(anterior.paineis.map((p) => p.retrato), atual.paineis.map((p) => p.retrato), fracao, (fracao < 1 ? anterior : atual).rotulo);
      await fonte.add(k / QUADROS_POR_SEGUNDO, 1 / QUADROS_POR_SEGUNDO);
      g.progresso(k / total);
    }
    await saida.finalize();
    return new Blob([saida.target.buffer!], { type: "video/mp4" });
  } finally {
    g.fonte.fechar();
    vista?.destruir();
  }
}
