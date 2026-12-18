import OBR, * as SDK from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3/+esm";

// Código compartilhado entre a tela principal (index.html) e a página de fundo (background.html).
const { buildShape, buildText, buildPath } = SDK;
const PC = SDK.PathCommand || { MOVE: 0, LINE: 1, QUAD: 2, CONIC: 3, CUBIC: 4, CLOSE: 5 };

export { OBR };
export const UI_KEY = "fichas-dnd/ui";
export const ALVO_KEY = "fichas-dnd/alvo"; // no token: { tipo, ac }, publicado por quem é dono da ficha
export const STORE = "fichas-dnd:personagens";

// Tipos de dano (os mesmos sugeridos nos ataques). A chave é o texto usado nos ataques.
export const TIPOS_DANO = [
  ["ácido", "Ácido"], ["contundente", "Contundente"], ["cortante", "Cortante"], ["elétrico", "Elétrico"],
  ["energético", "Energético"], ["frio", "Frio"], ["fogo", "Fogo"], ["necrótico", "Necrótico"],
  ["perfurante", "Perfurante"], ["psíquico", "Psíquico"], ["radiante", "Radiante"],
  ["trovejante", "Trovejante"], ["venenoso", "Venenoso"]
];
const semAcento = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
// Devolve a chave do tipo ("Fogo " -> "fogo") ou null se o texto não é um tipo conhecido.
export function tipoDanoChave(t) {
  const x = semAcento(t);
  const achado = TIPOS_DANO.find(([k]) => semAcento(k) === x);
  return achado ? achado[0] : null;
}
// Aceita qualquer coisa e devolve uma lista só com tipos válidos, sem repetir e na ordem padrão.
export function listaTipos(l) {
  const set = new Set((Array.isArray(l) ? l : []).map(tipoDanoChave).filter(Boolean));
  return TIPOS_DANO.map(([k]) => k).filter((k) => set.has(k));
}

// Dano recebido considerando resistências e imunidades. "partes" = [{ type, total }].
// Soma por tipo; imunidade zera, resistência divide por 2 (arredonda para baixo). Sem tipo, dano cheio.
// Mestre de Armadura Pesada: tira "reducao" (o bônus de proficiência do alvo) do dano contundente,
// perfurante e cortante de UM ataque, antes de resistências. Devolve quanto foi tirado de cada parte.
const TIPOS_FISICOS = new Set(["contundente", "perfurante", "cortante"]);
export function reducoesPorParte(partes, imune, reducao) {
  const imu = new Set(listaTipos(imune));
  let resta = Math.max(0, Math.floor(Number(reducao) || 0));
  return partes.map((p) => {
    const k = tipoDanoChave(p && p.type) || "";
    const n = Math.max(0, Math.floor(Number(p && p.total) || 0));
    if (!resta || !n || !TIPOS_FISICOS.has(k) || imu.has(k)) return 0;
    const r = Math.min(n, resta);
    resta -= r;
    return r;
  });
}
// Quanto o alvo reduz por ataque: o bônus de proficiência, se tiver a condição.
export const reducaoArmadura = (e) =>
  e && Array.isArray(e.cond) && e.cond.includes("mestrearmadura") ? (e.prof == null ? 2 : Math.max(0, Math.floor(Number(e.prof) || 0))) : 0;

export function danoEfetivo(partes, resist, imune, reducao = 0) {
  const res = new Set(listaTipos(resist));
  const imu = new Set(listaTipos(imune));
  const porTipo = new Map();
  const reds = reducoesPorParte(partes, imune, reducao);
  for (const [i, p] of partes.entries()) {
    const n = Math.max(0, Math.floor(Number(p && p.total) || 0) - reds[i]);
    const k = tipoDanoChave(p && p.type) || "";
    // ignoraRes (Adepto elemental): a resistência não vale, mas a imunidade continua valendo.
    const chave = k + "|" + (p && p.ignoraRes ? "1" : "0");
    porTipo.set(chave, (porTipo.get(chave) || 0) + n);
  }
  let total = 0;
  for (const [chave, n] of porTipo) {
    const [k, ign] = chave.split("|");
    if (k && imu.has(k)) continue;
    total += k && res.has(k) && ign !== "1" ? Math.floor(n / 2) : n;
  }
  return total;
}

// Desconta dano de uma ficha: primeiro da vida temporária, o que sobrar da vida.
export function descontarDano(e, total) {
  let resto = Math.max(0, Math.floor(Number(total) || 0));
  const thp = Math.max(0, Math.floor(Number(e.thp) || 0));
  const absorvido = Math.min(thp, resto);
  e.thp = thp - absorvido;
  resto -= absorvido;
  e.hp = Math.max(0, e.hp - resto);
}

let avisar = () => {};
export const definirAviso = (fn) => { avisar = fn; };

export async function limparBarra(c) {
  const antigos = await OBR.scene.items.getItems(
    (i) => i.metadata[UI_KEY] && i.metadata[UI_KEY].charId === c.id
  );
  if (antigos.length) await OBR.scene.items.deleteItems(antigos.map((i) => i.id));
}

// Escudo desenhado em uma caixa de 100 x 112 unidades, escalado para "s" de largura.
function comandosEscudo(s) {
  const k = s / 100;
  const p = (x, y) => [x * k, y * k];
  return [
    [PC.MOVE, ...p(8, 14)],
    [PC.LINE, ...p(50, 4)],
    [PC.LINE, ...p(92, 14)],
    [PC.LINE, ...p(92, 56)],
    [PC.CUBIC, ...p(92, 86), ...p(70, 102), ...p(50, 108)],
    [PC.CUBIC, ...p(30, 102), ...p(8, 86), ...p(8, 56)],
    [PC.CLOSE]
  ];
}

// Ícone (emoji) e cor da borda de cada condição mostrada no token.
const ICONES_COND = {
  bencao: ["✨", "#e0b83a"], amedrontado: ["😨", "#a678d6"], envenenado: ["🤢", "#5fb84a"],
  atordoado: ["💫", "#e0a23a"], paralisado: ["⚡", "#e5d23a"], restringido: ["⛓", "#9aa3b2"]
};
// Círculo desenhado em uma caixa "s" x "s" (a posição do caminho é o canto superior esquerdo).
export function comandosCirculo(s) {
  const r = s / 2, q = r * 0.5523;
  return [
    [PC.MOVE, s, r],
    [PC.CUBIC, s, r + q, r + q, s, r, s],
    [PC.CUBIC, r - q, s, 0, r + q, 0, r],
    [PC.CUBIC, 0, r - q, r - q, 0, r, 0],
    [PC.CUBIC, r + q, 0, s, r - q, s, r],
    [PC.CLOSE]
  ];
}

// ---------- Animação dos ataques guiados ----------
// Cada cliente desenha a animação na própria tela com itens locais (não vão para a sala).
// Cada tipo de dano tem seu projétil e seu impacto. Todo desenho é um caminho (path) em coordenadas
// absolutas da cena, e cada efeito usa poucas peças que são atualizadas a cada quadro.
export const CORES_DANO = {
  "ácido": "#8bd43a", "contundente": "#c2a98a", "cortante": "#e3e3ea", "elétrico": "#f2e14c",
  "energético": "#e05cf0", "frio": "#7fd3ff", "fogo": "#ff7a2a", "necrótico": "#9b4fd0",
  "perfurante": "#c0c4cc", "psíquico": "#ff7ad9", "radiante": "#ffe9a0", "trovejante": "#6d7cff", "venenoso": "#4fc04a"
};
export const COR_CURA = "#4ade80";
export const corDoDano = (tipo) => CORES_DANO[tipoDanoChave(tipo)] || "#ffffff";

