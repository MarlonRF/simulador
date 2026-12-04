/**
 * A vista: desenha os painéis com PixiJS (WebGL) e interpola entre dois passos, para o movimento
 * e as mudanças de cor saírem contínuos. Não conhece nenhum modelo: só lê Retratos.
 */
import { Application, Container, Graphics, Particle, ParticleContainer, Rectangle, Text, Texture } from "pixi.js";
import type { Forma, Retrato } from "../nucleo/contrato.ts";

const CEL = 128; // o lado de cada desenho no atlas, em pixels
const FOLGA = 8; // a margem em volta de cada desenho
const FORMAS: Forma[] = ["casa", "circulo", "seta"];
const CASA = [[-1, -1], [1, -1], [1, 0.3], [0, 1], [-1, 0.3]];
const MARGEM = 16, ALTURA_TITULO = 30; // em pixels da tela; no vídeo são multiplicados pelo zoom

/** As cores do que não é agente: o fundo da tela, o papel do mundo, os textos, a borda e as ligações. */
interface Tema { fundo: number; papel: number; tinta: number; borda: number; elo: number }
const TEMAS: Record<string, Tema> = {
  claro: { fundo: 0xf6f5f1, papel: 0xffffff, tinta: 0x1a1a1a, borda: 0xdddcd6, elo: 0x4d4d4d },
  escuro: { fundo: 0x0b1426, papel: 0x101b33, tinta: 0xf2f2f2, borda: 0x2a3550, elo: 0xbdbdbd },
  // no vídeo o fundo é o do slide em que ele vai entrar: branco, ou o azul-noite dos slides escuros
  claro_video: { fundo: 0xffffff, papel: 0xffffff, tinta: 0x1a1a1a, borda: 0xdddcd6, elo: 0x4d4d4d },
  escuro_video: { fundo: 0x101b33, papel: 0x101b33, tinta: 0xf2f2f2, borda: 0x2a3550, elo: 0xbdbdbd },
};

