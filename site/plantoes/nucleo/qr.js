/* QR Code em SVG, modo byte, correção M, versões 1 a 10. Feito aqui para não mandar o link a terceiros. */
const V = [null, [10, [16]], [16, [28]], [26, [44]], [18, [32, 32]], [24, [43, 43]], [16, [27, 27, 27, 27]], [18, [31, 31, 31, 31]], [22, [38, 38, 39, 39]], [22, [36, 36, 36, 37, 37]], [26, [43, 43, 43, 43, 44]]];
const AL = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 285; }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function correcao(dados, n) {
  let g = [1];
  for (let i = 0; i < n; i++) { const r = new Array(g.length + 1).fill(0); g.forEach((c, j) => { r[j] ^= c; r[j + 1] ^= mul(c, EXP[i]); }); g = r; }
  const r = dados.concat(new Array(n).fill(0));
  for (let i = 0; i < dados.length; i++) { const f = r[i]; if (f) g.forEach((c, j) => { r[i + j] ^= mul(c, f); }); }
  return r.slice(dados.length);
}
const bch = (v, g, n) => { let d = v << n; const l = 32 - Math.clz32(g); while (32 - Math.clz32(d) >= l) d ^= g << (32 - Math.clz32(d) - l); return (v << n) | d; };
const MASC = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => (r * c) % 2 + (r * c) % 3, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2];

export function matriz(texto) {
  const b = Array.from(new TextEncoder().encode(texto));
  let v = 1;
  while (v <= 10 && b.length + (v < 10 ? 2 : 3) > V[v][1].reduce((a, x) => a + x, 0)) v++;
  if (v > 10) throw new Error('Texto longo demais para o QR Code.');
  const [ec, blocos] = V[v], cap = blocos.reduce((a, x) => a + x, 0), bits = [];
  const põe = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >> i) & 1); };
  põe(4, 4); põe(b.length, v < 10 ? 8 : 16); b.forEach((x) => põe(x, 8));
  põe(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let i = 0; cw.length < cap; i++) cw.push(i % 2 ? 17 : 236);
  let p = 0; const D = blocos.map((n) => cw.slice(p, (p += n))), E = D.map((d) => correcao(d, ec)), fim = [];
  for (let i = 0; i < Math.max(...blocos); i++) D.forEach((d) => i < d.length && fim.push(d[i]));
  for (let i = 0; i < ec; i++) E.forEach((e) => fim.push(e[i]));
  const N = 17 + 4 * v, base = Array.from({ length: N }, () => new Array(N).fill(null));
  const olho = (r, c) => { for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) if (r + i >= 0 && r + i < N && c + j >= 0 && c + j < N) { const m = Math.max(Math.abs(i - 3), Math.abs(j - 3)); base[r + i][c + j] = m === 3 || m < 2 ? 1 : 0; } };
  olho(0, 0); olho(0, N - 7); olho(N - 7, 0);
  AL[v].forEach((r) => AL[v].forEach((c) => { if (base[r][c] === null) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) base[r + i][c + j] = Math.max(Math.abs(i), Math.abs(j)) === 1 ? 0 : 1; }));
  for (let i = 8; i < N - 8; i++) { base[6][i] ??= 1 - i % 2; base[i][6] ??= 1 - i % 2; }
  if (v > 6) { const t = bch(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const x = (t >> i) & 1, r = Math.floor(i / 3), c = N - 11 + i % 3; base[r][c] = x; base[c][r] = x; } }
  const formato = (m, k) => { const t = bch(k, 0x537, 10) ^ 0x5412; for (let i = 0; i < 15; i++) { const x = (t >> i) & 1; m[i < 6 ? i : i < 8 ? i + 1 : N - 15 + i][8] = x; m[8][i < 8 ? N - 1 - i : i < 9 ? 7 : 14 - i] = x; } m[N - 8][8] = 1; };
  formato(base, 0);
  let melhor = null, menor = Infinity;
  for (let k = 0; k < 8; k++) {
    const m = base.map((l) => l.slice()); let i = 0, sobe = true;
    for (let c = N - 1; c > 0; c -= 2) { if (c === 6) c--; for (let q = 0; q < N; q++) { const r = sobe ? N - 1 - q : q; for (const cc of [c, c - 1]) if (base[r][cc] === null) { const x = i < fim.length * 8 ? (fim[i >> 3] >> (7 - (i & 7))) & 1 : 0; i++; m[r][cc] = x ^ (MASC[k](r, cc) === 0 ? 1 : 0); } } sobe = !sobe; }
    formato(m, k);
    const s = nota(m, N); if (s < menor) { menor = s; melhor = m; }
  }
  return melhor;
}
function nota(m, N) {
  let s = 0, pretos = 0;
  for (let e = 0; e < 2; e++) for (let i = 0; i < N; i++) {
    let run = 1, l = '';
    for (let j = 0; j < N; j++) { const x = e ? m[j][i] : m[i][j]; l += x; if (!e) pretos += x; if (j && x === +l[j - 1]) { run++; if (run === 5) s += 3; else if (run > 5) s++; } else run = 1; }
    for (const q of ['10111010000', '00001011101']) for (let k = l.indexOf(q); k > -1; k = l.indexOf(q, k + 1)) s += 40;
  }
  for (let r = 1; r < N; r++) for (let c = 1; c < N; c++) if (m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) s += 3;
  return s + Math.floor(Math.abs(pretos * 100 / (N * N) - 50) / 5) * 10;
}
export function svg(texto, rotulo = 'QR Code de verificação') {
  const m = matriz(texto), n = m.length + 8; let d = '';
  m.forEach((l, r) => l.forEach((x, c) => { if (x) d += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" role="img" aria-label="${rotulo}"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#30360c" d="${d}" shape-rendering="crispEdges"/></svg>`;
}
