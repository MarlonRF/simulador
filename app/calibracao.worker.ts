/** Um operário da calibração: roda uma combinação de parâmetros nas sementes e devolve o erro contra o artigo. */
import { MODELOS } from "../modelos/indice.ts";
import { avaliar } from "../nucleo/calibracao.ts";
import type { Valores } from "../nucleo/contrato.ts";

export interface PedidoDeAvaliacao { indice: number; id_modelo: string; valores: Valores; sementes: number[] }

self.onmessage = ({ data: { indice, id_modelo, valores, sementes } }: MessageEvent<PedidoDeAvaliacao>) => {
  self.postMessage({ indice, ...avaliar(MODELOS[id_modelo], valores, sementes) });
};