// --- geometria ---
const MV = PC.MOVE, LN = PC.LINE, CB = PC.CUBIC, CL = PC.CLOSE;
const lerp = (a, b, k) => a + (b - a) * k;
const sai = (k) => 1 - (1 - k) * (1 - k); // começa rápido e desacelera
const rnd = (a, b) => a + Math.random() * (b - a);
const juntar = (...cs) => cs.flat();
const circ = (x, y, r) => {
  r = Math.max(r, 0.5);
  const q = r * 0.5523;
  return [[MV, x + r, y], [CB, x + r, y + q, x + q, y + r, x, y + r], [CB, x - q, y + r, x - r, y + q, x - r, y],
    [CB, x - r, y - q, x - q, y - r, x, y - r], [CB, x + q, y - r, x + r, y - q, x + r, y], [CL]];
};
const linha = (a, b) => [[MV, a.x, a.y], [LN, b.x, b.y]];
const poli = (pts, fechar) => {
  const c = pts.map((p, i) => [i ? LN : MV, p.x, p.y]);
  if (fechar) c.push([CL]);
  return c;
};
const polar = (c, ang, r) => ({ x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r });
const hexRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (r, g, b) => "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
const claro = (hex, t) => { const [r, g, b] = hexRgb(hex); const m = (v) => Math.round(v + (255 - v) * t); return rgbHex(m(r), m(g), m(b)); };
const escuro = (hex, t) => { const [r, g, b] = hexRgb(hex); const m = (v) => Math.round(v * (1 - t)); return rgbHex(m(r), m(g), m(b)); };
// Linha em zigue-zague de a até b (para raios).
function zigue(a, b, amp, segs) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
  const pts = [a];
  for (let i = 1; i < segs; i++) {
    const t = i / segs, o = rnd(-amp, amp);
    pts.push({ x: a.x + dx * t + nx * o, y: a.y + dy * t + ny * o });
  }
  pts.push(b);
  return pts;
}
const estrela = (c, pontas, rExt, rInt, giro) => {
  const pts = [];
  for (let i = 0; i < pontas * 2; i++) pts.push(polar(c, giro + (i * Math.PI) / pontas, i % 2 ? rInt : rExt));
  return poli(pts, true);
};
const cruz = (x, y, r) => [[MV, x - r, y], [LN, x + r, y], [MV, x, y - r], [LN, x, y + r]];
const hexagono = (c, r, giro) => poli([0, 1, 2, 3, 4, 5].map((i) => polar(c, giro + (i * Math.PI) / 3, r)), true);

// Descritor de uma peça: { c: comandos, f: preenchimento, fo, s: contorno, so, sw }. Peça nula fica escondida.
// "c" é o contexto: p0, p1 (alvo), pf (fim do projétil), U (tamanho de uma casa), cor, dur, e(k), pos(e), fade(k).
const orbe = (c, P, op) => [
  { c: circ(P.x, P.y, c.U * 0.2), f: c.cor, fo: 0.3 * op },
  { c: circ(P.x, P.y, c.U * 0.1), f: c.cor, fo: op, s: "#ffffff", so: op * 0.8, sw: Math.max(c.U * 0.02, 1.5) }
];
const anel = (c, P, r, cor, k, larg) => ({ c: circ(P.x, P.y, r), s: cor, so: 1 - k, sw: larg || Math.max(c.U * 0.035, 2) });
// Pontos atrás do projétil, para fazer rastro.
const atras = (c, e, j, passo) => c.pos(Math.max(0, e - j * (passo || 0.045)));

const EFEITOS = {};

EFEITOS.padrao = {
  viagem: (c) => ({ dur: c.dur, n: 2, quadro: (k) => orbe(c, c.pos(c.e(k)), c.fade(k)) }),
  impacto: (c) => ({ dur: 300, n: 1, quadro: (k) => [{ ...anel(c, c.p1, c.U * 0.15 * (1 + sai(k) * 2.4), c.cor, k), f: c.cor, fo: 0.35 * (1 - k) }] })
};

EFEITOS["fogo"] = {
  viagem: (c) => ({ dur: c.dur, n: 5, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), op = c.fade(k), U = c.U;
    const rastro = (ini, fim) => juntar(...Array.from({ length: fim - ini }, (_, j) => {
      const Q = atras(c, e, ini + j + 1);
      return circ(Q.x + rnd(-1, 1) * U * 0.015, Q.y + rnd(-1, 1) * U * 0.015, U * 0.11 * (1 - 0.15 * (ini + j)));
    }));
    return [
      { c: circ(P.x, P.y, U * 0.24), f: "#ff5a1f", fo: 0.28 * op },
      { c: rastro(3, 6), f: "#b93a0c", fo: 0.4 * op },
      { c: rastro(0, 3), f: "#ff7a2a", fo: 0.6 * op },
      { c: circ(P.x, P.y, U * rnd(0.09, 0.12)), f: "#ff9a3c", fo: op },
      { c: circ(P.x, P.y, U * 0.05), f: "#fff1b8", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const brasas = Array.from({ length: 12 }, () => ({ a: rnd(0, 6.283), v: rnd(0.4, 1.1) * U, r: rnd(0.03, 0.06) * U }));
    return { dur: 560, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y, U * (0.12 + 0.4 * sai(k))), f: "#ffd27a", fo: 0.75 * (1 - k) },
      anel(c, P, U * (0.15 + 0.6 * sai(k)), "#ff7a2a", k, Math.max(U * 0.05, 2.5)),
      { c: juntar(...brasas.map((b) => circ(P.x + Math.cos(b.a) * b.v * sai(k), P.y + Math.sin(b.a) * b.v * sai(k) + U * 0.45 * k * k, b.r * (1 - k * 0.7)))), f: "#ff9a3c", fo: 1 - k * 0.85 }
    ] };
  }
};

EFEITOS["frio"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), op = c.fade(k), U = c.U, giro = k * 9;
    const raios = juntar(...[0, 1, 2].map((i) => { const a = giro + (i * Math.PI) / 3; return linha(polar(P, a, U * 0.19), polar(P, a + Math.PI, U * 0.19)); }));
    const brilhos = juntar(circ(P.x, P.y, U * 0.05), ...[1, 2, 3, 4].map((j) => { const Q = atras(c, e, j, 0.06); return circ(Q.x + rnd(-1, 1) * U * 0.05, Q.y + rnd(-1, 1) * U * 0.05, U * 0.028); }));
    return [
      { c: circ(P.x, P.y, U * 0.23), f: "#7fd3ff", fo: 0.28 * op },
      { c: raios, s: "#e6f7ff", so: op, sw: Math.max(U * 0.035, 2) },
      { c: brilhos, f: "#ffffff", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 560, n: 3, quadro: (k) => {
      const L = U * (0.15 + 0.55 * sai(k)), r1 = U * 0.08;
      const cacos = juntar(...Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4 + 0.2;
        return poli([polar(P, a + 0.22, r1 + L * 0.3), polar(P, a, r1 + L), polar(P, a - 0.22, r1 + L * 0.3)], true);
      }));
      return [
        { c: circ(P.x, P.y, U * (0.1 + 0.3 * sai(k))), f: "#e6f7ff", fo: 0.6 * (1 - k) },
        { c: cacos, f: "#bfe9ff", fo: 1 - k, s: "#7fd3ff", so: 1 - k, sw: Math.max(U * 0.02, 1.5) },
        anel(c, P, U * (0.15 + 0.5 * sai(k)), "#7fd3ff", k)
      ];
    } };
  }
};

