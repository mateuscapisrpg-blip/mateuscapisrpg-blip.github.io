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
  "ácido": "#7ee81a", "contundente": "#e0a458", "cortante": "#f1f5f9", "elétrico": "#ffe600",
  "energético": "#ff2bd6", "frio": "#22c8ff", "fogo": "#ff5a00", "necrótico": "#a21cff",
  "perfurante": "#b4c0d0", "psíquico": "#ff3fa4", "radiante": "#ffd60a", "trovejante": "#4d6bff", "venenoso": "#2ecc40"
};
export const COR_CURA = "#22e06b";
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
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    const e = c.e(k), P = c.pos(e), op = c.fade(k), U = c.U, tras = Math.atan2(-c.uy, -c.ux);
    // Línguas de fogo apontando para trás, tremendo a cada quadro.
    const linguas = (esc, qtd) => juntar(...Array.from({ length: qtd }, (_, i) => {
      const a = tras + (i - (qtd - 1) / 2) * 0.42 + rnd(-0.12, 0.12), L = U * esc * rnd(0.8, 1.2);
      return poli([polar(P, a + 1.5708, U * esc * 0.3), polar(P, a, L), polar(P, a - 1.5708, U * esc * 0.3)], true);
    }));
    const brasas = juntar(...Array.from({ length: 5 }, () => { const Q = atras(c, e, rnd(1, 5), 0.05); return circ(Q.x + rnd(-1, 1) * U * 0.12, Q.y + rnd(-1, 1) * U * 0.12, U * rnd(0.015, 0.035)); }));
    return [
      { c: linguas(0.6, 5), f: "#e63900", fo: op },
      { c: linguas(0.38, 4), f: "#ff9a00", fo: op },
      { c: circ(P.x, P.y, U * 0.12), f: "#ffe27a", fo: op },
      { c: brasas, f: "#ffb000", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const brasas = Array.from({ length: 12 }, () => ({ a: rnd(0, 6.283), v: rnd(0.4, 1.1) * U, r: rnd(0.03, 0.06) * U }));
    return { dur: 620, n: 4, quadro: (k) => {
      const alt = U * (0.25 + 0.4 * Math.sin(Math.PI * Math.min(1, k * 1.1)));
      const chamas = juntar(...[-2, -1, 0, 1, 2].map((i) => {
        const x = P.x + i * U * 0.14, H = alt * (1 - Math.abs(i) * 0.15) * rnd(0.85, 1.15), w = U * 0.1;
        return poli([{ x: x - w, y: P.y + U * 0.08 }, { x, y: P.y - H }, { x: x + w, y: P.y + U * 0.08 }], true);
      }));
      return [
        { c: circ(P.x, P.y, U * (0.12 + 0.4 * sai(k))), f: "#ffd27a", fo: 0.8 * (1 - k) },
        { c: chamas, f: "#ff5a00", fo: 1 - k * k * 0.9 },
        anel(c, P, U * (0.15 + 0.6 * sai(k)), "#ff7a00", k, Math.max(U * 0.05, 2.5)),
        { c: juntar(...brasas.map((b) => circ(P.x + Math.cos(b.a) * b.v * sai(k), P.y + Math.sin(b.a) * b.v * sai(k) + U * 0.45 * k * k, b.r * (1 - k * 0.7)))), f: "#ffb000", fo: 1 - k * 0.85 }
      ];
    } };
  }
};

EFEITOS["frio"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    // Três lascas de gelo em leque que convergem no alvo.
    const e = c.e(k), U = c.U, op = c.fade(k);
    const centros = [-1, 0, 1].map((i) => {
      const Q = c.pos(e), off = i * U * 0.4 * (1 - e) + Math.sin(k * 12 + i) * U * 0.02;
      return { x: Q.x + c.nx * off, y: Q.y + c.ny * off };
    });
    const cristal = (Q) => poli([
      { x: Q.x + c.ux * U * 0.32, y: Q.y + c.uy * U * 0.32 }, { x: Q.x + c.nx * U * 0.09, y: Q.y + c.ny * U * 0.09 },
      { x: Q.x - c.ux * U * 0.2, y: Q.y - c.uy * U * 0.2 }, { x: Q.x - c.nx * U * 0.09, y: Q.y - c.ny * U * 0.09 }], true);
    const rastros = juntar(...centros.map((Q) => linha({ x: Q.x - c.ux * U * 0.2, y: Q.y - c.uy * U * 0.2 }, { x: Q.x - c.ux * U * 0.8, y: Q.y - c.uy * U * 0.8 })));
    const brilhos = juntar(...centros.map((Q) => cruz(Q.x - c.ux * U * 0.45 + rnd(-1, 1) * U * 0.05, Q.y - c.uy * U * 0.45 + rnd(-1, 1) * U * 0.05, U * 0.045)));
    return [
      { c: rastros, s: "#bdeeff", so: 0.8 * op, sw: U * 0.045 },
      { c: juntar(...centros.map(cristal)), f: "#4cc9ff", fo: op },
      { c: brilhos, s: "#ffffff", so: op, sw: U * 0.022 }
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
        { c: circ(P.x, P.y, U * (0.1 + 0.3 * sai(k))), f: "#e6f7ff", fo: 0.7 * (1 - k) },
        { c: cacos, f: "#6fd8ff", fo: 1 - k, s: "#ffffff", so: 1 - k, sw: Math.max(U * 0.02, 1.5) },
        anel(c, P, U * (0.15 + 0.5 * sai(k)), "#22c8ff", k, Math.max(U * 0.05, 2.5))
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
      { c: linha(Q, P), s: c.cor, so: 0.5 * op, sw: c.U * 0.12 },
      { c: linha(Q, P), s: "#ffffff", so: op, sw: Math.max(c.U * 0.04, 2) }
    ];
  } }),
  impacto: (c) => {
    // Dois cortes cruzados no alvo.
    const U = c.U, P = c.p1, L = U * 1.15, base = Math.atan2(c.uy, c.ux);
    const golpe = (giro) => {
      const dir = { x: Math.cos(base + giro), y: Math.sin(base + giro) };
      const A = { x: P.x - dir.x * L / 2, y: P.y - dir.y * L / 2 }, B = { x: P.x + dir.x * L / 2, y: P.y + dir.y * L / 2 };
      const nx = -dir.y, ny = dir.x;
      const lamina = (ate, larg, desloc) => {
        ate = Math.max(0.03, ate);
        const esq = [], dir2 = [];
        for (let i = 0; i <= 12; i++) {
          const t = (i / 12) * ate, bul = U * 0.22 * Math.sin(Math.PI * t) + desloc;
          const b = { x: lerp(A.x, B.x, t) + nx * bul, y: lerp(A.y, B.y, t) + ny * bul };
          const w = larg * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.05));
          esq.push({ x: b.x + nx * w, y: b.y + ny * w }); dir2.push({ x: b.x - nx * w, y: b.y - ny * w });
        }
        return poli(esq.concat(dir2.reverse()), true);
      };
      return { dir, B, lamina };
    };
    const g1 = golpe(1.1), g2 = golpe(-1.1);
    return { dur: 560, n: 5, quadro: (k) => {
      const p1 = Math.min(1, k / 0.32), p2 = Math.min(1, Math.max(0, (k - 0.22) / 0.32)), op = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      const fagulhas = juntar(...Array.from({ length: 6 }, (_, i) => { const a = Math.atan2(g1.dir.y, g1.dir.x) + rnd(-0.7, 0.7) + (i % 2 ? Math.PI : 0); return linha(polar(g1.B, a, U * 0.05), polar(g1.B, a, U * (0.1 + 0.3 * sai(k)))); }));
      return [
        { c: g1.lamina(p1, U * 0.08, 0), f: "#ffffff", fo: op },
        { c: g1.lamina(Math.max(0.03, p1 - 0.1), U * 0.035, U * 0.08), f: c.cor, fo: op },
        p2 > 0 ? { c: g2.lamina(p2, U * 0.08, 0), f: "#ffffff", fo: op } : null,
        p2 > 0 ? { c: g2.lamina(Math.max(0.03, p2 - 0.1), U * 0.035, U * 0.08), f: c.cor, fo: op } : null,
        { c: fagulhas, s: "#ffffff", so: op * (k > 0.3 ? 1 : 0), sw: Math.max(U * 0.025, 2) }
      ];
    } };
  }
};

