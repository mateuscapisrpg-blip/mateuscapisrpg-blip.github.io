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
// A cor do projétil vem do tipo de dano do ataque.
export const CORES_DANO = {
  "ácido": "#8bd43a", "contundente": "#c2a98a", "cortante": "#e3e3ea", "elétrico": "#f2e14c",
  "energético": "#e05cf0", "frio": "#7fd3ff", "fogo": "#ff7a2a", "necrótico": "#9b4fd0",
  "perfurante": "#c0c4cc", "psíquico": "#ff7ad9", "radiante": "#ffe9a0", "trovejante": "#6d7cff", "venenoso": "#4fc04a"
};
export const COR_CURA = "#4ade80";
export const corDoDano = (tipo) => CORES_DANO[tipoDanoChave(tipo)] || "#ffffff";

// Centro do token na cena (mesma conta usada para posicionar a barra de vida).
function centroDoToken(item, dpi) {
  const ehImagem = item.type === "IMAGE";
  const g = (ehImagem && item.grid) || { dpi, offset: { x: 0, y: 0 } };
  const f = dpi / (g.dpi || dpi);
  const largura = (ehImagem ? item.image.width : dpi) * f * Math.abs(item.scale.x);
  const altura = (ehImagem ? item.image.height : dpi) * f * Math.abs(item.scale.y);
  const esquerda = item.position.x - ((g.offset && g.offset.x) || 0) * f * item.scale.x;
  const topo = item.position.y - ((g.offset && g.offset.y) || 0) * f * item.scale.y;
  return { x: esquerda + largura / 2, y: topo + altura / 2 };
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let animacoesAtivas = 0;
const circuloLocal = (centro, raio, cor, opFill, opLinha, larguraLinha) =>
  buildPath().commands(comandosCirculo(raio * 2)).position({ x: centro.x - raio, y: centro.y - raio })
    .fillColor(cor).fillOpacity(opFill).strokeColor(cor).strokeOpacity(opLinha).strokeWidth(larguraLinha)
    .layer("ATTACHMENT").locked(true).disableHit(true).build();

// d = { de, para, cor, resultado }: ids dos tokens e o resultado ("acertou", "errou", "dano", "cura" ou "sem_ficha").
// Token escondido só aparece na animação para o mestre.
export async function animarAtaque(d, souGM) {
  if (animacoesAtivas >= 6) return;
  const itens = await OBR.scene.items.getItems([d.de, d.para]);
  const o = itens.find((i) => i.id === d.de), t = itens.find((i) => i.id === d.para);
  if (!o || !t) return;
  if (!souGM && (o.visible === false || t.visible === false)) return;
  const dpi = await OBR.scene.grid.getDpi();
  const p0 = centroDoToken(o, dpi), p1 = centroDoToken(t, dpi);
  const dx = p1.x - p0.x, dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist, uy = dy / dist;
  const errou = d.resultado === "errou";
  // Erro: o projétil passa ao lado do alvo e some.
  const pf = errou ? { x: p1.x + ux * dpi * 0.9 - uy * dpi * 0.3, y: p1.y + uy * dpi * 0.9 + ux * dpi * 0.3 } : p1;
  const dur = Math.min(700, Math.max(300, 250 + (dist / dpi) * 55));
  const cor = d.cor || "#ffffff";
  const R = dpi * 0.2, r = dpi * 0.1;
  const glow = circuloLocal(p0, R, cor, 0.3, 0, 0);
  const nucleo = circuloLocal(p0, r, cor, 1, 1, Math.max(dpi * 0.02, 1.5));
  const ids = [glow.id, nucleo.id];
  const comImpacto = d.resultado === "acertou" || d.resultado === "dano" || d.resultado === "cura";
  const raioAnel = dpi * 0.15;
  const anel = comImpacto ? circuloLocal(p1, raioAnel, cor, 0.35, 1, Math.max(dpi * 0.035, 2)) : null;
  animacoesAtivas++;
  try {
    await OBR.scene.local.addItems([glow, nucleo]);
    const t0 = Date.now();
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / dur);
      const e = 0.4 * k + 0.6 * k * k;
      const x = p0.x + (pf.x - p0.x) * e, y = p0.y + (pf.y - p0.y) * e;
      const apagar = errou && k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      await OBR.scene.local.updateItems(ids, (its) => {
        for (const it of its) {
          const rr = it.id === glow.id ? R : r;
          it.position = { x: x - rr, y: y - rr };
          it.style.fillOpacity = (it.id === glow.id ? 0.3 : 1) * apagar;
          it.style.strokeOpacity = it.id === glow.id ? 0 : apagar;
        }
      });
      if (k >= 1) break;
      await espera(33);
    }
    if (anel) {
      await OBR.scene.local.deleteItems(ids).catch(() => {});
      await OBR.scene.local.addItems([anel]);
      const t1 = Date.now(), durAnel = 280;
      for (;;) {
        const k = Math.min(1, (Date.now() - t1) / durAnel);
        const sc = 1 + k * 2.4;
        await OBR.scene.local.updateItems([anel.id], (its) => {
          for (const it of its) {
            it.scale = { x: sc, y: sc };
            it.position = { x: p1.x - raioAnel * sc, y: p1.y - raioAnel * sc };
            it.style.strokeOpacity = 1 - k;
            it.style.fillOpacity = 0.35 * (1 - k);
          }
        });
        if (k >= 1) break;
        await espera(33);
      }
    }
  } finally {
    animacoesAtivas--;
    try { await OBR.scene.local.deleteItems(anel ? [...ids, anel.id] : ids); } catch (e) { /* já apagados */ }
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