/** Uma textura com as formas e as marcas lado a lado: brancas, para a cor entrar por multiplicação. */
function criar_atlas(): Texture[] {
  const tela = document.createElement("canvas");
  tela.width = CEL * 6;
  tela.height = CEL;
  const c = tela.getContext("2d")!, r = CEL / 2 - FOLGA;
  const centro = (k: number) => c.setTransform(1, 0, 0, 1, k * CEL + CEL / 2, CEL / 2);
  c.lineJoin = c.lineCap = "round";
  c.fillStyle = "#fff";
  c.strokeStyle = "#8a8a8a"; // o contorno sai num tom mais escuro da cor do agente
  c.lineWidth = 6;

  centro(0);
  c.beginPath();
  for (const [x, y] of CASA) c.lineTo(x * (r - 3), -y * (r - 3));
  c.closePath();
  c.fill();
  c.stroke();

  centro(1);
  c.beginPath();
  c.arc(0, 0, r - 3, 0, 2 * Math.PI);
  c.fill();
  c.stroke();

  centro(2); // aponta para a direita: o ângulo 0
  c.beginPath();
  for (const [x, y] of [[1, 0], [-1, 0.7], [-0.5, 0], [-1, -0.7]]) c.lineTo(x * r, y * r);
  c.closePath();
  c.fill();

  c.strokeStyle = "#fff";
  c.lineWidth = 18;
  centro(3);
  c.font = `bold ${CEL * 0.85}px system-ui, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("?", 0, CEL * 0.04);
  centro(4);
  c.beginPath();
  for (const [x, y] of [[-0.8, 0], [-0.28, 0.6], [0.8, -0.7]]) c.lineTo(x * r, y * r);
  c.stroke();
  centro(5);
  c.beginPath();
  c.moveTo(-0.65 * r, -0.65 * r);
  c.lineTo(0.65 * r, 0.65 * r);
  c.moveTo(0.65 * r, -0.65 * r);
  c.lineTo(-0.65 * r, 0.65 * r);
  c.stroke();

  const base = Texture.from(tela);
  return Array.from({ length: 6 }, (_, k) => new Texture({ source: base.source, frame: new Rectangle(k * CEL, 0, CEL, CEL) }));
}

function misturar(a: number, b: number, f: number): number {
  const canal = (desloca: number) => {
    const ca = (a >> desloca) & 255, cb = (b >> desloca) & 255;
    return Math.round(ca + (cb - ca) * f) << desloca;
  };
  return canal(16) | canal(8) | canal(0);
}

function iguais(a?: ArrayLike<number>, b?: ArrayLike<number>): boolean {
  if (a?.length !== b?.length) return false;
  for (let i = 0; i < (a?.length ?? 0); i++) if (a![i] !== b![i]) return false;
  return true;
}

const texto = (tamanho: number) => new Text({ text: "", style: { fontFamily: "system-ui, sans-serif", fontSize: tamanho, fontWeight: "600" } });

class PainelVista {
  raiz = new Container();
  fundo = new Graphics();
  elos = new Graphics();
  // Só posição, giro e cor mudam a cada quadro de tela; tamanho e textura mudam raramente e pedem update()
  agentes = new ParticleContainer<Particle>({ dynamicProperties: { position: true, rotation: true, color: true, vertex: false, uvs: false } });
  marcas = new ParticleContainer<Particle>({ dynamicProperties: { position: true, rotation: false, color: true, vertex: false, uvs: false } });
  realce = new Graphics(); // o anel em volta do agente apontado
  nomes = new Container(); // os nomes dos discos do fundo
  nomes_de = ""; // os nomes com que `nomes` foi montado
  titulo: Text;
  retrato: Retrato | null = null; // o que está desenhado e onde, para achar o agente sob o cursor
  geometria = { ox: 0, oy: 0, k: 1, x0: 0, y1: 0 };
  cores = new Uint32Array(0); // a última cor aplicada a cada agente, para só mexer no que mudou
  forma: Forma | null = null;
  escala = 0;
  passo = -1; // o passo com que as marcas foram montadas
  elos_de: Retrato | null = null; // o retrato e a posição na tela com que as ligações foram traçadas
  origem = "";

  constructor(nome: string, zoom: number) {
    this.titulo = texto(16 * zoom);
    this.titulo.text = nome;
    this.titulo.anchor.set(0.5, 0);
    this.raiz.addChild(this.fundo, this.nomes, this.elos, this.agentes, this.marcas, this.realce, this.titulo);
  }
}

export class Vista {
  private paineis: PainelVista[] = [];
  private atlas = criar_atlas();
  private passo = 0; // conta os retratos recebidos, para saber quando um passo novo chegou
  private ultimo: Retrato | null = null;
  private pronto = ""; // o que a tela mostra, para não redesenhar o que não mudou
  private tema = TEMAS.claro;
  private zoom: number; // multiplica margens, letras e traços: 1 na tela, mais no vídeo
  private relogio: Text;
  private apontado: { painel: number; indice: number } | null = null;
  readonly app: Application;

  private constructor(app: Application, zoom: number) {
    this.app = app;
    this.zoom = zoom;
    this.relogio = texto(22 * zoom);
    this.relogio.style.fill = this.tema.tinta;
    this.relogio.position.set(MARGEM * zoom, MARGEM * zoom * 0.5);
    app.stage.addChild(this.relogio);
  }

  /**
   * Cria a vista. Com um elemento da página, ocupa o tamanho dele e o acompanha. Com largura e
   * altura, desenha fora da página, num tamanho fixo: é a vista do vídeo. A tela só é
   * redesenhada em `desenhar`.
   */
  static async criar(alvo: HTMLElement | { largura: number; altura: number }): Promise<Vista> {
    const app = new Application(), comum = { antialias: true, autoStart: false, background: TEMAS.claro.fundo };
    if (alvo instanceof HTMLElement) {
      await app.init({ ...comum, resizeTo: alvo, resolution: window.devicePixelRatio, autoDensity: true });
      alvo.appendChild(app.canvas);
      return new Vista(app, 1);
    }
    await app.init({ ...comum, width: alvo.largura, height: alvo.altura, preserveDrawingBuffer: true });
    return new Vista(app, alvo.altura / 540);
  }

  /** Libera a vista (a do vídeo, quando a gravação termina). */
  destruir(): void {
    this.app.destroy(true, { children: true });
  }

  /** Troca as cores do que não é agente. `para_video` usa como fundo a cor do slide. */
  definir_tema(escuro: boolean, para_video = false): void {
    this.tema = TEMAS[(escuro ? "escuro" : "claro") + (para_video ? "_video" : "")];
    this.app.renderer.background.color = this.tema.fundo;
    this.relogio.style.fill = this.tema.tinta;
    for (const p of this.paineis) {
      p.titulo.style.fill = this.tema.tinta;
      p.elos_de = null;
      p.nomes_de = ""; // refeitos na cor nova
    }
    this.pronto = "";
  }

  /** Troca os painéis: um por nome. */
  preparar(nomes: string[]): void {
    for (const p of this.paineis) p.raiz.destroy({ children: true });
    this.paineis = nomes.map((nome) => new PainelVista(nome, this.zoom));
    for (const p of this.paineis) {
      p.titulo.style.fill = this.tema.tinta;
      this.app.stage.addChild(p.raiz);
    }
    this.pronto = "";
  }

  /**
   * O agente desenhado no ponto (x, y) da vista, em pixels a partir do canto de cima à esquerda.
   * Devolve o painel e o índice do agente, ou nada se não houver agente perto.
   */
  agente_em(x: number, y: number): { painel: number; indice: number } | null {
    for (const [painel, p] of this.paineis.entries()) {
      const r = p.retrato, g = p.geometria;
      if (!r) continue;
      const mx = g.x0 + (x - g.ox) / g.k, my = g.y1 - (y - g.oy) / g.k; // o ponto, em unidades do mundo
      const alcance = Math.max(r.tamanho * 0.6, 8 / g.k); // meio agente, ou 8 pixels quando eles são miúdos
      let indice = -1, menor = alcance * alcance;
      for (let i = 0; i < r.x.length; i++) {
        const d = (r.x[i] - mx) ** 2 + (r.y[i] - my) ** 2;
        if (d < menor) { menor = d; indice = i; }
      }
      if (indice >= 0) return { painel, indice };
    }
    return null;
  }

  /** Põe um anel em volta de um agente (o que o cursor aponta), ou tira o anel. */
  destacar(alvo: { painel: number; indice: number } | null): void {
    if (alvo?.painel === this.apontado?.painel && alvo?.indice === this.apontado?.indice) return;
    this.apontado = alvo;
    this.pronto = "";
  }

  /**
   * Desenha os painéis num ponto entre dois passos: `fracao` 0 é o retrato anterior e 1 é o
   * atual. Há um retrato por painel em cada lista. `relogio` é escrito no canto (no vídeo, que
   * não tem a página em volta). Sem mudança desde a última chamada, não faz nada.
   */
  desenhar(anteriores: Retrato[], atuais: Retrato[], fracao: number, relogio = ""): void {
    if (atuais[0] !== this.ultimo) { this.ultimo = atuais[0]; this.passo++; }
    const { width, height } = this.app.screen, np = this.paineis.length;
    const pronto = `${this.passo} ${fracao} ${width} ${height} ${relogio}`;
    if (pronto === this.pronto) return;
    this.pronto = pronto;
    this.relogio.text = relogio;
    const margem = MARGEM * this.zoom, titulo = ALTURA_TITULO * this.zoom;
    const w = (width - margem * (np + 1)) / np, h = height - titulo - 2 * margem;
    this.paineis.forEach((painel, k) => {
      this.desenhar_painel(painel, anteriores[k], atuais[k], fracao, margem + k * (w + margem), margem + titulo, w, h, this.apontado?.painel === k ? this.apontado.indice : -1);
    });
    this.app.render();
  }

  private desenhar_painel(p: PainelVista, ra: Retrato, rb: Retrato, f: number, ax: number, ay: number, w: number, h: number, apontado: number): void {
    const [x0, y0, x1, y1] = rb.mundo, largura = x1 - x0, altura = y1 - y0, tema = this.tema;
    const k = Math.min(w / largura, h / altura); // pixels por unidade do mundo
    const ox = ax + (w - largura * k) / 2, oy = ay + (h - altura * k) / 2;
    const X = (x: number) => ox + (x - x0) * k, Y = (y: number) => oy + (y1 - y) * k; // y do mundo cresce para cima
    const n = rb.x.length, entre = f < 1 && ra.x.length === n;
    p.retrato = rb;
    p.geometria = { ox, oy, k, x0, y1 };
    p.realce.clear();
    if (apontado >= 0 && apontado < n) p.realce.circle(X(rb.x[apontado]), Y(rb.y[apontado]), Math.max(rb.tamanho * k * 0.8, 7)).stroke({ width: 2.5 * this.zoom, color: tema.tinta });
    p.titulo.position.set(ox + (largura * k) / 2, ay - ALTURA_TITULO * this.zoom + 2);

    p.fundo.clear().rect(ox, oy, largura * k, altura * k).fill(tema.papel).stroke({ width: this.zoom, color: tema.borda });
    const faixas = rb.fundo ?? [], antes = ra.fundo?.length === faixas.length && f < 1 ? ra.fundo! : faixas;
    faixas.forEach((b, j) => {
      const a = antes[j], m = (va: number, vb: number) => va + (vb - va) * f;
      const fx0 = m(a.x0, b.x0), fy0 = m(a.y0, b.y0), fx1 = m(a.x1, b.x1), fy1 = m(a.y1, b.y1);
      if (fx1 > fx0 && fy1 > fy0) p.fundo.rect(X(fx0), Y(fy1), (fx1 - fx0) * k, (fy1 - fy0) * k).fill({ color: b.cor, alpha: b.alfa });
    });
    if (rb.tracos?.length) {
      for (const t of rb.tracos) p.fundo.moveTo(X(t.x0), Y(t.y0)).lineTo(X(t.x1), Y(t.y1));
      p.fundo.stroke({ width: 1.5 * this.zoom, color: tema.elo, alpha: 0.5 });
    }
    // os discos, interpolados entre dois passos como as faixas; o nome fica embaixo de cada um
    const discos = rb.discos ?? [], discos_antes = ra.discos?.length === discos.length && f < 1 ? ra.discos! : discos;
    const nomes = discos.map((d) => d.rotulo ?? "").join("\n");
    if (nomes !== p.nomes_de) {
      p.nomes_de = nomes;
      p.nomes.removeChildren().forEach((nome) => nome.destroy());
      for (const d of discos) {
        const nome = new Text({ text: d.rotulo ?? "", style: { fontFamily: "system-ui, sans-serif", fontSize: 11 * this.zoom, fill: tema.tinta } });
        nome.anchor.set(0.5, 0);
        p.nomes.addChild(nome);
      }
    }
    discos.forEach((b, j) => {
      const a = discos_antes[j], m = (va: number, vb: number) => va + (vb - va) * f;
      const cx = m(a.x, b.x), cy = m(a.y, b.y), raio = m(a.raio, b.raio);
      if (raio > 0) p.fundo.circle(X(cx), Y(cy), raio * k).fill({ color: b.cor, alpha: b.alfa });
      p.nomes.children[j].position.set(X(cx), Y(cy - raio) + 2 * this.zoom);
    });

    const agentes = p.agentes.particleChildren, marcas = p.marcas.particleChildren;
    const refeito = agentes.length !== n || p.forma !== rb.forma;
    if (refeito) {
      p.forma = rb.forma;
      p.cores = new Uint32Array(n).fill(0xffffff);
      const textura = this.atlas[FORMAS.indexOf(rb.forma)];
      p.agentes.removeParticles();
      p.marcas.removeParticles();
      for (let i = 0; i < n; i++) {
        p.agentes.addParticle(new Particle({ texture: textura, anchorX: 0.5, anchorY: 0.5 }));
        if (rb.marca) p.marcas.addParticle(new Particle({ texture: this.atlas[3], anchorX: 0.5, anchorY: 0.5, alpha: 0 }));
      }
    }
    const escala = (rb.tamanho * k) / (CEL - 2 * FOLGA);
    const novo_passo = refeito || p.passo !== this.passo, nova_escala = refeito || p.escala !== escala;
    p.passo = this.passo;
    p.escala = escala;

    // As ligações viram uma imagem pronta, refeita só quando mudam: milhares de linhas traçadas a
    // cada quadro de tela derrubam a animação numa placa de vídeo integrada.
    // ponytail: usam as posições do passo atual; com agentes ligados que se movem, traçar a cada quadro
    const elos = p.elos_de;
    if (nova_escala || p.origem !== `${ox} ${oy}` || !elos || !iguais(rb.ligacoes, elos.ligacoes) || !iguais(rb.x, elos.x) || !iguais(rb.y, elos.y)) {
      p.elos_de = rb;
      p.origem = `${ox} ${oy}`;
      p.elos.clear();
      const pares = rb.ligacoes;
      if (pares?.length) {
        for (let j = 0; j < pares.length; j += 2) {
          p.elos.moveTo(X(rb.x[pares[j]]), Y(rb.y[pares[j]])).lineTo(X(rb.x[pares[j + 1]]), Y(rb.y[pares[j + 1]]));
        }
        // quanto mais ligações, mais leve o traço, para não cobrir os agentes
        p.elos.stroke({ width: this.zoom, color: tema.elo, alpha: Math.max(0.03, Math.min(0.25, 4 / Math.sqrt(pares.length))) });
      }
      p.elos.cacheAsTexture({ antialias: true, resolution: this.app.renderer.resolution });
      p.elos.updateCacheTexture();
    }

    const emenda = entre && rb.bordas_emendadas;
    for (let i = 0; i < n; i++) {
      let xi = rb.x[i], yi = rb.y[i];
      if (entre) {
        let dx = xi - ra.x[i], dy = yi - ra.y[i];
        if (emenda) { // o caminho mais curto pode cruzar a borda
          dx -= largura * Math.round(dx / largura);
          dy -= altura * Math.round(dy / altura);
        }
        xi = ra.x[i] + dx * f;
        yi = ra.y[i] + dy * f;
        if (emenda) {
          xi = x0 + ((xi - x0) % largura + largura) % largura;
          yi = y0 + ((yi - y0) % altura + altura) % altura;
        }
      }
      const px = X(xi), py = Y(yi);
      const agente = agentes[i];
      agente.x = px;
      agente.y = py;
      if (nova_escala) agente.scaleX = agente.scaleY = escala;
      const cor = entre && ra.cor[i] !== rb.cor[i] ? misturar(ra.cor[i], rb.cor[i], f) : rb.cor[i];
      if (cor !== p.cores[i]) { agente.tint = cor; p.cores[i] = cor; }
      if (rb.angulo) {
        let giro = entre && ra.angulo ? rb.angulo[i] - ra.angulo[i] : 0; // pelo caminho mais curto
        giro -= 2 * Math.PI * Math.round(giro / (2 * Math.PI));
        agente.rotation = -(rb.angulo[i] - giro * (1 - f)); // na tela o y cresce para baixo
      }
      if (rb.marca) {
        const marca = marcas[i], qual = rb.marca[i];
        marca.x = px;
        marca.y = py;
        if (nova_escala) marca.scaleX = marca.scaleY = escala * 0.55;
        if (novo_passo && qual) marca.texture = this.atlas[2 + qual];
        const alfa = qual ? (entre && ra.marca?.[i] !== qual ? f : 1) : 0;
        if (alfa !== marca.alpha) marca.alpha = alfa;
      }
    }
    if (nova_escala) p.agentes.update();
    if (novo_passo || nova_escala) p.marcas.update();
  }
}