EFEITOS["elétrico"] = {
  viagem: (c) => ({ dur: 380, n: 4, quadro: (k) => {
    const U = c.U, env = (k < 0.15 ? k / 0.15 : k > 0.75 ? (1 - k) / 0.25 : 1) * (Math.random() > 0.18 ? 1 : 0.45);
    const pts = zigue(c.p0, c.pf, U * 0.16, 9);
    const ramos = juntar(...[0, 1].map(() => {
      const b = pts[Math.floor(rnd(2, pts.length - 2))];
      return poli(zigue(b, { x: b.x + rnd(-1, 1) * U * 0.55, y: b.y + rnd(-1, 1) * U * 0.55 }, U * 0.06, 4), false);
    }));
    const tronco = poli(pts, false);
    return [
      { c: tronco, s: c.cor, so: 0.25 * env, sw: U * 0.16 },
      { c: tronco, s: c.cor, so: 0.8 * env, sw: U * 0.06 },
      { c: tronco, s: "#ffffff", so: env, sw: Math.max(U * 0.022, 1.5) },
      { c: ramos, s: claro(c.cor, 0.4), so: 0.85 * env, sw: Math.max(U * 0.025, 1.5) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 420, n: 3, quadro: (k) => {
      const faiscas = juntar(...Array.from({ length: 7 }, (_, i) => {
        const a = (i * 6.283) / 7 + rnd(-0.2, 0.2);
        return poli(zigue(polar(P, a, U * 0.08), polar(P, a, U * (0.15 + 0.55 * sai(k))), U * 0.05, 4), false);
      }));
      return [
        { c: circ(P.x, P.y, U * (0.12 + 0.28 * sai(k))), f: "#ffffff", fo: 0.8 * (1 - k) },
        { c: faiscas, s: claro(c.cor, 0.3), so: 1 - k, sw: Math.max(U * 0.03, 2) },
        anel(c, P, U * (0.15 + 0.5 * sai(k)), c.cor, k)
      ];
    } };
  }
};

EFEITOS["trovejante"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), U = c.U, op = c.fade(k), ang = Math.atan2(c.uy, c.ux);
    const arco = (P, R) => poli(Array.from({ length: 9 }, (_, i) => polar(P, ang + (i / 8 - 0.5) * 1.4, R)), false);
    return [0, 1, 2].map((j) => {
      const P = atras(c, e, j * 2.2);
      return { c: arco(P, U * (0.22 + j * 0.03)), s: j ? c.cor : claro(c.cor, 0.5), so: op * (1 - j * 0.3), sw: Math.max(U * (0.06 - j * 0.012), 2) };
    }).concat([{ c: circ(c.pos(e).x, c.pos(e).y, U * 0.06), f: "#ffffff", fo: op }]);
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 640, n: 4, quadro: (k) => {
      const k2 = Math.max(0, (k - 0.2) / 0.8);
      const raias = juntar(...Array.from({ length: 10 }, (_, i) => { const a = (i * 6.283) / 10; return linha(polar(P, a, U * (0.2 + 0.5 * sai(k))), polar(P, a, U * (0.3 + 0.7 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.1 + 0.3 * sai(k))), f: claro(c.cor, 0.6), fo: 0.65 * (1 - k) },
        anel(c, P, U * (0.15 + 0.85 * sai(k)), c.cor, k, Math.max(U * 0.06, 3)),
        anel(c, P, U * (0.15 + 0.85 * sai(k2)), claro(c.cor, 0.4), k2, Math.max(U * 0.04, 2)),
        { c: raias, s: c.cor, so: 1 - k, sw: Math.max(U * 0.035, 2) }
      ];
    } };
  }
};

EFEITOS["cortante"] = {
  viagem: (c) => ({ dur: Math.min(c.dur, 360), n: 2, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), Q = atras(c, e, 3, 0.05), op = c.fade(k);
    return [
      { c: linha(Q, P), s: c.cor, so: 0.35 * op, sw: c.U * 0.1 },
      { c: linha(Q, P), s: "#ffffff", so: op, sw: Math.max(c.U * 0.03, 2) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1, L = U * 1.1;
    const dir = { x: Math.cos(Math.atan2(c.uy, c.ux) + 1.1), y: Math.sin(Math.atan2(c.uy, c.ux) + 1.1) };
    const A = { x: P.x - dir.x * L / 2, y: P.y - dir.y * L / 2 }, B = { x: P.x + dir.x * L / 2, y: P.y + dir.y * L / 2 };
    const nx = -dir.y, ny = dir.x;
    const lamina = (ate, larg, desloc) => {
      const esq = [], dir2 = [];
      for (let i = 0; i <= 12; i++) {
        const t = (i / 12) * ate;
        const b = { x: lerp(A.x, B.x, t) + nx * (U * 0.22 * Math.sin(Math.PI * t) + desloc), y: lerp(A.y, B.y, t) + ny * (U * 0.22 * Math.sin(Math.PI * t) + desloc) };
        const w = larg * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05));
        esq.push({ x: b.x + nx * w, y: b.y + ny * w }); dir2.push({ x: b.x - nx * w, y: b.y - ny * w });
      }
      return poli(esq.concat(dir2.reverse()), true);
    };
    return { dur: 460, n: 3, quadro: (k) => {
      const prog = Math.min(1, k / 0.4), op = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
      const fagulhas = juntar(...Array.from({ length: 5 }, (_, i) => { const a = Math.atan2(dir.y, dir.x) + rnd(-0.6, 0.6) + (i % 2 ? Math.PI : 0); return linha(polar(B, a, U * 0.05), polar(B, a, U * (0.1 + 0.3 * sai(k)))); }));
      return [
        { c: lamina(prog, U * 0.07, 0), f: "#ffffff", fo: op },
        { c: lamina(Math.max(0.02, prog - 0.1), U * 0.03, U * 0.07), f: c.cor, fo: 0.85 * op },
        { c: fagulhas, s: "#ffffff", so: op * (k > 0.3 ? 1 : 0), sw: Math.max(U * 0.02, 1.5) }
      ];
    } };
  }
};

EFEITOS["perfurante"] = {
  viagem: (c) => ({ dur: Math.min(c.dur, 400), n: 3, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k), T = { x: P.x - c.ux * U * 0.7, y: P.y - c.uy * U * 0.7 };
    const ponta = poli([P, { x: P.x - c.ux * U * 0.16 + c.nx * U * 0.07, y: P.y - c.uy * U * 0.16 + c.ny * U * 0.07 }, { x: P.x - c.ux * U * 0.16 - c.nx * U * 0.07, y: P.y - c.uy * U * 0.16 - c.ny * U * 0.07 }], true);
    return [
      { c: linha(T, P), s: c.cor, so: 0.3 * op, sw: U * 0.1 },
      { c: linha(T, P), s: "#ffffff", so: op, sw: Math.max(U * 0.03, 2) },
      { c: ponta, f: "#ffffff", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 400, n: 3, quadro: (k) => {
      const raias = juntar(...Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3 + 0.3; return linha(polar(P, a, U * 0.05), polar(P, a, U * (0.12 + 0.35 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.08 + 0.12 * sai(k))), f: "#ffffff", fo: 0.8 * (1 - k) },
        { c: raias, s: claro(c.cor, 0.4), so: 1 - k, sw: Math.max(U * 0.035, 2) },
        anel(c, P, U * (0.1 + 0.3 * sai(k)), c.cor, k)
      ];
    } };
  }
};

EFEITOS["contundente"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const riscos = juntar(...[-1, 0, 1].map((i) => linha({ x: P.x - c.ux * U * 0.55 + c.nx * U * 0.1 * i, y: P.y - c.uy * U * 0.55 + c.ny * U * 0.1 * i }, { x: P.x - c.ux * U * 0.25 + c.nx * U * 0.1 * i, y: P.y - c.uy * U * 0.25 + c.ny * U * 0.1 * i })));
    return [
      { c: circ(P.x, P.y, U * 0.26), f: c.cor, fo: 0.25 * op },
      { c: riscos, s: c.cor, so: 0.6 * op, sw: Math.max(U * 0.03, 2) },
      { c: circ(P.x, P.y, U * 0.15), f: escuro(c.cor, 0.15), fo: op, s: "#ffffff", so: 0.7 * op, sw: Math.max(U * 0.025, 2) },
      { c: circ(P.x - U * 0.04, P.y - U * 0.04, U * 0.05), f: "#ffffff", fo: 0.5 * op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const poeira = Array.from({ length: 7 }, (_, i) => ({ a: (i * 6.283) / 7 + rnd(-0.3, 0.3), v: rnd(0.35, 0.75) * U, r: rnd(0.06, 0.1) * U }));
    return { dur: 620, n: 4, quadro: (k) => {
      const k2 = Math.max(0, (k - 0.15) / 0.85);
      return [
        { c: circ(P.x, P.y, U * (0.12 + 0.3 * sai(k))), f: "#ffffff", fo: 0.7 * (1 - k) },
        anel(c, P, U * (0.12 + 0.7 * sai(k)), c.cor, k, Math.max(U * 0.07, 3)),
        anel(c, P, U * (0.12 + 0.7 * sai(k2)), claro(c.cor, 0.4), k2, Math.max(U * 0.04, 2)),
        { c: juntar(...poeira.map((p) => circ(P.x + Math.cos(p.a) * p.v * sai(k), P.y + Math.sin(p.a) * p.v * sai(k), p.r * (1 + k)))), f: c.cor, fo: 0.5 * (1 - k) }
      ];
    } };
  }
};

EFEITOS["necrótico"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k), g = k * 14;
    const fumaca = juntar(...[1, 2, 3, 4].map((j) => { const Q = atras(c, e, j, 0.05); return circ(Q.x + rnd(-1, 1) * U * 0.04, Q.y + rnd(-1, 1) * U * 0.04, U * (0.08 + j * 0.02)); }));
    const a = polar(P, g, U * 0.19), b = polar(P, g + Math.PI, U * 0.19);
    return [
      { c: fumaca, f: escuro(c.cor, 0.5), fo: 0.4 * op },
      { c: circ(P.x, P.y, U * 0.24), f: c.cor, fo: 0.22 * op },
      { c: circ(P.x, P.y, U * 0.11), f: escuro(c.cor, 0.7), fo: op, s: c.cor, so: op, sw: Math.max(U * 0.03, 2) },
      { c: juntar(circ(a.x, a.y, U * 0.04), circ(b.x, b.y, U * 0.04)), f: claro(c.cor, 0.5), fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const nuvens = Array.from({ length: 8 }, () => ({ a: rnd(0, 6.283), v: rnd(0.15, 0.5) * U, r: rnd(0.08, 0.14) * U }));
    return { dur: 760, n: 3, quadro: (k) => {
      const espiral = poli(Array.from({ length: 24 }, (_, i) => { const t = i / 23; return polar(P, t * 12 + k * 6, U * (0.1 + 0.45 * t * sai(k))); }), false);
      return [
        { c: juntar(...nuvens.map((n) => circ(P.x + Math.cos(n.a) * n.v * sai(k), P.y + Math.sin(n.a) * n.v * sai(k) - U * 0.5 * k, n.r * (1 + k * 1.2)))), f: escuro(c.cor, 0.45), fo: 0.5 * (1 - k) },
        { c: espiral, s: c.cor, so: 1 - k, sw: Math.max(U * 0.035, 2) },
        anel(c, P, U * (0.15 + 0.5 * sai(k)), claro(c.cor, 0.3), k)
      ];
    } };
  }
};

EFEITOS["psíquico"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const ondas = [0, 1, 2].map((i) => { const f = (k * 2.2 + i / 3) % 1; return { c: circ(P.x, P.y, U * (0.1 + 0.3 * f)), s: c.cor, so: op * (1 - f), sw: Math.max(U * 0.03, 2) }; });
    return ondas.concat([{ c: circ(P.x, P.y, U * (0.08 + 0.02 * Math.sin(k * 30))), f: claro(c.cor, 0.5), fo: op, s: c.cor, so: op, sw: Math.max(U * 0.02, 1.5) }]);
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 700, n: 4, quadro: (k) => {
      const ks = [k, Math.max(0, (k - 0.18) / 0.82), Math.max(0, (k - 0.36) / 0.64)];
      return [{ c: circ(P.x, P.y, U * 0.5 * sai(k)), f: c.cor, fo: 0.25 * (1 - k) }]
        .concat(ks.map((kk) => anel(c, P, U * (0.1 + 0.8 * sai(kk)), kk > 0 ? c.cor : null, kk, Math.max(U * 0.04, 2)))).map((d, i) => (i && ks[i - 1] <= 0 ? null : d));
    } };
  }
};

EFEITOS["radiante"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const brilhos = juntar(...[1, 2, 3, 4].map((j) => { const Q = atras(c, e, j, 0.05); return cruz(Q.x + rnd(-1, 1) * U * 0.05, Q.y + rnd(-1, 1) * U * 0.05, U * 0.045); }));
    return [
      { c: circ(P.x, P.y, U * 0.26), f: c.cor, fo: 0.25 * op },
      { c: estrela(P, 8, U * 0.24, U * 0.08, k * 6), f: claro(c.cor, 0.35), fo: 0.9 * op },
      { c: circ(P.x, P.y, U * 0.07), f: "#ffffff", fo: op },
      { c: brilhos, s: "#ffffff", so: 0.8 * op, sw: Math.max(U * 0.02, 1.5) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 560, n: 3, quadro: (k) => {
      const raios = juntar(...Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6 + 0.2; return linha(polar(P, a, U * (0.1 + 0.2 * sai(k))), polar(P, a, U * (0.25 + 0.65 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.12 + 0.35 * sai(k))), f: "#fff6cc", fo: 0.75 * (1 - k) },
        { c: raios, s: claro(c.cor, 0.3), so: 1 - k, sw: Math.max(U * 0.05 * (1 - k * 0.5), 2) },
        anel(c, P, U * (0.15 + 0.6 * sai(k)), "#ffffff", k, Math.max(U * 0.025, 1.5))
      ];
    } };
  }
};

EFEITOS["ácido"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const gotas = juntar(...[1, 2, 3].map((j) => { const Q = atras(c, e, j, 0.06); return circ(Q.x, Q.y + U * 0.05 * j, U * (0.05 - j * 0.008)); }));
    return [
      { c: circ(P.x, P.y, U * 0.22), f: c.cor, fo: 0.25 * op },
      { c: gotas, f: c.cor, fo: 0.75 * op },
      { c: circ(P.x, P.y, U * (0.11 + 0.015 * Math.sin(k * 40))), f: c.cor, fo: op, s: claro(c.cor, 0.5), so: op, sw: Math.max(U * 0.02, 1.5) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const gotas = Array.from({ length: 10 }, () => ({ a: rnd(0, 6.283), v: rnd(0.3, 0.8) * U, r: rnd(0.03, 0.06) * U }));
    const bolhas = Array.from({ length: 3 }, () => ({ x: rnd(-0.2, 0.2) * U, r: rnd(0.04, 0.07) * U }));
    return { dur: 700, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y + U * 0.1, U * (0.1 + 0.4 * sai(k))), f: c.cor, fo: 0.4 * (1 - k * k) },
      { c: juntar(...gotas.map((g) => circ(P.x + Math.cos(g.a) * g.v * sai(k), P.y + Math.sin(g.a) * g.v * sai(k) - U * 0.2 * (1 - k) * k * 2 + U * 0.5 * k * k, g.r * (1 - k * 0.5)))), f: claro(c.cor, 0.15), fo: 1 - k * 0.8 },
      { c: juntar(...bolhas.map((b) => circ(P.x + b.x, P.y - U * 0.45 * k, b.r))), s: claro(c.cor, 0.5), so: 1 - k, sw: Math.max(U * 0.02, 1.5) }
    ] };
  }
};

