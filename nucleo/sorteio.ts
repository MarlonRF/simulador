/**
 * Gerador aleatório com semente: o Mersenne Twister (MT19937), com as mesmas contas do módulo
 * `random` do Python. `new Sorteio(18)` devolve a mesma sequência que `random.Random(18)`, e por
 * isso um modelo portado do Python pode ser conferido número por número.
 *
 * Limite: a semente é um inteiro de 0 a 2^32 - 1.
 */
export class Sorteio {
  private mt = new Uint32Array(624);
  private indice = 624;

  constructor(semente: number) {
    if (!Number.isInteger(semente) || semente < 0 || semente > 0xffffffff) {
      throw new RangeError(`a semente tem de ser um inteiro de 0 a 4294967295, e veio ${semente}`);
    }
    const mt = this.mt;
    mt[0] = 19650218;
    for (let i = 1; i < 624; i++) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = Math.imul(1812433253, x) + i;
    }
    // init_by_array com a chave [semente], como o Python faz com sementes inteiras
    let i = 1;
    for (let k = 624; k; k--) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(x, 1664525)) + semente;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
    }
    for (let k = 623; k; k--) {
      const x = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (mt[i] ^ Math.imul(x, 1566083941)) - i;
      if (++i >= 624) { mt[0] = mt[623]; i = 1; }
    }
    mt[0] = 0x80000000;
  }

  /** Um inteiro de 32 bits, sem sinal. */
  private bits32(): number {
    const mt = this.mt;
    if (this.indice >= 624) {
      for (let k = 0; k < 624; k++) {
        const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
        mt[k] = mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.indice = 0;
    }
    let y = mt[this.indice++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** Um número em [0, 1), com 53 bits (o `random()` do Python). */
  aleatorio(): number {
    const a = this.bits32() >>> 5;
    const b = this.bits32() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** Um número entre a e b (o `uniform(a, b)` do Python). */
  uniforme(a: number, b: number): number {
    return a + (b - a) * this.aleatorio();
  }

  /** Um inteiro de 0 a n - 1, sem viés (o `randrange(n)` do Python). Exige 1 <= n <= 2^32. */
  abaixo(n: number): number {
    const k = n > 0x7fffffff ? 32 : 32 - Math.clz32(n);
    let r = this.bits32() >>> (32 - k);
    while (r >= n) r = this.bits32() >>> (32 - k);
    return r;
  }

  /** Um inteiro de a a b, com os dois extremos (o `randint(a, b)` do Python). */
  inteiro(a: number, b: number): number {
    return a + this.abaixo(b - a + 1);
  }
}