EFEITOS["perfurante"] = {
  viagem: (c) => ({ dur: Math.min(c.dur, 400), n: 4, quadro: (k) => {
    // Flecha com ponta e penas.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const T = { x: P.x - c.ux * U * 0.75, y: P.y - c.uy * U * 0.75 };
    const em = (base, af, la) => ({ x: base.x + c.ux * af + c.nx * la, y: base.y + c.uy * af + c.ny * la });
    const ponta = poli([em(P, U * 0.16, 0), em(P, -U * 0.04, U * 0.09), em(P, -U * 0.04, -U * 0.09)], true);
    const penas = juntar(poli([T, em(T, U * 0.2, U * 0.1), em(T, U * 0.2, 0)], true), poli([T, em(T, U * 0.2, -U * 0.1), em(T, U * 0.2, 0)], true));
    return [
      { c: linha(T, P), s: c.cor, so: 0.35 * op, sw: U * 0.14 },
      { c: linha(T, P), s: "#f1f5f9", so: op, sw: Math.max(U * 0.04, 2) },
      { c: ponta, f: "#ffffff", fo: op },
      { c: penas, f: c.cor, fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 400, n: 3, quadro: (k) => {
      const raias = juntar(...Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3 + 0.3; return linha(polar(P, a, U * 0.05), polar(P, a, U * (0.12 + 0.4 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.08 + 0.14 * sai(k))), f: "#ffffff", fo: 0.9 * (1 - k) },
        { c: raias, s: claro(c.cor, 0.3), so: 1 - k, sw: Math.max(U * 0.045, 2.5) },
        anel(c, P, U * (0.1 + 0.3 * sai(k)), c.cor, k, Math.max(U * 0.04, 2))
      ];
    } };
  }
};

EFEITOS["contundente"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    // Martelo girando até o alvo.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k), ang = k * 16;
    const caixa = (x0, y0, x1, y1) => poli([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => ({ x: P.x + x * Math.cos(ang) - y * Math.sin(ang), y: P.y + x * Math.sin(ang) + y * Math.cos(ang) })), true);
    const poeira = juntar(...[1, 2, 3].map((j) => { const Q = atras(c, e, j, 0.06); return circ(Q.x + rnd(-1, 1) * U * 0.06, Q.y + rnd(-1, 1) * U * 0.06, U * (0.05 + j * 0.015)); }));
    return [
      { c: caixa(-U * 0.3, -U * 0.04, U * 0.28, U * 0.04), f: "#8a5a2b", fo: op },
      { c: caixa(U * 0.16, -U * 0.15, U * 0.4, U * 0.15), f: "#b9c3d3", fo: op },
      { c: poeira, f: c.cor, fo: 0.6 * op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const poeira = Array.from({ length: 7 }, (_, i) => ({ a: (i * 6.283) / 7 + rnd(-0.3, 0.3), v: rnd(0.35, 0.75) * U, r: rnd(0.06, 0.1) * U }));
    const rachaduras = Array.from({ length: 7 }, (_, i) => ({ a: (i * 6.283) / 7 + rnd(-0.25, 0.25), j: Array.from({ length: 6 }, () => rnd(-1, 1)) }));
    return { dur: 660, n: 5, quadro: (k) => {
      const k2 = Math.max(0, (k - 0.15) / 0.85), comp = U * (0.2 + 0.65 * sai(k));
      const cracks = juntar(...rachaduras.map((r) => poli(r.j.map((jj, i) => {
        const t = i / 5, B = polar(P, r.a, comp * t);
        return { x: B.x + Math.cos(r.a + 1.5708) * jj * U * 0.05, y: B.y + Math.sin(r.a + 1.5708) * jj * U * 0.05 };
      }), false)));
      return [
        { c: circ(P.x, P.y, U * (0.12 + 0.3 * sai(k))), f: "#ffffff", fo: 0.8 * (1 - k) },
        anel(c, P, U * (0.12 + 0.7 * sai(k)), c.cor, k, Math.max(U * 0.08, 3.5)),
        anel(c, P, U * (0.12 + 0.7 * sai(k2)), "#ffffff", k2, Math.max(U * 0.04, 2)),
        { c: cracks, s: "#3b2a1a", so: 1 - k * k, sw: Math.max(U * 0.035, 2.5) },
        { c: juntar(...poeira.map((p) => circ(P.x + Math.cos(p.a) * p.v * sai(k), P.y + Math.sin(p.a) * p.v * sai(k), p.r * (1 + k)))), f: c.cor, fo: 0.7 * (1 - k) }
      ];
    } };
  }
};

EFEITOS["necrótico"] = {
  viagem: (c) => ({ dur: c.dur, n: 4, quadro: (k) => {
    // Tentáculo sombrio que serpenteia do atacante até o alvo.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k), N = 22;
    const fita = (amp, fase) => poli(Array.from({ length: N + 1 }, (_, i) => {
      const t = i / N, B = { x: lerp(c.p0.x, P.x, t), y: lerp(c.p0.y, P.y, t) };
      const off = Math.sin(t * 10 - k * 22 + fase) * U * amp * Math.sin(Math.PI * t);
      return { x: B.x + c.nx * off, y: B.y + c.ny * off };
    }), false);
    const olhos = juntar(circ(P.x + c.nx * U * 0.04 + c.ux * U * 0.02, P.y + c.ny * U * 0.04 + c.uy * U * 0.02, U * 0.025), circ(P.x - c.nx * U * 0.04 + c.ux * U * 0.02, P.y - c.ny * U * 0.04 + c.uy * U * 0.02, U * 0.025));
    return [
      { c: fita(0.13, 0), s: escuro(c.cor, 0.55), so: op, sw: U * 0.11 },
      { c: fita(0.13, 0), s: c.cor, so: op, sw: U * 0.045 },
      { c: circ(P.x, P.y, U * 0.12), f: escuro(c.cor, 0.75), fo: op },
      { c: olhos, f: "#e9d5ff", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const nuvens = Array.from({ length: 8 }, () => ({ a: rnd(0, 6.283), v: rnd(0.15, 0.5) * U, r: rnd(0.08, 0.14) * U }));
    return { dur: 760, n: 3, quadro: (k) => {
      const espiral = poli(Array.from({ length: 24 }, (_, i) => { const t = i / 23; return polar(P, t * 12 + k * 6, U * (0.1 + 0.45 * t * sai(k))); }), false);
      return [
        { c: juntar(...nuvens.map((n) => circ(P.x + Math.cos(n.a) * n.v * sai(k), P.y + Math.sin(n.a) * n.v * sai(k) - U * 0.5 * k, n.r * (1 + k * 1.2)))), f: escuro(c.cor, 0.4), fo: 0.65 * (1 - k) },
        { c: espiral, s: c.cor, so: 1 - k, sw: Math.max(U * 0.045, 2.5) },
        anel(c, P, U * (0.15 + 0.5 * sai(k)), claro(c.cor, 0.3), k, Math.max(U * 0.045, 2.5))
      ];
    } };
  }
};

EFEITOS["psíquico"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    // Espiral dupla girando enquanto avança.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const espiral = (fase) => poli(Array.from({ length: 28 }, (_, i) => { const t = i / 27; return polar(P, fase + t * 7 + k * 16, U * (0.04 + 0.27 * t)); }), false);
    return [
      { c: espiral(0), s: c.cor, so: op, sw: U * 0.055 },
      { c: espiral(Math.PI), s: claro(c.cor, 0.45), so: op, sw: U * 0.045 },
      { c: circ(P.x, P.y, U * (0.07 + 0.02 * Math.sin(k * 30))), f: "#ffffff", fo: op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 700, n: 4, quadro: (k) => {
      const ks = [k, Math.max(0, (k - 0.18) / 0.82), Math.max(0, (k - 0.36) / 0.64)];
      return [{ c: circ(P.x, P.y, U * 0.5 * sai(k)), f: c.cor, fo: 0.35 * (1 - k) }]
        .concat(ks.map((kk) => anel(c, P, U * (0.1 + 0.8 * sai(kk)), kk > 0 ? c.cor : null, kk, Math.max(U * 0.06, 3)))).map((d, i) => (i && ks[i - 1] <= 0 ? null : d));
    } };
  }
};

EFEITOS["radiante"] = {
  viagem: (c) => ({ dur: 420, n: 4, quadro: (k) => {
    // Raio de luz que atravessa do atacante até o alvo.
    const U = c.U, env = k < 0.15 ? k / 0.15 : k > 0.7 ? (1 - k) / 0.3 : 1, L = linha(c.p0, c.pf);
    const brilhos = juntar(...Array.from({ length: 6 }, () => { const t = Math.random(), Q = c.pos(t); return cruz(Q.x + rnd(-1, 1) * U * 0.15, Q.y + rnd(-1, 1) * U * 0.15, U * rnd(0.04, 0.09)); }));
    return [
      { c: L, s: claro(c.cor, 0.35), so: 0.45 * env, sw: U * (0.2 + 0.05 * Math.sin(k * 40)) },
      { c: L, s: c.cor, so: 0.95 * env, sw: U * 0.09 },
      { c: L, s: "#ffffff", so: env, sw: Math.max(U * 0.035, 2) },
      { c: brilhos, s: "#ffffff", so: env, sw: Math.max(U * 0.025, 2) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 620, n: 4, quadro: (k) => {
      const H = U * 3 * sai(Math.min(1, k * 2.5)), w = U * 0.32 * (1 - 0.5 * k);
      const raios = juntar(...Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6 + 0.2; return linha(polar(P, a, U * (0.1 + 0.2 * sai(k))), polar(P, a, U * (0.25 + 0.65 * sai(k)))); }));
      return [
        { c: poli([{ x: P.x - w, y: P.y - H }, { x: P.x + w, y: P.y - H }, { x: P.x + w, y: P.y + U * 0.05 }, { x: P.x - w, y: P.y + U * 0.05 }], true), f: claro(c.cor, 0.5), fo: 0.75 * (1 - k) },
        { c: circ(P.x, P.y, U * (0.12 + 0.35 * sai(k))), f: "#fff6cc", fo: 0.85 * (1 - k) },
        { c: raios, s: claro(c.cor, 0.2), so: 1 - k, sw: Math.max(U * 0.06 * (1 - k * 0.5), 2.5) },
        anel(c, P, U * (0.15 + 0.6 * sai(k)), "#ffffff", k, Math.max(U * 0.035, 2))
      ];
    } };
  }
};

EFEITOS["ácido"] = {
  viagem: (c) => ({ dur: Math.max(c.dur, 450), n: 3, quadro: (k) => {
    // Bola de ácido lançada em arco, pingando.
    const e = c.e(k), U = c.U, op = c.fade(k);
    const arco = (ee) => { const Q = c.pos(ee); return { x: Q.x, y: Q.y - Math.sin(Math.PI * ee) * U * 0.7 }; };
    const P = arco(e);
    const gotas = juntar(...[1, 2, 3].map((j) => { const Q = arco(Math.max(0, e - j * 0.06)); return circ(Q.x, Q.y + U * 0.05 * j, U * (0.055 - j * 0.01)); }));
    return [
      { c: circ(P.x, P.y, U * 0.25), f: c.cor, fo: 0.35 * op },
      { c: gotas, f: c.cor, fo: op },
      { c: circ(P.x, P.y, U * (0.13 + 0.015 * Math.sin(k * 40))), f: c.cor, fo: op, s: claro(c.cor, 0.5), so: op, sw: Math.max(U * 0.025, 2) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const gotas = Array.from({ length: 10 }, () => ({ a: rnd(0, 6.283), v: rnd(0.3, 0.8) * U, r: rnd(0.03, 0.06) * U }));
    const bolhas = Array.from({ length: 3 }, () => ({ x: rnd(-0.2, 0.2) * U, r: rnd(0.04, 0.07) * U }));
    return { dur: 700, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y + U * 0.1, U * (0.1 + 0.4 * sai(k))), f: c.cor, fo: 0.6 * (1 - k * k) },
      { c: juntar(...gotas.map((g) => circ(P.x + Math.cos(g.a) * g.v * sai(k), P.y + Math.sin(g.a) * g.v * sai(k) - U * 0.4 * (1 - k) * k + U * 0.5 * k * k, g.r * (1 - k * 0.5)))), f: claro(c.cor, 0.15), fo: 1 - k * 0.8 },
      { c: juntar(...bolhas.map((b) => circ(P.x + b.x, P.y - U * 0.45 * k, b.r))), s: claro(c.cor, 0.5), so: 1 - k, sw: Math.max(U * 0.025, 2) }
    ] };
  }
};

EFEITOS["venenoso"] = {
  viagem: (c) => ({ dur: c.dur, n: 3, quadro: (k) => {
    // Nuvem de gás que vai se espalhando atrás do projétil, como uma cobra de fumaça.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const nuvem = juntar(...Array.from({ length: 10 }, (_, i) => {
      const t = i / 9, B = { x: lerp(c.p0.x, P.x, t), y: lerp(c.p0.y, P.y, t) }, off = Math.sin(i * 1.7 + k * 10) * U * 0.09 * t;
      return circ(B.x + c.nx * off, B.y + c.ny * off, U * (0.05 + 0.11 * t));
    }));
    const bolhas = juntar(...[0, 1, 2].map((i) => circ(P.x + Math.cos(k * 9 + i * 2.1) * U * 0.2, P.y + Math.sin(k * 9 + i * 2.1) * U * 0.2, U * 0.045)));
    return [
      { c: nuvem, f: c.cor, fo: 0.55 * op },
      { c: circ(P.x, P.y, U * 0.15), f: claro(c.cor, 0.2), fo: op },
      { c: bolhas, s: claro(c.cor, 0.6), so: op, sw: Math.max(U * 0.025, 2) }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const bolhas = Array.from({ length: 9 }, () => ({ x: rnd(-0.35, 0.35) * U, y: rnd(-0.1, 0.25) * U, r: rnd(0.04, 0.09) * U, f: rnd(0, 6.28) }));
    return { dur: 780, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y, U * (0.15 + 0.45 * sai(k))), f: c.cor, fo: 0.45 * (1 - k) },
      { c: juntar(...bolhas.map((b) => circ(P.x + b.x + Math.sin(k * 8 + b.f) * U * 0.04, P.y + b.y - U * 0.65 * k, b.r * (1 - k * 0.5)))), s: claro(c.cor, 0.45), so: 1 - k, sw: Math.max(U * 0.025, 2), f: c.cor, fo: 0.4 * (1 - k) },
      anel(c, P, U * (0.15 + 0.4 * sai(k)), c.cor, k, Math.max(U * 0.045, 2.5))
    ] };
  }
};

EFEITOS["energético"] = {
  viagem: (c) => ({ dur: Math.max(c.dur, 420), n: 3, quadro: (k) => {
    // Três dardos de força em curvas diferentes (estilo mísseis mágicos).
    const e = c.e(k), U = c.U, op = c.fade(k);
    const pt = (ee, i) => { const Q = c.pos(ee), off = Math.sin(Math.PI * ee) * U * 0.38 * i; return { x: Q.x + c.nx * off, y: Q.y + c.ny * off }; };
    const ds = [-1, 0, 1].map((i, idx) => ({ i, ee: Math.max(0, Math.min(1, e * 1.3 - idx * 0.12)) })).filter((d) => d.ee > 0);
    return [
      { c: juntar(...ds.map((d) => linha(pt(Math.max(0, d.ee - 0.1), d.i), pt(d.ee, d.i)))), s: c.cor, so: op, sw: U * 0.06 },
      { c: juntar(...ds.map((d) => { const Q = pt(d.ee, d.i); return circ(Q.x, Q.y, U * 0.075); })), f: "#ffffff", fo: op },
      { c: juntar(...ds.map((d) => { const Q = pt(d.ee, d.i); return circ(Q.x, Q.y, U * 0.16); })), f: c.cor, fo: 0.45 * op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    return { dur: 580, n: 4, quadro: (k) => {
      const k2 = Math.max(0, (k - 0.2) / 0.8);
      const raias = juntar(...Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3; return linha(polar(P, a, U * (0.15 + 0.3 * sai(k))), polar(P, a, U * (0.25 + 0.55 * sai(k)))); }));
      return [
        { c: circ(P.x, P.y, U * (0.1 + 0.3 * sai(k))), f: "#ffffff", fo: 0.7 * (1 - k) },
        { c: hexagono(P, U * (0.15 + 0.6 * sai(k)), 0), s: c.cor, so: 1 - k, sw: Math.max(U * 0.06, 3) },
        { c: hexagono(P, U * (0.15 + 0.6 * sai(k2)), 0.3), s: claro(c.cor, 0.45), so: k2 > 0 ? 1 - k2 : 0, sw: Math.max(U * 0.04, 2) },
        { c: raias, s: claro(c.cor, 0.3), so: 1 - k, sw: Math.max(U * 0.04, 2) }
      ];
    } };
  }
};

EFEITOS["cura"] = {
  viagem: (c) => ({ dur: Math.max(c.dur, 450), n: 3, quadro: (k) => {
    // Fita de sinais de mais ondulando do curandeiro até o alvo.
    const e = c.e(k), P = c.pos(e), U = c.U, op = c.fade(k);
    const cruzes = juntar(...Array.from({ length: 8 }, (_, i) => {
      const t = Math.max(0, e - i * 0.07), B = c.pos(t), off = Math.sin(t * 14 + k * 6) * U * 0.14;
      return cruz(B.x + c.nx * off, B.y + c.ny * off, U * Math.max(0.03, 0.08 - 0.006 * i));
    }));
    return [
      { c: cruzes, s: c.cor, so: op, sw: U * 0.055 },
      { c: cruzes, s: "#ffffff", so: op, sw: U * 0.022 },
      { c: circ(P.x, P.y, U * 0.2), f: c.cor, fo: 0.4 * op }
    ];
  } }),
  impacto: (c) => {
    const U = c.U, P = c.p1;
    const cruzes = Array.from({ length: 7 }, () => ({ x: rnd(-0.4, 0.4) * U, y: rnd(0, 0.3) * U, r: rnd(0.06, 0.1) * U, d: rnd(0, 0.35) }));
    return { dur: 900, n: 3, quadro: (k) => [
      { c: circ(P.x, P.y, U * (0.2 + 0.25 * Math.sin(Math.PI * Math.min(1, k * 1.2)))), f: c.cor, fo: 0.45 * (1 - k) },
      anel(c, P, U * (0.15 + 0.55 * sai(k)), c.cor, k, Math.max(U * 0.05, 2.5)),
      { c: juntar(...cruzes.map((z) => { const kk = Math.max(0, Math.min(1, (k - z.d) / (1 - z.d))); return cruz(P.x + z.x, P.y + z.y - U * 0.7 * sai(kk), z.r * (kk > 0 ? 1 : 0)); })), s: claro(c.cor, 0.35), so: 1 - k * k, sw: Math.max(U * 0.05, 2.5) }
    ] };
  }
};

// ---------- Sons (Web Audio, gerados na hora; sem arquivos de áudio) ----------
// Só tocam no modo cinemático, junto com a animação. O volume (0 a 100) é escolhido em Configurações.
let ac = null, mestre = null, bufRuido = null;
export const volumeSom = () => {
  try { const v = parseInt(localStorage.getItem("fichas-dnd:vol"), 10); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 60; } catch (e) { return 60; }
};
// Devolve o contexto de áudio pronto, ou null se o navegador ainda estiver bloqueando o som.
async function audio() {
  try {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      mestre = ac.createGain();
      const comp = ac.createDynamicsCompressor();
      mestre.connect(comp); comp.connect(ac.destination);
    }
    if (ac.state === "suspended") await Promise.race([ac.resume().catch(() => {}), espera(200)]);
    const ok = ac.state === "running";
    try { localStorage.setItem("fichas-dnd:audio", ok ? "ok" : "bloqueado"); } catch (e) { /* sem armazenamento */ }
    if (!ok) return null;
    const v = volumeSom() / 100;
    mestre.gain.value = v * v;
    return ac;
  } catch (e) { return null; }
}
function bufferRuido(a) {
  if (!bufRuido) {
    bufRuido = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = bufRuido.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return bufRuido;
}
function envelope(ga, t, atk, dur, pico) {
  atk = Math.min(atk, dur * 0.5);
  ga.gain.setValueAtTime(0.0001, t);
  ga.gain.exponentialRampToValueAtTime(Math.max(pico, 0.0002), t + atk);
  ga.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function tom(a, { f0, f1 = f0, dur = 0.2, tipo = "sine", g = 0.2, at = 0, atk = 0.01 }) {
  const t = a.currentTime + at, o = a.createOscillator(), ga = a.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  envelope(ga, t, atk, dur, g);
  o.connect(ga); ga.connect(mestre);
  o.start(t); o.stop(t + dur + 0.05);
}
function ruido(a, { dur = 0.3, g = 0.2, at = 0, atk = 0.02, filtro = "bandpass", f0 = 1000, f1 = f0, q = 1 }) {
  const t = a.currentTime + at, s = a.createBufferSource(), fl = a.createBiquadFilter(), ga = a.createGain();
  s.buffer = bufferRuido(a);
  fl.type = filtro; fl.Q.value = q;
  fl.frequency.setValueAtTime(f0, t);
  fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  envelope(ga, t, atk, dur, g);
  s.connect(fl); fl.connect(ga); ga.connect(mestre);
  s.start(t, Math.random() * 1.5, dur + 0.05);
}
const dv = (c) => Math.max(0.2, c.dur / 1000);
const acorde = (a, notas, { tipo = "sine", g = 0.12, dur = 0.8, passo = 0.06 }) => notas.forEach((f, i) => tom(a, { f0: f, dur, tipo, g, at: i * passo, atk: 0.02 }));
const pops = (a, qtd, f0, f1, g) => { for (let i = 0; i < qtd; i++) tom(a, { f0: f0 * rnd(0.8, 1.3), f1: f1 * rnd(0.8, 1.3), dur: 0.07, g, at: rnd(0, 0.45), atk: 0.004 }); };

const SONS = {
  padrao: {
    viagem: (a) => tom(a, { f0: 600, f1: 900, dur: 0.18, g: 0.12 }),
    impacto: (a) => tom(a, { f0: 320, f1: 110, dur: 0.18, g: 0.25 })
  },
  "fogo": {
    viagem: (a, c) => { ruido(a, { dur: dv(c), g: 0.35, atk: dv(c) * 0.5, f0: 500, f1: 1400, q: 0.8 }); tom(a, { f0: 90, f1: 60, dur: dv(c), tipo: "sawtooth", g: 0.06 }); },
    impacto: (a) => { ruido(a, { dur: 0.55, g: 0.7, atk: 0.01, filtro: "lowpass", f0: 2400, f1: 250 }); tom(a, { f0: 130, f1: 45, dur: 0.45, tipo: "sawtooth", g: 0.3 }); }
  },
  "frio": {
    viagem: (a, c) => { [2400, 3200, 2800].forEach((f, i) => tom(a, { f0: f, f1: f * 0.9, dur: 0.2, g: 0.08, at: i * 0.07 })); ruido(a, { dur: dv(c), g: 0.08, filtro: "highpass", f0: 5000 }); },
    impacto: (a) => { for (let i = 0; i < 6; i++) tom(a, { f0: rnd(1800, 4200), f1: rnd(1200, 2500), dur: 0.28, tipo: "triangle", g: 0.12, at: i * 0.035 }); ruido(a, { dur: 0.15, g: 0.25, filtro: "highpass", f0: 4000 }); }
  },
  "elétrico": {
    viagem: (a) => { tom(a, { f0: 95, f1: 80, dur: 0.38, tipo: "square", g: 0.07 }); for (let i = 0; i < 9; i++) ruido(a, { dur: 0.04, g: 0.35, at: rnd(0, 0.34), atk: 0.002, f0: rnd(2000, 6000), q: 3 }); },
    impacto: (a) => { ruido(a, { dur: 0.2, g: 0.6, atk: 0.002, filtro: "highpass", f0: 2500 }); tom(a, { f0: 70, f1: 40, dur: 0.25, tipo: "square", g: 0.18 }); }
  },
  "trovejante": {
    viagem: (a, c) => { tom(a, { f0: 75, f1: 50, dur: dv(c), tipo: "sawtooth", g: 0.18 }); ruido(a, { dur: dv(c), g: 0.25, filtro: "lowpass", f0: 400, f1: 200 }); },
    impacto: (a) => { ruido(a, { dur: 0.9, g: 0.85, atk: 0.02, filtro: "lowpass", f0: 900, f1: 90 }); tom(a, { f0: 60, f1: 28, dur: 0.75, g: 0.7 }); }
  },
  "cortante": {
    viagem: (a, c) => ruido(a, { dur: dv(c), g: 0.3, atk: dv(c) * 0.3, f0: 1500, f1: 5500, q: 1.2 }),
    impacto: (a) => { [0, 0.13].forEach((at) => { tom(a, { f0: 2400, f1: 1700, dur: 0.22, tipo: "triangle", g: 0.14, at }); ruido(a, { dur: 0.09, g: 0.4, at, atk: 0.003, filtro: "highpass", f0: 6000 }); }); }
  },
  "perfurante": {
    viagem: (a, c) => ruido(a, { dur: Math.min(dv(c), 0.3), g: 0.28, atk: 0.1, f0: 2800, f1: 1500, q: 2 }),
    impacto: (a) => { tom(a, { f0: 190, f1: 55, dur: 0.1, g: 0.5, atk: 0.003 }); ruido(a, { dur: 0.07, g: 0.35, atk: 0.003, f0: 900, q: 1.5 }); }
  },
  "contundente": {
    viagem: (a, c) => { ruido(a, { dur: dv(c), g: 0.3, atk: dv(c) * 0.5, filtro: "lowpass", f0: 350, f1: 700 }); tom(a, { f0: 100, f1: 80, dur: dv(c), g: 0.12 }); },
    impacto: (a) => { tom(a, { f0: 130, f1: 32, dur: 0.4, g: 0.85, atk: 0.004 }); ruido(a, { dur: 0.3, g: 0.55, atk: 0.004, filtro: "lowpass", f0: 700, f1: 120 }); }
  },
  "necrótico": {
    viagem: (a, c) => { tom(a, { f0: 110, f1: 95, dur: dv(c), tipo: "sawtooth", g: 0.1 }); tom(a, { f0: 116, f1: 98, dur: dv(c), tipo: "sawtooth", g: 0.1 }); ruido(a, { dur: dv(c), g: 0.1, filtro: "lowpass", f0: 600, f1: 250 }); },
    impacto: (a) => { tom(a, { f0: 85, f1: 38, dur: 0.7, g: 0.5 }); tom(a, { f0: 160, f1: 70, dur: 0.6, tipo: "sawtooth", g: 0.1 }); ruido(a, { dur: 0.55, g: 0.2, filtro: "lowpass", f0: 500, f1: 150 }); }
  },
  "psíquico": {
    viagem: (a, c) => { tom(a, { f0: 440, f1: 880, dur: dv(c), g: 0.1 }); tom(a, { f0: 447, f1: 893, dur: dv(c), g: 0.1 }); },
    impacto: (a) => { tom(a, { f0: 1300, f1: 280, dur: 0.55, g: 0.2 }); tom(a, { f0: 880, f1: 1320, dur: 0.45, g: 0.12, at: 0.05 }); tom(a, { f0: 660, f1: 200, dur: 0.6, g: 0.12, at: 0.1 }); }
  },
  "radiante": {
    viagem: (a, c) => { [880, 1320, 1760].forEach((f, i) => tom(a, { f0: f, dur: 0.22, g: 0.12, at: i * 0.06 })); ruido(a, { dur: dv(c), g: 0.1, filtro: "highpass", f0: 4500 }); },
    impacto: (a) => acorde(a, [523.25, 659.25, 783.99, 1046.5], { tipo: "triangle", g: 0.14, dur: 0.8, passo: 0.04 })
  },
  "ácido": {
    viagem: (a, c) => ruido(a, { dur: dv(c), g: 0.22, atk: 0.05, f0: 1800, q: 2 }),
    impacto: (a) => { ruido(a, { dur: 0.45, g: 0.18, filtro: "bandpass", f0: 3000, f1: 1500, q: 1.5 }); pops(a, 6, 320, 750, 0.2); }
  },
  "venenoso": {
    viagem: (a, c) => ruido(a, { dur: dv(c), g: 0.25, atk: dv(c) * 0.4, f0: 900, f1: 450, q: 0.9 }),
    impacto: (a) => { pops(a, 5, 200, 520, 0.22); ruido(a, { dur: 0.5, g: 0.2, filtro: "lowpass", f0: 800, f1: 200 }); }
  },
  "energético": {
    viagem: (a) => [0, 0.1, 0.2].forEach((at) => tom(a, { f0: 320, f1: 1300, dur: 0.18, tipo: "sawtooth", g: 0.1, at })),
    impacto: (a) => { tom(a, { f0: 950, f1: 190, dur: 0.28, g: 0.3 }); tom(a, { f0: 480, f1: 95, dur: 0.3, tipo: "triangle", g: 0.2 }); ruido(a, { dur: 0.12, g: 0.25, filtro: "highpass", f0: 3500 }); }
  },
  "cura": {
    viagem: (a) => [523.25, 659.25, 783.99].forEach((f, i) => tom(a, { f0: f, dur: 0.25, g: 0.12, at: i * 0.08 })),
    impacto: (a) => acorde(a, [523.25, 659.25, 783.99, 1046.5], { tipo: "sine", g: 0.15, dur: 1, passo: 0.07 })
  }
};

async function tocarSom(fn, c) {
  if (volumeSom() <= 0) return;
  const a = await audio();
  if (!a) return;
  try {
    fn(a, c);
    // Crítico ganha um acento extra no impacto.
    if (c && c.critAgora) { tom(a, { f0: 1500, f1: 800, dur: 0.25, tipo: "triangle", g: 0.22 }); tom(a, { f0: 2100, f1: 1000, dur: 0.3, tipo: "triangle", g: 0.14, at: 0.05 }); }
  } catch (e) { /* o som é só um adorno */ }
}
// Botão "Testar som" das Configurações: toca um acorde curto e diz se o navegador deixou.
export async function testarSom() {
  const a = await audio();
  if (!a) return false;
  acorde(a, [523.25, 659.25, 783.99], { tipo: "triangle", g: 0.2, dur: 0.6, passo: 0.08 });
  return true;
}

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

// Um único ciclo atualiza todos os efeitos em andamento, numa só chamada ao mapa por quadro
// (num efeito em área com vários alvos, antes era uma chamada por alvo).
const efeitosAtivos = new Set();
let cicloAtivo = false;

function pintarPeca(it, d, U) {
  if (!d) { it.visible = false; return; }
  it.visible = true;
  it.commands = d.c && d.c.length ? d.c : PECA_VAZIA;
  // Cores mais firmes: preenchimento mais opaco, linhas mais grossas e um contorno escuro nas formas cheias.
  const fo = d.f ? Math.max(0, Math.min(1, (d.fo == null ? 1 : d.fo) * 1.6)) : 0;
  let corLinha = d.s, opLinha = d.s ? (d.so == null ? 1 : d.so) : 0, larguraLinha = (d.sw || 0) * 1.3;
  if (d.f && !d.s) { corLinha = escuro(d.f, 0.6); opLinha = Math.min(1, fo * 1.2); larguraLinha = Math.max(U * 0.014, 1.5); }
  it.style.fillColor = d.f || "#ffffff";
  it.style.fillOpacity = fo;
  it.style.strokeColor = corLinha || "#ffffff";
  it.style.strokeOpacity = Math.max(0, Math.min(1, opLinha));
  it.style.strokeWidth = larguraLinha;
}

async function rodarEfeitos() {
  if (cicloAtivo) return;
  cicloAtivo = true;
  try {
    while (efeitosAtivos.size) {
      const pinturas = new Map(), terminados = [];
      for (const e of efeitosAtivos) {
        const k = Math.min(1, (Date.now() - e.t0) / e.ef.dur);
        try {
          const ds = e.ef.quadro(k);
          for (const id of e.ids) pinturas.set(id, [ds[e.indice.get(id)], e.U]);
          if (k >= 1) terminados.push(e);
        } catch (erro) { terminados.push(e); }
      }
      try {
        if (pinturas.size) await OBR.scene.local.updateItems([...pinturas.keys()], (its) => {
          for (const it of its) pintarPeca(it, ...pinturas.get(it.id));
        });
      } catch (erro) { terminados.push(...efeitosAtivos); }
      for (const e of terminados) { efeitosAtivos.delete(e); e.fim(); }
      if (efeitosAtivos.size) await espera(33);
    }
  } finally {
    cicloAtivo = false;
  }
}

// Toca um efeito: cria as peças, entra no ciclo comum e apaga tudo no fim.
async function tocar(ef, U) {
  const pecas = Array.from({ length: ef.n }, () => buildPath().commands(PECA_VAZIA).position({ x: 0, y: 0 })
    .fillColor("#ffffff").fillOpacity(0).strokeColor("#ffffff").strokeOpacity(0).strokeWidth(1)
    .layer("ATTACHMENT").locked(true).disableHit(true).visible(false).build());
  const ids = pecas.map((p) => p.id);
  const indice = new Map(ids.map((id, i) => [id, i]));
  try {
    await OBR.scene.local.addItems(pecas);
    await new Promise((fim) => {
      efeitosAtivos.add({ ef, U, ids, indice, t0: Date.now(), fim });
      rodarEfeitos();
    });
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
  let texto = null, corTexto = "#ff2a2a";
  if (comImpacto && d.bruto > 0 && typeof d.dano === "number") texto = (d.dano > 0 ? `-${d.dano}` : "0") + (d.crit ? "!" : "");
  else if (comImpacto && d.cura > 0) { texto = `+${d.cura}`; corTexto = COR_CURA; }
  animacoesAtivas++;
  try {
    tocarSom((SONS[d.tipo] || SONS.padrao).viagem, c);
    await tocar(ef.viagem(c), c.U);
    if (comImpacto) {
      tocarSom((SONS[d.tipo] || SONS.padrao).impacto, { ...c, critAgora: !!d.crit });
      const todas = [tocar(ef.impacto(c), c.U)];
      if (texto) todas.push(mostrarNumero(c, texto, corTexto, !!d.crit));
      await Promise.all(todas);
    }
  } finally {
    animacoesAtivas--;
  }
}


// Só o modo cinemático desenha as animações; nos outros modos nada abaixo roda (só esta leitura barata).
const modoCinematico = () => {
  try {
    const v = localStorage.getItem("fichas-dnd:modo");
    return v ? v === "cinematico" : localStorage.getItem("fichas-dnd:anim") === "1";
  } catch (e) { return false; }
};

// Efeito em área: a animação nasce na origem do efeito (centro do círculo ou do quadrado, ponta do cone), não no conjurador.
// Uma explosão na origem, em escala proporcional ao tamanho da área, e o efeito do tipo de dano chega a cada alvo.
// d = { alvos: [{ tokenId }], anim: { tipo, cor, de (token de quem lança), origem, escala } }.
// Token escondido só aparece para o mestre; com muitos alvos, só o impacto (sem o projétil) para não pesar.
export async function animarArea(d, souGM) {
  const a = d.anim;
  if (!a || !a.origem || animacoesAtivas >= 6) return;
  const ids = [a.de, ...(d.alvos || []).map((x) => x.tokenId)];
  const itens = await OBR.scene.items.getItems(ids);
  const conj = itens.find((i) => i.id === a.de);
  if (!conj || (!souGM && conj.visible === false)) return; // quem lança está escondido: não entrega a posição
  const dpi = await OBR.scene.grid.getDpi();
  const o = { x: a.origem.x, y: a.origem.y }, cor = a.cor || "#ffffff";
  const alvos = (d.alvos || []).slice(0, 10).map((x) => itens.find((i) => i.id === x.tokenId))
    .filter((i) => i && (souGM || i.visible !== false)).map((i) => medidasDoToken(i, dpi));
  const montar = (p1, U, h) => {
    const dx = p1.x - o.x, dy = p1.y - o.y, dist = Math.hypot(dx, dy) || 1, ux = dx / dist, uy = dy / dist;
    return {
      p0: o, p1, pf: p1, U, h, cor, ux, uy, nx: -uy, ny: ux, errou: false, dist,
      dur: Math.min(700, Math.max(300, 250 + (dist / dpi) * 55)),
      e: (k) => 0.4 * k + 0.6 * k * k, pos: (e) => ({ x: lerp(o.x, p1.x, e), y: lerp(o.y, p1.y, e) }), fade: () => 1
    };
  };
  const ef = EFEITOS[a.tipo] || EFEITOS.padrao, som = SONS[a.tipo] || SONS.padrao;
  const Ub = dpi * Math.max(1, Math.min(5, Number(a.escala) || 1.5));
  const comProjetil = alvos.length <= 4;
  animacoesAtivas++;
  try {
    tocarSom(som.impacto, { dur: 500 }); // um só som, na origem
    const tarefas = [tocar(ef.impacto(montar(o, Ub, dpi)), Ub)];
    alvos.forEach((m, i) => tarefas.push((async () => {
      const c = montar({ x: m.x, y: m.y }, dpi, m.h);
      await espera(i * 50);
      if (comProjetil) await tocar(ef.viagem(c), dpi);
      else await espera(Math.min(500, (c.dist / dpi) * 40)); // sem projétil: o impacto chega com um pequeno atraso pela distância
      await tocar(ef.impacto(c), dpi);
    })()));
    await Promise.all(tarefas);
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
    // Cada peça tem um nome e um lugar fixo na pilha: assim dá para atualizar só a que mudou,
    // e uma peça que surge depois (ex.: a parte vazia da barra) não cobre a moldura nem o número.
    const lugares = [], nomes = [];
    const marcar = (nome, lugar) => { nomes.push(nome); lugares.push(lugar); };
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
      // Ordem de empilhamento explícita (o valor é dado no fim, pelo lugar de cada peça).
      if (typeof b.disableAutoZIndex === "function") b.disableAutoZIndex(true);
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
      const base = variante === "publico" ? 0 : 10;
      const peca = (parte, n) => marcar(`${variante}:${parte}`, base + n);
      if (razao < 1) {
        peca("vazia", 0);
        novos.push(retangulo(esquerda + larguraCheia, yBarra, largura - larguraCheia, altBarra, "#1d1d27", 0));
      }
      if (razao > 0) { peca("cheia", 1); novos.push(retangulo(esquerda, yBarra, larguraCheia, altBarra, corVida, 0)); }
      // Vida temporária: faixa azul por cima da vida, proporcional à vida máxima.
      if (razaoTemp > 0) { peca("temp", 2); novos.push(retangulo(esquerda, yBarra, largura * razaoTemp, altBarra, "#3b82f6", 0)); }
      peca("moldura", 3);
      novos.push(retangulo(esquerda, yBarra, largura, altBarra, "#000000", 2, 0));
      if (comTexto) peca("numero", 4);
      if (comTexto) novos.push(texto(esquerda, yBarra, largura, altBarra, `${e.hp}/${e.hpMax}${thp > 0 ? ` +${thp}` : ""}`, altBarra * 0.6));
    };
    const escudo = () => {
      marcar("escudo", 20); marcar("ca", 21);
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
        const lugarCond = 30 + 2 * Object.keys(ICONES_COND).indexOf(k);
        marcar(`cond:${k}:fundo`, lugarCond); marcar(`cond:${k}:glifo`, lugarCond + 1);
        novos.push(comum(buildPath().commands(comandosCirculo(s)).position({ x, y })
          .fillColor("#1d1d27").fillOpacity(0.92)
          .strokeColor(cor).strokeOpacity(1).strokeWidth(Math.max(s * 0.07, 1.5))).build());
        novos.push(texto(x, y, s, s, glifo, s * 0.56));
        coluna++;
      }
    }

    const assinatura = JSON.stringify(["pecas-1", condVisiveis.join(","), item.id, e.hp, e.hpMax, thp, e.ac, e.tipo, !!e.revelarVida,
      largura, altura, dpi, g.offset, item.scale, item.visible !== false]);
    novos.forEach((n, i) => {
      n.metadata = { [UI_KEY]: { charId: e.id, sig: assinatura, peca: nomes[i], lugar: lugares[i] } };
    });
    // Publica a CA no token, para que atacantes (de qualquer cliente) possam compará-la.
    const alvo = { tipo: e.tipo, ac: e.ac, resist: listaTipos(e.resist), imune: listaTipos(e.imune), cond: e.cond || [], prof: e.prof == null ? 2 : Math.max(0, Math.floor(Number(e.prof) || 0)) };
    return { novos, assinatura, alvo };
}

// Compara a barra que está no mapa com a nova: atualiza as peças que continuam, cria só as que
// surgiram e apaga só as que sumiram.
function compararBarra(antigos, novos, assinatura) {
  const plano = { apagar: [], adicionar: [], atualizar: new Map() };
  if (antigos.length === novos.length && antigos.every((i) => i.metadata[UI_KEY].sig === assinatura)) return plano;
  const comBase = antigos.find((i) => i.metadata[UI_KEY].z !== undefined);
  const z = comBase ? comBase.metadata[UI_KEY].z : Date.now();
  const porPeca = new Map();
  for (const i of antigos) {
    const peca = i.metadata[UI_KEY].peca;
    if (peca && !porPeca.has(peca)) porPeca.set(peca, i);
    else plano.apagar.push(i.id); // barra de versão antiga ou peça repetida
  }
  for (const n of novos) {
    const m = n.metadata[UI_KEY];
    m.z = z;
    n.zIndex = z + m.lugar;
    const velho = porPeca.get(m.peca);
    porPeca.delete(m.peca);
    if (velho && velho.type === n.type && velho.attachedTo === n.attachedTo) plano.atualizar.set(velho.id, n);
    else {
      if (velho) plano.apagar.push(velho.id);
      plano.adicionar.push(n);
    }
  }
  plano.apagar.push(...[...porPeca.values()].map((i) => i.id));
  return plano;
}

async function aplicarPlano(plano) {
  const { apagar, adicionar, atualizar } = plano;
  if (atualizar.size) {
    try {
      await OBR.scene.items.updateItems([...atualizar.keys()], (its) => {
        for (const it of its) {
          const n = atualizar.get(it.id);
          it.position = n.position;
          it.zIndex = n.zIndex;
          it.metadata[UI_KEY] = n.metadata[UI_KEY];
          if (n.type === "TEXT") it.text = n.text;
          else {
            it.style = n.style;
            if (n.type === "SHAPE") { it.width = n.width; it.height = n.height; }
            if (n.type === "PATH") it.commands = n.commands;
          }
          if (n.metadata[UI_KEY].peca.startsWith("publico:") || n.metadata[UI_KEY].peca.startsWith("cond:")) it.visible = n.visible;
        }
      });
    } catch (erro) {
      // Sem permissão para alterar: volta ao jeito antigo (apagar e recriar).
      apagar.push(...atualizar.keys());
      adicionar.push(...atualizar.values());
    }
  }
  if (apagar.length) await OBR.scene.items.deleteItems(apagar);
  if (adicionar.length) await OBR.scene.items.addItems(adicionar);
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
    await aplicarPlano(compararBarra(antigos, novos, assinatura));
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
    const total = { apagar: [], adicionar: [], atualizar: new Map() }, alvos = new Map();
    for (const e of es) {
      const item = porId.get(e.tokenId);
      if (!item) continue;
      const { novos, assinatura, alvo } = montarBarra(e, item, dpi);
      const antigos = porChar.get(e.id) || [];
      const plano = compararBarra(antigos, novos, assinatura);
      total.apagar.push(...plano.apagar);
      total.adicionar.push(...plano.adicionar);
      for (const [id, n] of plano.atualizar) total.atualizar.set(id, n);
      if (JSON.stringify(item.metadata[ALVO_KEY]) !== JSON.stringify(alvo)) alvos.set(item.id, alvo);
    }
    await aplicarPlano(total);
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

// ---------- Efeitos em área ----------
// Fluxo: o app rola o dano e guarda o pedido de mira (CHAVE_MIRA); a ferramenta de mira (aqui, no fundo) deixa
// escolher a área no mapa; ao confirmar, avisa todos (CANAL_AREA). Cada dono de token atingido recebe uma
// pendência (chavePend) na aba Efeitos do app e escolhe dano inteiro, metade ou ignorar; só então o dano é descontado.
const FT_POR_CASA = 5;
export const CANAL_AREA = "fichas-dnd/area"; // anúncio do efeito: { efeitoId, nomeEfeito, origem, damage, save, alvos }
export const CANAL_AREA_FIM = "fichas-dnd/area-fim"; // um alvo resolveu: { efeitoId, tokenId }
export const CANAL_DANO_AREA = "fichas-dnd/dano-area"; // do app para o fundo (LOCAL): aplicar a escolha do jogador
export const CANAL_HIST = "fichas-dnd/area-hist"; // entrada de histórico com botão de desfazer
const CANAL_ROLAGEM = "fichas-dnd/roll";
const FERRAMENTA_AREA = "fichas-dnd/area-ferramenta";
const MODO_MIRA = "fichas-dnd/area-mira";
const FERRAMENTA_MOVER = "rodeo.owlbear.tool/move";
export const CHAVE_MIRA = "fichas-dnd:mira";
export const CHAVE_STATUS_MIRA = "fichas-dnd:mira-status"; // "ok", "registrando" ou "erro: ..." (escrito pela página de fundo)
export const chavePend = (sala) => "fichas-dnd:pend:" + sala;
export const NOMES_FORMA = { circulo: "Círculo", quadrado: "Quadrado", cone: "Cone", linha: "Linha" };

const idCurto = () => Math.random().toString(36).slice(2, 10);
const ehCuraTipo = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase() === "cura";

// Dano de um efeito em área sobre uma criatura. "metade" divide por 2; resistência divide por 2 de novo;
// imunidade zera; tudo arredondado para baixo, de uma vez só (metade + resistência = um quarto). Devolve
// { total, linhas: [{ type, total (antes), final, efeito }] } com uma linha por tipo de dano.
export function danoEfetivoArea(partes, resist, imune, reducao, metade) {
  const res = new Set(listaTipos(resist)), imu = new Set(listaTipos(imune));
  const reds = reducoesPorParte(partes, imune, reducao);
  const grupos = new Map();
  partes.forEach((p, i) => {
    const k = tipoDanoChave(p && p.type) || "";
    const bruto = Math.max(0, Math.floor(Number(p && p.total) || 0));
    const g = grupos.get(k) || { type: (p && p.type) || "", bruto: 0, liquido: 0, red: 0 };
    g.bruto += bruto; g.liquido += Math.max(0, bruto - reds[i]); g.red += reds[i];
    grupos.set(k, g);
  });
  let total = 0;
  const linhas = [];
  for (const [k, g] of grupos) {
    const ef = [];
    let div = 1, final;
    if (metade) { div *= 2; ef.push("metade"); }
    if (g.red > 0) ef.push(`reduzido em ${g.red} (Mestre de Armadura Pesada)`);
    if (k && imu.has(k)) { final = 0; ef.push("imune"); }
    else {
      if (k && res.has(k)) { div *= 2; ef.push("resistência"); }
      final = Math.floor(g.liquido / div);
    }
    total += final;
    linhas.push({ type: g.type, total: g.bruto, final, efeito: ef.join("; ") });
  }
  return { total, linhas };
}

// Desconta o dano de área da ficha ligada ao token (só existe no navegador do dono, como nos ataques).
// Devolve { nome, total, linhas, monstro, revelar } ou null se este navegador não tem a ficha.
export function aplicarDanoArea(tokenId, partes, metade, salaId, rollId) {
  let resultado = null;
  const calcular = (e) => danoEfetivoArea(partes, e.resist, e.imune, reducaoArmadura(e), metade);
  try {
    const lista = JSON.parse(localStorage.getItem(STORE) || "[]");
    const c = lista.find((x) => x.tokenId === tokenId);
    if (c) {
      const r = calcular(c);
      const antes = { hp: c.hp, thp: Math.max(0, Number(c.thp) || 0) };
      descontarDano(c, r.total);
      c.hp = Math.min(c.hpMax, c.hp);
      localStorage.setItem(STORE, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "p", id: c.id, tokenId, nome: c.name, hp: antes.hp - c.hp, thp: antes.thp - (Number(c.thp) || 0) });
      sincronizarToken(c, false);
      resultado = { nome: c.name, ...r, monstro: false, revelar: true };
    }
  } catch (e) { /* sem fichas neste navegador */ }
  try {
    const chave = "fichas-dnd:combate:" + salaId;
    const lista = JSON.parse(localStorage.getItem(chave) || "[]");
    const m = lista.find((x) => x.tokenId === tokenId);
    if (m) {
      const r = calcular(m);
      const antes = { hp: m.hp, thp: Math.max(0, Number(m.thp) || 0) };
      descontarDano(m, r.total);
      m.hp = Math.min(m.hpMax, m.hp);
      localStorage.setItem(chave, JSON.stringify(lista));
      registrarDesfazer(salaId, rollId, { tipo: "m", id: m.iid, tokenId, nome: m.name, hp: antes.hp - m.hp, thp: antes.thp - (Number(m.thp) || 0) });
      sincronizarMonstro(m, false);
      resultado = { nome: m.name, ...r, monstro: true, revelar: !!m.revelarRolagens };
    }
  } catch (e) { /* sem monstros neste navegador */ }
  return resultado;
}

// --- pendências (por sala, neste navegador) ---
export function lerPend(sala) {
  try { const l = JSON.parse(localStorage.getItem(chavePend(sala)) || "[]"); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}
const gravarPend = (sala, l) => { try { localStorage.setItem(chavePend(sala), JSON.stringify(l.slice(-100))); } catch (e) { /* sem espaço */ } };
// Tokens cujas fichas estão neste navegador: os personagens do jogador e os monstros do mestre.
function meusTokens(sala) {
  const s = new Set();
  try { JSON.parse(localStorage.getItem(STORE) || "[]").forEach((c) => c && c.tokenId && s.add(c.tokenId)); } catch (e) { /* vazio */ }
  try { JSON.parse(localStorage.getItem("fichas-dnd:combate:" + sala) || "[]").forEach((m) => m && m.tokenId && s.add(m.tokenId)); } catch (e) { /* vazio */ }
  return s;
}
function nomeDoToken(item) {
  const t = item.text;
  let s = "";
  if (t) {
    if (t.plainText && t.plainText.trim()) s = t.plainText.trim();
    else if (Array.isArray(t.richText)) s = t.richText.map((p) => (p.children || []).map((c) => c.text || "").join("")).join(" ").trim();
  }
  return s || item.name || "Token";
}

// --- marcação dos alvos no mapa (itens locais, cada pessoa desenha na própria tela) ---
const marcasArea = new Map(); // "efeitoId|tokenId" -> ids locais
async function desenharMarcaArea(efeitoId, tokenId, ehGM) {
  const chave = efeitoId + "|" + tokenId;
  if (marcasArea.has(chave)) return;
  try {
    const [item] = await OBR.scene.items.getItems([tokenId]);
    if (!item || (item.visible === false && !ehGM)) return;
    const dpi = await OBR.scene.grid.getDpi();
    const m = medidasDoToken(item, dpi);
    const r = Math.max(m.w, m.h) / 2 + dpi * 0.04;
    const monta = (anexar) => {
      let b = buildPath().commands(comandosCirculo(r * 2)).position({ x: m.x - r, y: m.y - r })
        .fillColor("#ff3b30").fillOpacity(0.2).strokeColor("#ff3b30").strokeOpacity(1).strokeWidth(Math.max(dpi * 0.05, 3))
        .strokeDash([dpi * 0.16, dpi * 0.09]).layer("ATTACHMENT").locked(true).disableHit(true);
      if (anexar) b = b.attachedTo(item.id).disableAttachmentBehavior(["ROTATION", "SCALE"]);
      return b.build();
    };
    let marca = monta(true);
    marcasArea.set(chave, [marca.id]);
    try { await OBR.scene.local.addItems([marca]); }
    catch (e) { marca = monta(false); marcasArea.set(chave, [marca.id]); await OBR.scene.local.addItems([marca]); }
  } catch (e) { marcasArea.delete(chave); }
}
async function apagarMarcaArea(efeitoId, tokenId) {
  const chave = efeitoId + "|" + tokenId;
  const ids = marcasArea.get(chave);
  marcasArea.delete(chave);
  if (ids) { try { await OBR.scene.local.deleteItems(ids); } catch (e) { /* já apagada */ } }
}

// --- geometria das áreas (tudo em pixels da cena; 5 ft = uma casa) ---
const ladoTri = (p, a, b) => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
const noTriangulo = (x, y, A, B, C) => {
  const P = { x, y }, d1 = ladoTri(P, A, B), d2 = ladoTri(P, B, C), d3 = ladoTri(P, C, A);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
// A origem do efeito é a aresta do quadrado do token (não o meio dele): o cone nasce na borda, apontando para
// o ponto mirado, e a régua mede da borda do token até a área.
const pontoNaCaixa = (P, cx) => ({ x: Math.max(cx.x0, Math.min(cx.x1, P.x)), y: Math.max(cx.y0, Math.min(cx.y1, P.y)) });
// P = ponto mirado; ctx = { dpi, centro e caixa { x0, y0, x1, y1 } do token de quem lança }.
export function geometriaArea(mira, P, ctx) {
  const L = (mira.ft / FT_POR_CASA) * ctx.dpi, C0 = ctx.centro, cx = ctx.caixa;
  if (mira.forma === "cone" || mira.forma === "linha") {
    const dx = P.x - C0.x, dy = P.y - C0.y, d = Math.hypot(dx, dy);
    const ux = d > 1 ? dx / d : 1, uy = d > 1 ? dy / d : 0, nx = -uy, ny = ux;
    // Ponto onde o raio que sai do centro em direção ao alvo cruza a borda do token.
    const tx = Math.abs(ux) > 1e-9 ? (cx.x1 - cx.x0) / 2 / Math.abs(ux) : Infinity;
    const ty = Math.abs(uy) > 1e-9 ? (cx.y1 - cx.y0) / 2 / Math.abs(uy) : Infinity;
    const t = Math.min(tx, ty);
    const A = { x: C0.x + ux * t, y: C0.y + uy * t };
    if (mira.forma === "linha") {
      // Retângulo que sai da borda do token: comprimento = tamanho, largura = "larg" (padrão 5 ft).
      const W = (Math.max(5, Number(mira.larg) || 5) / FT_POR_CASA) * ctx.dpi, h = W / 2;
      const B1 = { x: A.x + nx * h, y: A.y + ny * h }, B2 = { x: A.x - nx * h, y: A.y - ny * h };
      const C1 = { x: B1.x + ux * L, y: B1.y + uy * L }, C2 = { x: B2.x + ux * L, y: B2.y + uy * L };
      return {
        cmds: poli([B1, C1, C2, B2], true), regua: null, origem: A,
        contem: (x, y) => { const px = x - A.x, py = y - A.y, ao = px * ux + py * uy, la = px * nx + py * ny; return ao >= 0 && ao <= L && Math.abs(la) <= h; }
      };
    }
    const B = { x: A.x + ux * L + nx * L / 2, y: A.y + uy * L + ny * L / 2 }, C = { x: A.x + ux * L - nx * L / 2, y: A.y + uy * L - ny * L / 2 };
    return { cmds: poli([A, B, C], true), regua: null, origem: A, contem: (x, y) => noTriangulo(x, y, A, B, C) };
  }
  if (mira.forma === "quadrado") {
    const h = L / 2, x0 = P.x - h, x1 = P.x + h, y0 = P.y - h, y1 = P.y + h;
    const cantos = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const dist = (c) => { const q = pontoNaCaixa(c, cx); return Math.hypot(c.x - q.x, c.y - q.y); };
    let perto = cantos[0];
    for (const c of cantos) if (dist(c) < dist(perto)) perto = c;
    return { cmds: poli(cantos, true), regua: { a: pontoNaCaixa(perto, cx), b: perto }, origem: { x: P.x, y: P.y }, contem: (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1 };
  }
  return { cmds: circ(P.x, P.y, L), regua: { a: pontoNaCaixa(P, cx), b: P }, origem: { x: P.x, y: P.y }, contem: (x, y) => Math.hypot(x - P.x, y - P.y) <= L };
}
// --- encaixe no quadriculado (feito aqui mesmo, sem esperar o Owlbear, para a prévia acompanhar o mouse sem atraso) ---
const mod = (v, m) => ((v % m) + m) % m;
// Descobre onde ficam as quinas do quadriculado perguntando uma vez ao Owlbear: { ox, oy } = deslocamento das quinas.
async function calibrarGrade(dpi) {
  try {
    const sonda = { x: dpi * 0.37, y: dpi * 0.37 };
    const s = await OBR.scene.grid.snapPosition(sonda, 1, true, false);
    if (Math.abs(s.x - sonda.x) < 1e-6 && Math.abs(s.y - sonda.y) < 1e-6) return { ox: 0, oy: 0 };
    return { ox: mod(s.x, dpi), oy: mod(s.y, dpi) };
  } catch (e) { return { ox: 0, oy: 0 }; }
}
// Quina ou centro de casa mais próximo de P (o que for permitido).
function encaixarLocal(P, ctx, cantos, centros) {
  const { dpi, grade } = ctx, c = [];
  if (cantos) c.push({ x: grade.ox + Math.round((P.x - grade.ox) / dpi) * dpi, y: grade.oy + Math.round((P.y - grade.oy) / dpi) * dpi });
  if (centros) c.push({ x: grade.ox + (Math.floor((P.x - grade.ox) / dpi) + 0.5) * dpi, y: grade.oy + (Math.floor((P.y - grade.oy) / dpi) + 0.5) * dpi });
  return c.sort((a, b) => Math.hypot(a.x - P.x, a.y - P.y) - Math.hypot(b.x - P.x, b.y - P.y))[0];
}
// Ponto de mira já encaixado: o círculo é centrado numa quina do quadriculado; o quadrado tem os lados sobre as linhas
// do quadriculado (o canto de cima e da esquerda vai para uma quina); o cone aponta para uma quina ou centro de casa.
export function pontoDeMira(mira, P, ctx) {
  const L = (mira.ft / FT_POR_CASA) * ctx.dpi;
  if (mira.forma === "circulo") return encaixarLocal(P, ctx, true, false);
  if (mira.forma === "quadrado") {
    const c = encaixarLocal({ x: P.x - L / 2, y: P.y - L / 2 }, ctx, true, false);
    return { x: c.x + L / 2, y: c.y + L / 2 };
  }
  return encaixarLocal(P, ctx, true, true);
}
// Distância em casas entre dois pontos, pela mesma regra de diagonal da ferramenta de régua do Owlbear
// (Medição da cena: Chebyshev 5e, diagonal alternada 3.5e, euclidiana ou Manhattan).
export function distanciaCasas(a, b, dpi, medicao) {
  const dx = Math.abs(b.x - a.x) / dpi, dy = Math.abs(b.y - a.y) / dpi;
  const maior = Math.max(dx, dy), menor = Math.min(dx, dy);
  switch (medicao) {
    case "ALTERNATING": return maior + Math.floor(menor / 2 + 1e-9); // 5-10-5: a cada duas diagonais, uma custa dobro
    case "MANHATTAN": return dx + dy;
    case "EUCLIDEAN": return Math.hypot(dx, dy);
    default: return maior; // CHEBYSHEV (padrão do Owlbear); hexágonos caem aqui
  }
}
// Um token é atingido se ao menos uma das casas que ele ocupa tiver 50% ou mais da sua área dentro do efeito.
// Token menor que uma casa conta como uma casa só. "contem(x, y)" diz se o ponto está na área.
export function tokenAtingido(contem, m, dpi) {
  const nx = Math.max(1, Math.round(m.w / dpi)), ny = Math.max(1, Math.round(m.h / dpi));
  const cw = m.w / nx, ch = m.h / ny, x0 = m.x - m.w / 2, y0 = m.y - m.h / 2, N = 8;
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      let dentro = 0;
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) if (contem(x0 + (i + (a + 0.5) / N) * cw, y0 + (j + (b + 0.5) / N) * ch)) dentro++;
      if (dentro * 2 >= N * N) return true;
    }
  }
  return false;
}


// --- mira ao vivo: os outros jogadores veem a área enquanto alguém mira (a não ser no modo leve) ---
export const CANAL_MIRA_VIVA = "fichas-dnd/mira-viva";
const ehLeve = () => {
  try {
    const v = localStorage.getItem("fichas-dnd:modo");
    return v ? v === "leve" : localStorage.getItem("fichas-dnd:leve") === "1";
  } catch (e) { return false; }
};
// Quem mira: manda o ponto encaixado no máximo ~10 vezes por segundo, e só quando ele muda.
let envioViva = { ultimoQ: null, ultimaVez: 0, timer: null };
function enviarMiraViva(mira, Q) {
  const e = envioViva;
  if (e.ultimoQ && e.ultimoQ.x === Q.x && e.ultimoQ.y === Q.y) return;
  e.ultimoQ = { x: Q.x, y: Q.y };
  const mandar = () => {
    e.timer = null;
    e.ultimaVez = Date.now();
    OBR.broadcast.sendMessage(CANAL_MIRA_VIVA, { tipo: "mira", pid: OBR.player.id, forma: mira.forma, ft: mira.ft, larg: mira.larg, tokenId: mira.tokenId, Q: e.ultimoQ }, { destination: "REMOTE" }).catch(() => {});
  };
  const espera = 100 - (Date.now() - e.ultimaVez);
  if (espera <= 0) mandar();
  else if (!e.timer) e.timer = setTimeout(mandar, espera);
}
function encerrarMiraViva() {
  const e = envioViva;
  if (e.timer) clearTimeout(e.timer);
  const tinhaEnviado = e.ultimaVez > 0 || e.ultimoQ;
  envioViva = { ultimoQ: null, ultimaVez: 0, timer: null };
  if (tinhaEnviado) OBR.broadcast.sendMessage(CANAL_MIRA_VIVA, { tipo: "fim", pid: OBR.player.id }, { destination: "REMOTE" }).catch(() => {});
}
// Quem assiste: uma forma local por jogador que mira; some quando a mira acaba ou fica 3 s sem notícias.
const miras = new Map(); // pid -> { ocupado, ultimo, itemId, chave, ctx, timer, apagada }
async function apagarMiraViva(pid) {
  const v = miras.get(pid);
  if (!v) return;
  miras.delete(pid);
  v.apagada = true;
  clearTimeout(v.timer);
  if (v.itemId) { try { await OBR.scene.local.deleteItems([v.itemId]); } catch (e) { /* já apagada */ } }
}
async function tratarMiraViva(d, ehGM) {
  let v = miras.get(d.pid);
  if (!v) { v = { ocupado: false, ultimo: null, itemId: null, chave: "", ctx: null, timer: null, apagada: false }; miras.set(d.pid, v); }
  v.ultimo = d;
  clearTimeout(v.timer);
  v.timer = setTimeout(() => apagarMiraViva(d.pid), 3000);
  if (v.ocupado) return;
  v.ocupado = true;
  try {
    while (v.ultimo && !v.apagada) {
      const m = v.ultimo;
      v.ultimo = null;
      const chave = `${m.tokenId}|${m.forma}|${m.ft}|${m.larg || ""}`;
      if (chave !== v.chave) {
        // (Re)carrega o token de quem mira. Token escondido só aparece para o mestre.
        v.chave = chave;
        v.ctx = null;
        const [tok] = await OBR.scene.items.getItems([m.tokenId]);
        if (tok && (tok.visible !== false || ehGM())) {
          const dpi = await OBR.scene.grid.getDpi(), t = medidasDoToken(tok, dpi);
          v.ctx = { dpi, centro: { x: t.x, y: t.y }, caixa: { x0: t.x - t.w / 2, y0: t.y - t.h / 2, x1: t.x + t.w / 2, y1: t.y + t.h / 2 } };
        }
        if (v.itemId) { try { await OBR.scene.local.deleteItems([v.itemId]); } catch (e) { /* já apagada */ } v.itemId = null; }
      }
      if (!v.ctx || v.apagada) continue;
      const g = geometriaArea({ forma: m.forma, ft: m.ft, larg: m.larg }, m.Q, v.ctx);
      if (!v.itemId) {
        const cor = "#ff7a1a", item = buildPath().commands(g.cmds).position({ x: 0, y: 0 }).fillColor(cor).fillOpacity(0.18)
          .strokeColor(cor).strokeOpacity(0.9).strokeWidth(Math.max(v.ctx.dpi * 0.035, 3)).strokeDash([v.ctx.dpi * 0.2, v.ctx.dpi * 0.1])
          .layer("DRAWING").locked(true).disableHit(true).build();
        v.itemId = item.id;
        await OBR.scene.local.addItems([item]);
        if (v.apagada) { try { await OBR.scene.local.deleteItems([item.id]); } catch (e) { /* já apagada */ } }
      } else {
        await OBR.scene.local.updateItems([v.itemId], (its) => { for (const it of its) it.commands = g.cmds; });
      }
    }
  } catch (e) { /* a mira dos outros é só visual */ }
  v.ocupado = false;
}

// --- ferramenta de mira ---
let ctxMira = null, previa = null, previaOcupada = false, ultimoPonto = null, confirmando = false;
function lerMira() {
  try {
    const m = JSON.parse(localStorage.getItem(CHAVE_MIRA) || "null");
    return m && Date.now() - (m.t || 0) < 15 * 60 * 1000 ? m : null;
  } catch (e) { return null; }
}
async function limparPrevia() {
  encerrarMiraViva(); // a mira ao vivo dos outros também some
  const p = previa;
  previa = null;
  if (p) { try { await OBR.scene.local.deleteItems(p.ids); } catch (e) { /* já apagada */ } }
}
async function atualizarPrevia(P) {
  const mira = lerMira();
  if (!ctxMira || !mira || !P) return;
  ultimoPonto = P;
  if (previaOcupada) return;
  previaOcupada = true;
  try {
    while (ultimoPonto) {
      const bruto = ultimoPonto;
      ultimoPonto = null;
      const Q = pontoDeMira(mira, bruto, ctxMira);
      const dpi = ctxMira.dpi, g = geometriaArea(mira, Q, ctxMira);
      enviarMiraViva(mira, Q);
      const larg = dpi * 1.6, alt = dpi * 0.5, cor = "#ff7a1a";
      let ft = 0, meio = null;
      if (g.regua) {
        const { a, b } = g.regua;
        ft = Number((distanciaCasas(a, b, dpi, ctxMira.medicao) * FT_POR_CASA).toFixed(1));
        meio = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
      if (!previa) {
        const forma = buildPath().commands(g.cmds).position({ x: 0, y: 0 }).fillColor(cor).fillOpacity(0.22)
          .strokeColor(cor).strokeOpacity(1).strokeWidth(Math.max(dpi * 0.04, 3)).layer("DRAWING").locked(true).disableHit(true).build();
        const regua = buildPath().commands(PECA_VAZIA).position({ x: 0, y: 0 }).fillOpacity(0)
          .strokeColor("#ffffff").strokeOpacity(1).strokeWidth(Math.max(dpi * 0.035, 2.5)).strokeDash([dpi * 0.12, dpi * 0.08])
          .layer("ATTACHMENT").locked(true).disableHit(true).visible(false).build();
        const rotulo = buildText().textType("PLAIN").plainText("0 ft").width(larg).height(alt).fontSize(dpi * 0.3).fontWeight(800).lineHeight(1)
          .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0).fillColor("#ffffff").fillOpacity(1)
          .strokeColor("#000000").strokeOpacity(1).strokeWidth(Math.max(dpi * 0.03, 2))
          .position({ x: 0, y: 0 }).layer("TEXT").locked(true).disableHit(true).visible(false).build();
        previa = { ids: [forma.id, regua.id, rotulo.id] };
        await OBR.scene.local.addItems([forma, regua, rotulo]);
      }
      const ids = previa.ids;
      await OBR.scene.local.updateItems(ids, (its) => {
        for (const it of its) {
          if (it.id === ids[0]) it.commands = g.cmds;
          else if (it.id === ids[1]) { it.visible = !!g.regua; if (g.regua) it.commands = linha(g.regua.a, g.regua.b); }
          else {
            it.visible = !!g.regua;
            if (g.regua) { it.position = { x: meio.x - larg / 2, y: meio.y - alt - dpi * 0.06 }; it.text.plainText = `${ft} ft`; }
          }
        }
      });
    }
  } catch (e) { /* a prévia é só visual */ }
  previaOcupada = false;
}
async function sairDaMira() {
  localStorage.removeItem(CHAVE_MIRA);
  ctxMira = null;
  await limparPrevia();
  try { await OBR.tool.activateTool(FERRAMENTA_MOVER); } catch (e) { /* sem ferramenta */ }
}
async function ativarMira() {
  const mira = lerMira();
  if (!mira) {
    OBR.notification.show('Use "Rolar efeito" na ficha para escolher um efeito em área.', "INFO");
    try { await OBR.tool.activateTool(FERRAMENTA_MOVER); } catch (e) { /* sem ferramenta */ }
    return;
  }
  try {
    const [token] = await OBR.scene.items.getItems([mira.tokenId]);
    if (!token) throw new Error("o token de quem lança o efeito não está na cena");
    const dpi = await OBR.scene.grid.getDpi(), m = medidasDoToken(token, dpi);
    let medicao = "CHEBYSHEV";
    try { medicao = await OBR.scene.grid.getMeasurement(); } catch (e) { /* usa o padrão do Owlbear */ }
    ctxMira = { dpi, medicao, grade: await calibrarGrade(dpi), centro: { x: m.x, y: m.y }, caixa: { x0: m.x - m.w / 2, y0: m.y - m.h / 2, x1: m.x + m.w / 2, y1: m.y + m.h / 2 } };
    const dica = mira.forma === "cone" || mira.forma === "linha" ? `Mova o mouse para apontar ${mira.forma === "cone" ? "o cone" : "a linha"}` : "Mova o mouse para mirar";
    OBR.notification.show(`${dica}. Clique para confirmar, Esc cancela.`, "INFO");
  } catch (e) {
    OBR.notification.show("Não consegui iniciar a mira: " + (e.message || e), "ERROR");
    await sairDaMira();
  }
}
// Versão do que vai aos jogadores quando o mestre revela as rolagens do monstro: só os totais.
const rolagemPublicaArea = (r) => ({
  id: r.id, t: r.t, rodada: r.rodada, player: r.player, kind: r.kind, label: r.label, char: r.char,
  mode: "normal", faces: 20, oculto: true, d20: null, used: 0, mod: 0, total: 0, crit: false, semCritico: false, fumble: false,
  motivos: r.motivos, damage: (r.damage || []).map((d) => ({ type: d.type, total: d.total, efeito: d.efeito }))
});
async function confirmarMira(P) {
  const mira = lerMira();
  if (confirmando || !mira || !ctxMira || !P) return;
  confirmando = true;
  try {
    const dpi = ctxMira.dpi, g = geometriaArea(mira, pontoDeMira(mira, P, ctxMira), ctxMira);
    localStorage.removeItem(CHAVE_MIRA);
    await limparPrevia();
    try { await OBR.tool.activateTool(FERRAMENTA_MOVER); } catch (e) { /* sem ferramenta */ }
    // Tokens com ficha publicada que tenham ao menos uma casa com 50% ou mais dentro da área (menos quem lança o efeito).
    const itens = await OBR.scene.items.getItems((i) => i.type === "IMAGE" && i.metadata[ALVO_KEY] !== undefined && i.id !== mira.tokenId);
    const alvos = [];
    for (const it of itens) {
      const m = medidasDoToken(it, dpi);
      if (tokenAtingido(g.contem, m, dpi)) alvos.push({ tokenId: it.id, nome: nomeDoToken(it) });
    }
    const efeitoId = idCurto() + Date.now().toString(36);
    const rolagem = { ...mira.rolagem, id: efeitoId, t: Date.now() };
    const cd = mira.cd > 0 ? ` (CD ${mira.cd})` : "";
    rolagem.motivos = [
      `${NOMES_FORMA[mira.forma] || "Área"} de ${mira.ft} ft${mira.forma === "linha" ? ` por ${Math.max(5, Number(mira.larg) || 5)} ft de largura` : ""}. ${mira.save ? `Salvaguarda de ${mira.saveNome}${cd}.` : ""}`,
      alvos.length ? `Alvos: ${alvos.map((a) => a.nome).join(", ")}.` : "Nenhum token com ficha dentro da área."
    ];
    if (mira.niveis > 0) rolagem.motivos.push(`Usada ${mira.niveis} nível${mira.niveis > 1 ? "s" : ""} acima do normal.`);
    if (mira.monstro) {
      await OBR.broadcast.sendMessage(CANAL_ROLAGEM, rolagem, { destination: "LOCAL" });
      if (mira.monstro.revelarRolagens) await OBR.broadcast.sendMessage(CANAL_ROLAGEM, rolagemPublicaArea(rolagem), { destination: "REMOTE" });
    } else {
      await OBR.broadcast.sendMessage(CANAL_ROLAGEM, rolagem, { destination: "ALL" });
    }
    if (!alvos.length) { OBR.notification.show("Nenhum token com ficha dentro da área.", "WARNING"); return; }
    // Dados da animação (só o modo cinemático usa): tipo de dano que mais pesou, cor e de onde o efeito parte.
    const partes = (mira.rolagem.damage || []).filter((x) => !ehCuraTipo(x.type)).sort((x, y) => (y.total || 0) - (x.total || 0));
    const escala = mira.forma === "cone" || mira.forma === "linha" ? 1.3 : Math.max(1.2, Math.min(5, (mira.forma === "circulo" ? mira.ft / 5 : mira.ft / 10) * 0.9));
    await OBR.broadcast.sendMessage(CANAL_AREA, {
      anim: { tipo: tipoDanoChave(partes[0] && partes[0].type) || "", cor: corDoDano(partes[0] && partes[0].type), de: mira.tokenId, origem: g.origem, escala },
      efeitoId, nomeEfeito: mira.nomeEfeito, origem: mira.origem,
      damage: (mira.rolagem.damage || []).filter((d) => !ehCuraTipo(d.type)).map((d) => ({ type: d.type, total: Math.max(0, d.total) })),
      save: mira.save ? { k: mira.save, nome: mira.saveNome, cd: mira.cd } : null, alvos
    }, { destination: "ALL" });
  } catch (e) {
    OBR.notification.show("Não consegui lançar o efeito: " + (e.message || e), "ERROR");
  } finally { confirmando = false; }
}

// Chamado uma vez pela página de fundo: registra a ferramenta, recebe os anúncios e mantém a marcação e o selo.
export function iniciarEfeitosArea(obterGM) {
  const sala = OBR.room.id;
  // Registro da ferramenta de mira. O resultado fica em CHAVE_STATUS_MIRA para o app saber se deu certo.
  const status = (s) => { try { localStorage.setItem(CHAVE_STATUS_MIRA, s); } catch (e) { /* sem armazenamento */ } };
  const msgErro = (e) => String((e && e.message) || e || "erro desconhecido").slice(0, 160);
  status("registrando");
  (async () => {
    let erroFerramenta = null;
    try {
      await OBR.tool.create({ id: FERRAMENTA_AREA, icons: [{ icon: "/icon.svg", label: "Efeito em área" }], defaultMode: MODO_MIRA, onClick: () => true });
    } catch (e) { erroFerramenta = msgErro(e); }
    try {
      await OBR.tool.createMode({
        id: MODO_MIRA,
        icons: [{ icon: "/icon.svg", label: "Mirar efeito em área", filter: { activeTools: [FERRAMENTA_AREA] } }],
        cursors: [{ cursor: "crosshair" }],
        onActivate: () => { ativarMira(); },
        onDeactivate: () => { if (!confirmando) localStorage.removeItem(CHAVE_MIRA); ctxMira = null; limparPrevia(); },
        onToolMove: (ctx, ev) => { atualizarPrevia(ev.pointerPosition); },
        onToolClick: (ctx, ev) => { confirmarMira(ev.pointerPosition); },
        onKeyDown: (ctx, ev) => { if (ev.key === "Escape") sairDaMira(); }
      });
      // Se a ferramenta já existia de antes, o erro do create é esperado; qualquer outro erro é mostrado ao usuário.
      status(erroFerramenta && !/exist|already|duplic|regist/i.test(erroFerramenta) ? "erro: ferramenta: " + erroFerramenta : "ok");
    } catch (e) {
      status("erro: modo: " + msgErro(e) + (erroFerramenta ? " / ferramenta: " + erroFerramenta : ""));
    }
  })();

  OBR.broadcast.onMessage(CANAL_AREA, (evento) => {
    const d = evento.data;
    if (!d || !d.efeitoId || !Array.isArray(d.alvos)) return;
    if (d.anim && modoCinematico()) animarArea(d, obterGM()).catch(() => {}); // nos outros modos não custa nada
    const meus = meusTokens(sala), lista = lerPend(sala);
    let novos = 0;
    for (const a of d.alvos) {
      if (!a || !a.tokenId) continue;
      desenharMarcaArea(d.efeitoId, a.tokenId, obterGM());
      const pid = `${d.efeitoId}_${a.tokenId}`;
      if (!meus.has(a.tokenId) || lista.some((p) => p.pid === pid)) continue;
      lista.push({
        pid, efeitoId: d.efeitoId, tokenId: a.tokenId, rollId: `${d.efeitoId}-${a.tokenId}`, alvoNome: String(a.nome || "Token").slice(0, 80),
        nomeEfeito: String(d.nomeEfeito || "Efeito em área").slice(0, 80), origem: String(d.origem || "").slice(0, 80),
        partes: (d.damage || []).map((x) => ({ type: String(x.type || ""), total: Math.max(0, Math.floor(Number(x.total) || 0)) })),
        save: d.save || null, t: Date.now()
      });
      novos++;
    }
    if (novos) {
      gravarPend(sala, lista);
      try { OBR.action.open(); } catch (e) { /* sem ação */ }
    }
  });
  // Mira dos outros jogadores, ao vivo (quem está no modo leve não desenha).
  OBR.broadcast.onMessage(CANAL_MIRA_VIVA, (evento) => {
    const d = evento.data;
    if (!d || !d.pid) return;
    if (d.tipo === "fim") { apagarMiraViva(d.pid); return; }
    if (d.tipo !== "mira" || !d.Q || !Number.isFinite(d.Q.x) || !Number.isFinite(d.Q.y) || !Number.isFinite(d.ft) || ehLeve()) return;
    tratarMiraViva(d, obterGM);
  });
  OBR.broadcast.onMessage(CANAL_AREA_FIM, (evento) => {
    const d = evento.data;
    if (d && d.efeitoId && d.tokenId) apagarMarcaArea(d.efeitoId, d.tokenId);
  });
  try { OBR.action.setBadgeText(undefined).catch(() => {}); } catch (e) { /* limpa selo de versões antigas */ }
  // Depois de recarregar a página, refaz a marcação dos alvos que ainda esperam resposta aqui.
  OBR.scene.isReady().then((ok) => { if (ok) for (const p of lerPend(sala)) desenharMarcaArea(p.efeitoId, p.tokenId, obterGM()); }).catch(() => {});
}