EFEITOS["venenoso"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const nuvem = juntar(...[0, 1, 2, 3, 4].map((i) => { const a = i * 1.257 + k * 8; return circ(P.x + Math.cos(a) * U * 0.1, P.y + Math.sin(a * 1.3) * U * 0.1, U * (0.09 + 0.02 * Math.sin(a * 2))); }));
    return [
      { c: circ(P.x, P.y, U * 0.26), f: c.cor, fo: 0.2 * op },
      { c: nuvem, f: c.cor, fo: 0.5 * op },
      { c: circ(P.x, P.y, U * 0.07), f: claro(c.cor, 0.45), fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const bolhas = Array.from({ length: 9 }, () => ({ x: rnd(-0.35, 0.35) * U, y: rnd(-0.1, 0.25) * U, r: rnd(0.04, 0.09) * U, f: rnd(0, 6.28) }));
    return { dur: 780, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y, U * (0.15 + 0.45 * sai(k))), f: c.cor, fo: 0.3 * (1 - k) },
      { c: juntar(...bolhas.map((b) => circ(P.x + b.x + Math.sin(k * 8 + b.f) * U * 0.04, P.y + b.y - U * 0.65 * k, b.r * (1 - k * 0.5)))), s: claro(c.cor, 0.45), so: 1 - k, sw: Math.max(U * 0.02, 1.5), f: c.cor, fo: 0.25 * (1 - k) },
      anel(c, P, U * (0.15 + 0.4 * sai(k)), c.cor, k)
    ] };
  }
};

