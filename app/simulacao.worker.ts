/**
 * O operário: roda os modelos em TypeScript fora da tela, para a animação não travar. Atende ao
 * protocolo (nucleo/protocolo.ts): lista os modelos e responde a cada pedido com um quadro.
 */
import { MODELOS } from "../modelos/indice.ts";
import { VERSAO, descrever } from "../nucleo/protocolo.ts";
import type { Lista, Pedido } from "../nucleo/protocolo.ts";
import { Rodada } from "../nucleo/rodada.ts";

let rodada: Rodada | null = null, geracao = -1;

self.onmessage = (evento: MessageEvent<Pedido>) => {
  const pedido = evento.data;
  if (pedido.tipo === "listar") {
    const modelos = Object.fromEntries(Object.entries(MODELOS).map(([id, modelo]) => [id, descrever(modelo)]));
    self.postMessage({ tipo: "modelos", versao: VERSAO, modelos } satisfies Lista);
    return;
  }
  if (pedido.tipo === "reiniciar") {
    geracao = pedido.geracao;
    rodada = new Rodada(MODELOS[pedido.modelo], pedido.valores, pedido.semente, geracao, pedido.sem_desenho);
  } else {
    if (!rodada || pedido.geracao !== geracao || rodada.terminou) return;
    rodada.passo();
  }
  // ponytail: o quadro é copiado inteiro a cada passo (posições, cores, ligações); se pesar com
  // centenas de milhares de agentes, transferir os vetores e mandar as ligações só quando mudarem
  self.postMessage(rodada.quadro());
};