EFEITOS["energético"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k), g = k * 12;
    const a = polar(P, g, U * 0.2), b = polar(P, g + Math.PI, U * 0.2);
    return [
      { c: circ(P.x, P.y, U * 0.26), f: c.cor, fo: 0.22 * op },
      { c: hexagono(P, U * 0.2, -g * 0.5), s: claro(c.cor, 0.4), so: op, sw: Math.max(U * 0.03, 2) },
      { c: circ(P.x, P.y, U * 0.1), f: c.cor, fo: op, s: "#ffffff", so: 0.8 * op, sw: Math.max(U * 0.02, 1.5) },
      { c: juntar(circ(a.x, a.y, U * 0.04), circ(b.x, b.y, U * 0.04)), f: "#ffffff", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 580, n: 4, quadro: (k) => {
      const k2 = Math.max(0, (k - 0.2) / 0.8);
      const raias = juntar(...Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3; return linha(polar(P, a, U * (0.15 + 0.3 * sai(k))), polar(P, a, U * (0.25 + 0.55 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.1 + 0.3 * sai(k))), f: "#ffffff", fo: 0.6 * (1 - k) },
        { c: hexagono(P, U * (0.15 + 0.6 * sai(k)), 0), s: c.cor, so: 1 - k, sw: Math.max(U * 0.05, 2.5) },
        { c: hexagono(P, U * (0.15 + 0.6 * sai(k2)), 0.3), s: claro(c.cor, 0.45), so: k2 > 0 ? 1 - k2 : 0, sw: Math.max(U * 0.03, 2) },
        { c: raias, s: claro(c.cor, 0.3), so: 1 - k, sw: Math.max(U * 0.03, 2) }
      ];
    } };
  }
};

EFEITOS["cura"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const brilhos = juntar(...[1, 2, 3, 4].map((j) => { const Q = atras(c, e, j, 0.06); return cruz(Q.x + rnd(-1, 1) * U * 0.05, Q.y + rnd(-1, 1) * U * 0.05, U * 0.04); }));
    return [
      { c: circ(P.x, P.y, U * 0.24), f: c.cor, fo: 0.28 * op },
      { c: juntar(circ(P.x, P.y, U * 0.1), cruz(P.x, P.y, U * 0.17)), f: c.cor, fo: op, s: "#ffffff", so: op, sw: Math.max(U * 0.03, 2) },
      { c: brilhos, s: claro(c.cor, 0.5), so: 0.85 * op, sw: Math.max(U * 0.02, 1.5) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const cruzes = Array.from({ length: 7 }, () => ({ x: rnd(-0.4, 0.4) * U, y: rnd(0, 0.3) * U, r: rnd(0.06, 0.1) * U, d: rnd(0, 0.35) }));
    return { dur: 900, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y, U * (0.2 + 0.25 * Math.sin(Math.PI * Math.min(1, k * 1.2)))), f: c.cor, fo: 0.3 * (1 - k) },
      anel(c, P, U * (0.15 + 0.55 * sai(k)), c.cor, k),
      { c: juntar(...cruzes.map((z) => { const kk = Math.max(0, Math.min(1, (k - z.d) / (1 - z.d))); return cruz(P.x + z.x, P.y + z.y - U * 0.7 * sai(kk), z.r * (kk > 0 ? 1 : 0)); })), s: claro(c.cor, 0.35), so: 1 - k * k, sw: Math.max(U * 0.035, 2) }
    ] };
  }
};

// Centro e tamanho do token na cena (mesma conta usada para posicionar a barra de vida).
function medidasDoToken(item, dpi) {
  const ehImagem = item.type === "IMAGE";
  const g = (ehImagem && item.grid) || { dpi, offset: { x: 0, y: 0 } };
  const f = dpi / (g.dpi || dpi);
  const largura = (ehImagem ? item.image.width : dpi) * f * Math.abs(item.scale.x);
  const altura = (ehImagem ? item.image.height : dpi) * f * Math.abs(item.scale.y);
  const esquerda = item.position.x - ((g.offset && g.offset.x) || 0) * f * item.scale.x;
  const topo = item.position.y - ((g.offset && g.offset.y) || 0) * f * item.scale.y;
  return { x: esquerda + largura / 2, y: topo + altura / 2, w: largura, h: altura };
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let animacoesAtivas = 0;
const PECA_VAZIA = [[MV, 0, 0], [LN, 0, 0]];

// Toca um efeito: cria as peças uma vez e atualiza todas numa única chamada por quadro.
async function tocar(ef) {
  const pecas = Array.from({ length: ef.n }, () => buildPath().commands(PECA_VAZIA).position({ x: 0, y: 0 })
    .fillColor("#ffffff").fillOpacity(0).strokeColor("#ffffff").strokeOpacity(0).strokeWidth(1)
    .layer("ATTACHMENT").locked(true).disableHit(true).visible(false).build());
  const ids = pecas.map((p) => p.id);
  const indice = new Map(ids.map((id, i) => [id, i]));
  try {
    await OBR.scene.local.addItems(pecas);
    const t0 = Date.now();
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / ef.dur);
      const ds = ef.quadro(k);
      await OBR.scene.local.updateItems(ids, (its) => {
        for (const it of its) {
          const d = ds[indice.get(it.id)];
          if (!d) { it.visible = false; continue; }
          it.visible = true;
          it.commands = d.c;
          it.style.fillColor = d.f || "#ffffff";
          it.style.fillOpacity = d.f ? Math.max(0, Math.min(1, d.fo == null ? 1 : d.fo)) : 0;
          it.style.strokeColor = d.s || "#ffffff";
          it.style.strokeOpacity = d.s ? Math.max(0, Math.min(1, d.so == null ? 1 : d.so)) : 0;
          it.style.strokeWidth = d.sw || 0;
        }
      });
      if (k >= 1) break;
      await espera(33);
    }
  } finally {
    try { await OBR.scene.local.deleteItems(ids); } catch (e) { /* já apagados */ }
  }
}

// Número de dano (ou cura) que sobe e some sobre o token.
async function mostrarNumero(c, texto, cor, grande) {
  const larg = c.U * 3, alt = c.U * 0.7;
  const x0 = c.p1.x - larg / 2, y0 = c.p1.y - c.h / 2 - alt - c.U * 0.05;
  const item = buildText().textType("PLAIN").plainText(texto).width(larg).height(alt)
    .fontSize(c.U * (grande ? 0.5 : 0.38)).fontWeight(800).lineHeight(1)
    .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0)
    .fillColor(cor).fillOpacity(1).strokeColor("#000000").strokeOpacity(1).strokeWidth(Math.max(c.U * 0.03, 2))
    .position({ x: x0, y: y0 }).layer("TEXT").locked(true).disableHit(true).build();
  try {
    await OBR.scene.local.addItems([item]);
    const t0 = Date.now(), dur = 1400;
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / dur);
      const op = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      await OBR.scene.local.updateItems([item.id], (its) => {
        for (const it of its) {
          it.position = { x: x0, y: y0 - c.U * 0.55 * sai(k) };
          it.text.style.fillOpacity = op;
          it.text.style.strokeOpacity = op;
        }
      });
      if (k >= 1) break;
      await espera(40);
    }
  } finally {
    try { await OBR.scene.local.deleteItems([item.id]); } catch (e) { /* já apagado */ }
  }
}

// d = { de, para, tipo, cor, resultado, dano, bruto, cura, crit }: ids dos tokens, o tipo de dano ("fogo", "cura"...),
// o resultado ("acertou", "errou", "dano", "cura" ou "sem_ficha") e os valores para o número sobre o token.
// Token escondido só aparece na animação para o mestre.
export async function animarAtaque(d, souGM) {
  if (animacoesAtivas >= 6) return;
  const itens = await OBR.scene.items.getItems([d.de, d.para]);
  const o = itens.find((i) => i.id === d.de), t = itens.find((i) => i.id === d.para);
  if (!o || !t) return;
  if (!souGM && (o.visible === false || t.visible === false)) return;
  const dpi = await OBR.scene.grid.getDpi();
  const m0 = medidasDoToken(o, dpi), m1 = medidasDoToken(t, dpi);
  const p0 = { x: m0.x, y: m0.y }, p1 = { x: m1.x, y: m1.y };
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist, uy = dy / dist;
  const errou = d.resultado === "errou";
  // Erro: o projétil passa ao lado do alvo e some.
  const pf = errou ? { x: p1.x + ux * dpi * 0.9 - uy * dpi * 0.3, y: p1.y + uy * dpi * 0.9 + ux * dpi * 0.3 } : p1;
  const c = {
    p0, p1, pf, U: dpi, h: m1.h, cor: d.cor || "#ffffff", ux, uy, nx: -uy, ny: ux, errou,
    dur: Math.min(700, Math.max(300, 250 + (dist / dpi) * 55)),
    e: (k) => 0.4 * k + 0.6 * k * k,
    pos: (e) => ({ x: lerp(p0.x, pf.x, e), y: lerp(p0.y, pf.y, e) }),
    fade: (k) => (errou && k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1)
  };
  const ef = EFEITOS[d.tipo] || EFEITOS.padrao;
  const comImpacto = d.resultado === "acertou" || d.resultado === "dano" || d.resultado === "cura";
  let texto = null, corTexto = "#ffffff";
  if (comImpacto && d.bruto > 0 && typeof d.dano === "number") texto = d.dano > 0 ? `-${d.dano}` : "0";
  else if (comImpacto && d.cura > 0) { texto = `+${d.cura}`; corTexto = COR_CURA; }
  if (texto && d.crit && corTexto === "#ffffff") corTexto = "#ffd54a";
  animacoesAtivas++;
  try {
    await tocar(ef.viagem(c));
    if (comImpacto) {
      const todas = [tocar(ef.impacto(c))];
      if (texto) todas.push(mostrarNumero(c, texto, corTexto, !!d.crit));
      await Promise.all(todas);
    }
  } finally {
    animacoesAtivas--;
  }
}

// Calcula, sem falar com o mapa, os itens da barra, a assinatura (para saber se mudou) e os dados de alvo.
function montarBarra(e, item, dpi) {
    const ehImagem = item.type === "IMAGE";
    const g = (ehImagem && item.grid) || { dpi, offset: { x: 0, y: 0 } };
    const f = dpi / (g.dpi || dpi);
    const largura = (ehImagem ? item.image.width : dpi) * f * Math.abs(item.scale.x);
    const altura = (ehImagem ? item.image.height : dpi) * f * Math.abs(item.scale.y);
    const esquerda = item.position.x - ((g.offset && g.offset.x) || 0) * f * item.scale.x;
    const topo = item.position.y - ((g.offset && g.offset.y) || 0) * f * item.scale.y;

    const meta = { [UI_KEY]: { charId: e.id } };
    const baseZ = Date.now();
    let ordem = 0;
    // "jogador": barra normal. "gm": só o mestre vê (nunca vira visível sozinha).
    // "publico": só a barra, sem números, e acompanha a visibilidade do token.
    let variante = "jogador";
    const comum = (b) => {
      b.layer("ATTACHMENT").attachedTo(item.id).locked(true).disableHit(true).metadata(meta);
      if (variante === "gm") {
        b.disableAttachmentBehavior(["ROTATION", "SCALE", "VISIBLE"]).visible(false);
      } else if (variante === "publico") {
        b.disableAttachmentBehavior(["ROTATION", "SCALE"]).visible(item.visible !== false);
      } else {
        b.disableAttachmentBehavior(["ROTATION", "SCALE"]);
      }
      // Ordem de empilhamento explícita: o que é criado depois fica na frente.
      if (typeof b.disableAutoZIndex === "function") b.disableAutoZIndex(true);
      if (typeof b.zIndex === "function") b.zIndex(baseZ + ordem++);
      return b;
    };

    const retangulo = (x, y, w, h, cor, contorno, opacidade = 1) => {
      const b = buildShape().shapeType("RECTANGLE").width(w).height(h).position({ x, y })
        .fillColor(cor).fillOpacity(opacidade);
      if (contorno) b.strokeColor("#000000").strokeOpacity(1).strokeWidth(contorno);
      else b.strokeWidth(0).strokeOpacity(0);
      return comum(b).build();
    };

    const texto = (x, y, w, h, conteudo, tamanho) =>
      comum(buildText().textType("PLAIN").plainText(conteudo).width(w).height(h)
        .position({ x, y }).fontSize(tamanho).fontWeight(700).lineHeight(1)
        .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0)
        .fillColor("#ffffff").fillOpacity(1).strokeWidth(0)).build();

    const altBarra = Math.max(dpi * 0.17, 14);
    const yBarra = topo - altBarra - 3;
    const razao = e.hpMax > 0 ? Math.max(0, Math.min(1, e.hp / e.hpMax)) : 0;
    const thp = Math.max(0, Math.floor(Number(e.thp) || 0));
    const razaoTemp = e.hpMax > 0 ? Math.min(1, thp / e.hpMax) : 0;
    const corVida = razao > 0.5 ? "#2e8b45" : razao > 0.25 ? "#b8860b" : "#b83a33";
    const larguraCheia = largura * razao;
    const s = Math.max(Math.min(largura, altura) * 0.24, 16);
    const xs = esquerda + largura - s - s * 0.05;
    const ys = topo + s * 0.05;
    const novos = [];

    // Parte cheia e parte vazia ficam lado a lado, a moldura vem depois e o texto por último.
    const barra = (comTexto) => {
      if (razao < 1) {
        novos.push(retangulo(esquerda + larguraCheia, yBarra, largura - larguraCheia, altBarra, "#1d1d27", 0));
      }
      if (razao > 0) novos.push(retangulo(esquerda, yBarra, larguraCheia, altBarra, corVida, 0));
      // Vida temporária: faixa azul por cima da vida, proporcional à vida máxima.
      if (razaoTemp > 0) novos.push(retangulo(esquerda, yBarra, largura * razaoTemp, altBarra, "#3b82f6", 0));
      novos.push(retangulo(esquerda, yBarra, largura, altBarra, "#000000", 2, 0));
      if (comTexto) novos.push(texto(esquerda, yBarra, largura, altBarra, `${e.hp}/${e.hpMax}${thp > 0 ? ` +${thp}` : ""}`, altBarra * 0.6));
    };
    const escudo = () => {
      novos.push(
        comum(buildPath().commands(comandosEscudo(s)).position({ x: xs, y: ys })
          .fillColor("#2f5fa8").fillOpacity(1)
          .strokeColor("#cdd9f0").strokeOpacity(1).strokeWidth(Math.max(s * 0.05, 1.5))).build()
      );
      novos.push(texto(xs, ys + s * 0.1, s, s * 0.72, String(e.ac), s * 0.46));
    };

    if (e.tipo === "monstro") {
      // Jogadores só veem a barra (sem números) se o mestre liberou; vida e CA em números são só do mestre.
      if (e.revelarVida) { variante = "publico"; barra(false); }
      variante = "gm"; barra(true); escudo();
    } else {
      variante = "jogador"; barra(true); escudo();
    }

    // Ícones das condições no canto superior esquerdo do token (no tamanho do escudo de CA).
    // Vão para a direita e, quando acaba a largura, para a linha de baixo, sempre dentro do token.
    // Seguem a visibilidade do token e valem para todos verem. Imunidade a Crítico e Mestre de Armadura Pesada não têm ícone.
    const condVisiveis = Object.keys(ICONES_COND).filter((k) => Array.isArray(e.cond) && e.cond.includes(k));
    if (condVisiveis.length) {
      variante = "publico";
      const folga = Math.max(s * 0.08, 2), margem = s * 0.05, passo = s + folga;
      const colsTopo = Math.max(1, Math.floor((largura - margem - s * 1.1 - folga + folga) / passo));
      const colsCheia = Math.max(1, Math.floor((largura - margem * 2 + folga) / passo));
      const linhasMax = Math.max(1, Math.floor((altura - margem + folga) / passo));
      let linha = 0, coluna = 0;
      for (const k of condVisiveis) {
        if (coluna >= (linha === 0 ? colsTopo : colsCheia)) { linha++; coluna = 0; }
        if (linha >= linhasMax) break;
        const [glifo, cor] = ICONES_COND[k];
        const x = esquerda + margem + coluna * passo, y = topo + margem + linha * passo;
        novos.push(comum(buildPath().commands(comandosCirculo(s)).position({ x, y })
          .fillColor("#1d1d27").fillOpacity(0.92)
          .strokeColor(cor).strokeOpacity(1).strokeWidth(Math.max(s * 0.07, 1.5))).build());
        novos.push(texto(x, y, s, s, glifo, s * 0.56));
        coluna++;
      }
    }

    const assinatura = JSON.stringify(["thp-cheia", condVisiveis.join(","), item.id, e.hp, e.hpMax, thp, e.ac, e.tipo, !!e.revelarVida,
      largura, altura, dpi, g.offset, item.scale, item.visible !== false]);
    for (const n of novos) n.metadata = { [UI_KEY]: { charId: e.id, sig: assinatura } };
    // Publica a CA no token, para que atacantes (de qualquer cliente) possam compará-la.
    const alvo = { tipo: e.tipo, ac: e.ac, resist: listaTipos(e.resist), imune: listaTipos(e.imune), cond: e.cond || [], prof: e.prof == null ? 2 : Math.max(0, Math.floor(Number(e.prof) || 0)) };
    return { novos, assinatura, alvo };
}

async function desenharBarra(e, alto) {
  if (!e.tokenId) return;
  try {
    const [item] = await OBR.scene.items.getItems([e.tokenId]);
    if (!item) { if (alto) avisar("O token vinculado não está nesta cena."); return; }
    const dpi = await OBR.scene.grid.getDpi();
    const { novos, assinatura, alvo } = montarBarra(e, item, dpi);
    // Só redesenha se algo visível mudou: evita apagar e recriar itens à toa (pesa para a sala toda).
    const antigos = await OBR.scene.items.getItems((i) => i.metadata[UI_KEY] && i.metadata[UI_KEY].charId === e.id);
    const igual = antigos.length === novos.length && antigos.every((i) => i.metadata[UI_KEY].sig === assinatura);
    if (!igual) {
      if (antigos.length) await OBR.scene.items.deleteItems(antigos.map((i) => i.id));
      // Tudo numa chamada só; a ordem de empilhamento já vem do zIndex.
      await OBR.scene.items.addItems(novos);
    }
    if (JSON.stringify(item.metadata[ALVO_KEY]) !== JSON.stringify(alvo)) try {
      await OBR.scene.items.updateItems([e.tokenId], (its) => {
        if (its[0]) its[0].metadata[ALVO_KEY] = alvo;
      });
    } catch (erro2) { /* sem permissão neste token */ }
  } catch (erro) {
    if (alto) avisar("Não consegui atualizar o token: " + (erro.message || erro));
  }
}

// Todas as atualizações entram numa fila, uma de cada vez, para não se misturarem.
let filaSync = Promise.resolve();
export function sincronizarEntidade(e, alto) {
  filaSync = filaSync.then(() => desenharBarra(e, alto)).catch(() => {});
  return filaSync;
}
export const entidadeToken = (c) => ({ id: c.id, tokenId: c.tokenId, hp: c.hp, hpMax: c.hpMax, thp: c.thp, resist: c.resist, imune: c.imune, cond: c.cond, prof: c.prof, ac: c.ac, tipo: "jogador" });
export const entidadeMonstro = (m) => ({ id: m.iid, tokenId: m.tokenId, hp: m.hp, hpMax: m.hpMax, thp: m.thp, resist: m.resist, imune: m.imune, cond: m.cond, prof: m.prof, ac: m.ac, tipo: "monstro", revelarVida: m.revelarVida });
export const sincronizarToken = (c, alto) => sincronizarEntidade(entidadeToken(c), alto);
export const sincronizarMonstro = (m, alto) => sincronizarEntidade(entidadeMonstro(m), alto);

// Sincroniza várias de uma vez (ao abrir a extensão): poucas consultas ao mapa, em vez de umas quatro por token.
export function sincronizarTodos(lista) {
  const es = lista.filter((e) => e.tokenId);
  if (!es.length) return filaSync;
  filaSync = filaSync.then(async () => {
    const itens = await OBR.scene.items.getItems(es.map((e) => e.tokenId));
    const porId = new Map(itens.map((i) => [i.id, i]));
    const dpi = await OBR.scene.grid.getDpi();
    const porChar = new Map();
    for (const b of await OBR.scene.items.getItems((i) => i.metadata[UI_KEY])) {
      const k = b.metadata[UI_KEY].charId;
      if (!porChar.has(k)) porChar.set(k, []);
      porChar.get(k).push(b);
    }
    const apagar = [], adicionar = [], alvos = new Map();
    for (const e of es) {
      const item = porId.get(e.tokenId);
      if (!item) continue;
      const { novos, assinatura, alvo } = montarBarra(e, item, dpi);
      const antigos = porChar.get(e.id) || [];
      if (!(antigos.length === novos.length && antigos.every((i) => i.metadata[UI_KEY].sig === assinatura))) {
        apagar.push(...antigos.map((i) => i.id));
        adicionar.push(...novos);
      }
      if (JSON.stringify(item.metadata[ALVO_KEY]) !== JSON.stringify(alvo)) alvos.set(item.id, alvo);
    }
    if (apagar.length) await OBR.scene.items.deleteItems(apagar);
    if (adicionar.length) await OBR.scene.items.addItems(adicionar);
    if (alvos.size) {
      try {
        await OBR.scene.items.updateItems([...alvos.keys()], (its) => { for (const it of its) it.metadata[ALVO_KEY] = alvos.get(it.id); });
      } catch (erro) { /* sem permissão em algum token */ }
    }
  }).catch(() => {});
  return filaSync;
}

export async function removerAlvo(tokenId) {
  if (!tokenId) return;
  try {
    await OBR.scene.items.updateItems([tokenId], (its) => { if (its[0]) delete its[0].metadata[ALVO_KEY]; });
  } catch (e) { /* token já não existe */ }
}

// Guarda, por rolagem, quanto de vida e de vida temporária cada ataque tirou (neste navegador,
// que é o do dono da ficha), para que o dano possa ser desfeito depois.
const chaveDesfazer = (sala) => "fichas-dnd:desfazer:" + sala;
function lerDesfazer(sala) {
  try { return JSON.parse(localStorage.getItem(chaveDesfazer(sala)) || "{}") || {}; } catch (e) { return {}; }
}
function gravarDesfazer(sala, mapa) {
  const ids = Object.keys(mapa);
  for (const id of ids.slice(0, Math.max(0, ids.length - 150))) delete mapa[id]; // guarda só os últimos
  try { localStorage.setItem(chaveDesfazer(sala), JSON.stringify(mapa)); } catch (e) { /* sem espaço */ }
}
function registrarDesfazer(sala, rollId, reg) {
  if (!rollId || (reg.hp === 0 && reg.thp === 0)) return;
  const mapa = lerDesfazer(sala);
  mapa[rollId] = reg;
  gravarDesfazer(sala, mapa);
}

// Desconta dano da ficha que estiver ligada ao token. Só o dono da ficha a tem guardada
// no navegador: o jogador, para o personagem dele; o mestre, para os monstros em combate.
// "partes" ([{ type, total }]) permite aplicar resistências e imunidades; sem ela vale o total cheio.
// "rollId" liga o dano à rolagem, para poder desfazê-lo.
export function aplicarDano(tokenId, total, salaId, partes, rollId) {
  const temPartes = Array.isArray(partes) && partes.length > 0;
  const calcular = (e) => temPartes ? danoEfetivo(partes, e.resist, e.imune, reducaoArmadura(e)) : total;
  try {
    const lista = JSON.parse(localStorage.getItem(STORE) || "[]");
    const c = lista.find((x) => x.tokenId === tokenId);
    if (c) {
      const antes = { hp: c.hp, thp: Math.max(0, Number(c.thp) || 0) };
      descontarDano(c, calcular(c));
      c.hp = Math.min(c.hpMax, c.hp);
      localStorage.setItem(STORE, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "p", id: c.id, tokenId, nome: c.name, hp: antes.hp - c.hp, thp: antes.thp - (Number(c.thp) || 0) });
      sincronizarToken(c, false);
    }
  } catch (e) { /* sem fichas neste navegador */ }
  try {
    const chave = "fichas-dnd:combate:" + salaId;
    const lista = JSON.parse(localStorage.getItem(chave) || "[]");
    const m = lista.find((x) => x.tokenId === tokenId);
    if (m) {
      const antes = { hp: m.hp, thp: Math.max(0, Number(m.thp) || 0) };
      descontarDano(m, calcular(m));
      m.hp = Math.min(m.hpMax, m.hp);
      localStorage.setItem(chave, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "m", id: m.iid, tokenId, nome: m.name, hp: antes.hp - m.hp, thp: antes.thp - (Number(m.thp) || 0) });
      sincronizarMonstro(m, false);
    }
  } catch (e) { /* sem monstros neste navegador */ }
}

// Devolve ao alvo o que aquele ataque tirou. Só funciona no navegador que aplicou o dano (o dono
// da ficha ou o mestre, no caso de monstros). Devolve { nome, hp, thp } ou null se não houver nada a desfazer.
export function desfazerDano(tokenId, rollId, salaId) {
  const mapa = lerDesfazer(salaId);
  const reg = mapa[rollId];
  if (!reg || reg.desfeito || reg.tokenId !== tokenId) return null;
  try {
    if (reg.tipo === "p") {
      const lista = JSON.parse(localStorage.getItem(STORE) || "[]");
      const c = lista.find((x) => x.id === reg.id);
      if (!c) return null;
      c.thp = Math.max(0, Number(c.thp) || 0) + reg.thp;
      c.hp = Math.min(c.hpMax, c.hp + reg.hp);
      localStorage.setItem(STORE, JSON.stringify(lista));
      sincronizarToken(c, false);
    } else {
      const chave = "fichas-dnd:combate:" + salaId;
      const lista = JSON.parse(localStorage.getItem(chave) || "[]");
      const m = lista.find((x) => x.iid === reg.id);
      if (!m) return null;
      m.thp = Math.max(0, Number(m.thp) || 0) + reg.thp;
      m.hp = Math.min(m.hpMax, m.hp + reg.hp);
      localStorage.setItem(chave, JSON.stringify(lista));
      sincronizarMonstro(m, false);
    }
  } catch (e) { return null; }
  reg.desfeito = true;
  gravarDesfazer(salaId, mapa);
  return { nome: reg.nome, hp: reg.hp, thp: reg.thp };
}

// Indicador de quem é a vez na iniciativa: uma seta amarela acima do token.
export const MARCA_KEY = "fichas-dnd/marca";
let filaMarca = Promise.resolve();

async function desenharMarca(tokenId) {
  try {
    const antigos = await OBR.scene.items.getItems((i) => i.metadata[MARCA_KEY] !== undefined);
    const apagarAntigos = () => antigos.length
      ? OBR.scene.items.deleteItems(antigos.map((i) => i.id)) : Promise.resolve();
    if (!tokenId) { await apagarAntigos(); return; }
    // Já está no token certo: não mexe em nada.
    if (antigos.length === 1 && antigos[0].metadata[MARCA_KEY].tokenId === tokenId) return;

    const [item] = await OBR.scene.items.getItems([tokenId]);
    if (!item) { await apagarAntigos(); return; }

    const dpi = await OBR.scene.grid.getDpi();
    const ehImagem = item.type === "IMAGE";
    const g = (ehImagem && item.grid) || { dpi, offset: { x: 0, y: 0 } };
    const f = dpi / (g.dpi || dpi);
    const largura = (ehImagem ? item.image.width : dpi) * f * Math.abs(item.scale.x);
    const altura = (ehImagem ? item.image.height : dpi) * f * Math.abs(item.scale.y);
    const esquerda = item.position.x - ((g.offset && g.offset.x) || 0) * f * item.scale.x;
    const topo = item.position.y - ((g.offset && g.offset.y) || 0) * f * item.scale.y;

    const altBarra = Math.max(dpi * 0.17, 14);
    const m = Math.max(Math.min(largura, altura) * 0.22, 18);
    // Acompanha a visibilidade do token: em token invisível, só o mestre vê a seta.
    const seta = buildPath()
      .commands([[PC.MOVE, 0, 0], [PC.LINE, m * 1.6, 0], [PC.LINE, m * 0.8, m], [PC.CLOSE]])
      .position({ x: esquerda + largura / 2 - m * 0.8, y: topo - altBarra - 3 - m - 4 })
      .fillColor("#f2c230").fillOpacity(1).strokeColor("#000000").strokeOpacity(1).strokeWidth(2)
      .layer("ATTACHMENT").attachedTo(item.id).locked(true).disableHit(true)
      .disableAttachmentBehavior(["ROTATION", "SCALE"]).visible(item.visible !== false)
      .metadata({ [MARCA_KEY]: { tokenId } }).build();

    // Primeiro entra a nova, depois sai a antiga: nunca fica um instante sem seta.
    await OBR.scene.items.addItems([seta]);
    await apagarAntigos();
  } catch (e) { /* cena fechada ou token sumiu */ }
}

export function marcarTurno(tokenId) {
  filaMarca = filaMarca.then(() => desenharMarca(tokenId)).catch(() => {});
  return filaMarca;
}

// Cura de ataque direcionado: soma à vida do alvo (sem passar do máximo) e guarda o registro para desfazer.
export function curarAlvo(tokenId, total, salaId, rollId) {
  const curar = (e) => { const antes = e.hp; e.hp = Math.min(e.hpMax, e.hp + total); return antes - e.hp; };
  try {
    const lista = JSON.parse(localStorage.getItem(STORE) || "[]");
    const c = lista.find((x) => x.tokenId === tokenId);
    if (c) {
      const hp = curar(c);
      localStorage.setItem(STORE, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "p", id: c.id, tokenId, nome: c.name, hp, thp: 0 });
      sincronizarToken(c, false);
    }
  } catch (e) { /* sem fichas neste navegador */ }
  try {
    const chave = "fichas-dnd:combate:" + salaId;
    const lista = JSON.parse(localStorage.getItem(chave) || "[]");
    const m = lista.find((x) => x.tokenId === tokenId);
    if (m) {
      const hp = curar(m);
      localStorage.setItem(chave, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "m", id: m.iid, tokenId, nome: m.name, hp, thp: 0 });
      sincronizarMonstro(m, false);
    }
  } catch (e) { /* sem monstros neste navegador */ }
}
