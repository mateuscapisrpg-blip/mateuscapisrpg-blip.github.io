// Cópia da ficha guardada no token, para o jogador continuar em outro aparelho.
// O token é o ponto de encontro: cada aparelho envia o que mudou e recebe o que mudou nos outros.
export const COPIA_KEY = "fichas-dnd/copia"; // no token: { v, donos, nomes, nome, ficha, vinc }
const STORE = "fichas-dnd:personagens";
const ESTADO = "fichas-dnd:copia"; // neste aparelho: { "ficha|token": { v, h } }

const ler = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch (e) { return padrao; } };
// Texto estável (chaves em ordem), para saber se duas fichas são iguais.
const texto = (x) => JSON.stringify(x, (k, v) => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((c) => [c, v[c]])) : v);
const resumo = (t) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return t.length + ":" + h; };

// O que vai no token: a ficha (a imagem vem do próprio token) e as invocações vinculadas a ela.
function pacote(c, lista) {
  const { token, tokenId, ...ficha } = c;
  return { ficha, vinc: lista.filter((x) => x.pai === c.id) };
}
const assinatura = (p) => resumo(texto({ ficha: p.ficha, vinc: p.vinc || [] }));

async function eu(OBR) {
  return { id: OBR.player.id, nome: String(await OBR.player.getName()).trim().toLowerCase() };
}
// O ID do Owlbear identifica o jogador; o nome ajuda quem entra sem conta em outro aparelho.
const minha = (copia, quem) => (copia.donos || []).includes(quem.id) || (copia.nomes || []).includes(quem.nome);

const tokenDaFicha = (item) => ({
  image: { width: item.image.width, height: item.image.height, mime: item.image.mime, url: item.image.url },
  grid: { dpi: item.grid.dpi, offset: { x: item.grid.offset.x, y: item.grid.offset.y } },
  nome: item.name || ""
});

// Coloca no aparelho a ficha (e as invocações) que veio do token.
function gravarLocal(copia, item) {
  const lista = ler(STORE, []);
  const id = copia.ficha.id;
  const antiga = lista.find((x) => x.id === id);
  const ficha = { ...copia.ficha, tokenId: item.id, token: (antiga && antiga.token) || tokenDaFicha(item) };
  const vinc = copia.vinc || [];
  const ids = new Set(vinc.map((x) => x.id));
  const nova = lista.filter((x) => !ids.has(x.id) && !(x.pai === id));
  const pos = nova.findIndex((x) => x.id === id);
  if (pos < 0) nova.push(ficha); else nova[pos] = ficha;
  nova.push(...vinc);
  localStorage.setItem(STORE, JSON.stringify(nova));
  return pacote(ficha, nova);
}

// ---- fim do vínculo ----
const SALAS = "fichas-dnd:salas"; // neste aparelho: { ficha: { t: token, s: sala em que ele foi visto } }
const vistos = new Set(), faltas = new Map(); // tokens já vistos na cena aberta

// Chamar quando a cena fecha ou troca: um token que ficou em outra cena não conta como apagado.
export function trocouDeCena() { vistos.clear(); faltas.clear(); }

async function soltarVinculos(OBR) {
  const com = ler(STORE, []).filter((c) => c.tokenId);
  if (!com.length) return;
  const presentes = new Set((await OBR.scene.items.getItems(com.map((c) => c.tokenId))).map((i) => i.id));
  const salas = ler(SALAS, {}), soltar = new Map();
  for (const c of com) {
    const reg = salas[c.id];
    if (reg && reg.t === c.tokenId && reg.s !== OBR.room.id) soltar.set(c.id, c.tokenId); // outra mesa
    else if (presentes.has(c.tokenId)) {
      vistos.add(c.tokenId); faltas.delete(c.tokenId);
      salas[c.id] = { t: c.tokenId, s: OBR.room.id };
    } else if (vistos.has(c.tokenId)) {
      // sumiu da cena em que estava: confirma em dois ciclos antes de considerar apagado
      const n = (faltas.get(c.tokenId) || 0) + 1;
      faltas.set(c.tokenId, n);
      if (n >= 2) soltar.set(c.id, c.tokenId);
    }
  }
  if (soltar.size) {
    const lista = ler(STORE, []).map((c) => soltar.get(c.id) === c.tokenId ? { ...c, tokenId: null } : c);
    localStorage.setItem(STORE, JSON.stringify(lista));
    const estado = ler(ESTADO, {});
    for (const [id, token] of soltar) { delete salas[id]; delete estado[id + "|" + token]; } // a cópia fica no token
    localStorage.setItem(ESTADO, JSON.stringify(estado));
  }
  localStorage.setItem(SALAS, JSON.stringify(salas));
}

let ocupado = false, avisou = false;
export async function sincronizarCopias(OBR) {
  if (ocupado) return;
  ocupado = true;
  try {
    // Sem a lista salva (navegador limpo ou erro de leitura) nada é apagado nem enviado.
    const lista = ler(STORE, null);
    if (!Array.isArray(lista) || !(await OBR.scene.isReady())) return;
    await soltarVinculos(OBR);
    const estado = ler(ESTADO, {});
    const quem = await eu(OBR);
    const comToken = ler(STORE, []).filter((c) => !c.pai && c.tokenId);
    const validas = new Set(comToken.map((c) => c.id + "|" + c.tokenId));
    const velhas = Object.keys(estado).filter((k) => !validas.has(k));
    const ids = [...new Set([...comToken.map((c) => c.tokenId), ...velhas.map((k) => k.split("|")[1])])];
    if (!ids.length) return;
    const itens = new Map((await OBR.scene.items.getItems(ids)).map((i) => [i.id, i]));

    // Ficha apagada ou desvinculada: tira a cópia que ficou no token antigo.
    for (const k of velhas) {
      const [fichaId, tokenId] = k.split("|");
      const item = itens.get(tokenId);
      if (!item) continue; // token de outra cena: fica para quando ela for aberta
      const copia = item.metadata[COPIA_KEY];
      if (copia && copia.ficha && copia.ficha.id === fichaId && minha(copia, quem)) {
        await OBR.scene.items.updateItems([tokenId], (its) => { for (const it of its) delete it.metadata[COPIA_KEY]; });
      }
      delete estado[k];
    }

    for (const c of comToken) {
      const item = itens.get(c.tokenId);
      if (!item) continue;
      const k = c.id + "|" + c.tokenId;
      const copia = item.metadata[COPIA_KEY];
      if (copia && (!minha(copia, quem) || !copia.ficha || copia.ficha.id !== c.id)) continue; // de outra pessoa
      // relê: a ficha pode ter mudado enquanto esperávamos o mapa
      const atual = ler(STORE, []);
      const ficha = atual.find((x) => x.id === c.id);
      if (!ficha) continue;
      const local = pacote(ficha, atual);
      const h = assinatura(local);
      const antes = estado[k];
      if (copia && copia.v > (antes ? antes.v : 0)) {
        // Outro aparelho gravou depois do nosso último contato: vale o que está no token.
        estado[k] = { v: copia.v, h: assinatura(gravarLocal(copia, item)) };
      } else if (!copia || !antes || antes.h !== h) {
        const v = Math.max(copia ? copia.v : 0, antes ? antes.v : 0) + 1;
        const nova = {
          v,
          donos: [...new Set([...((copia && copia.donos) || []), quem.id])].slice(-6),
          nomes: [...new Set([...((copia && copia.nomes) || []), quem.nome])].slice(-6),
          nome: c.name, ...local
        };
        try {
          await OBR.scene.items.updateItems([c.tokenId], (its) => { for (const it of its) it.metadata[COPIA_KEY] = nova; });
          estado[k] = { v, h };
        } catch (e) {
          if (!avisou) { avisou = true; OBR.notification.show("Não consegui guardar a cópia da ficha no token.", "WARNING"); }
        }
      }
    }
    localStorage.setItem(ESTADO, JSON.stringify(estado));
  } catch (e) {
    /* cena trocando: tenta de novo no próximo ciclo */
  } finally {
    ocupado = false;
  }
}

// Fichas deste jogador que estão guardadas em tokens da cena aberta.
export async function listarCopias(OBR) {
  const quem = await eu(OBR);
  const itens = await OBR.scene.items.getItems((i) => !!i.metadata[COPIA_KEY]);
  return itens.filter((i) => minha(i.metadata[COPIA_KEY], quem) && i.metadata[COPIA_KEY].ficha)
    .map((i) => ({ tokenId: i.id, nome: i.metadata[COPIA_KEY].nome || i.name, vinculadas: (i.metadata[COPIA_KEY].vinc || []).length }));
}

export async function recuperarCopia(OBR, tokenId) {
  const [item] = await OBR.scene.items.getItems([tokenId]);
  const copia = item && item.metadata[COPIA_KEY];
  if (!copia || !minha(copia, await eu(OBR))) return null;
  const gravada = gravarLocal(copia, item);
  const estado = ler(ESTADO, {});
  estado[copia.ficha.id + "|" + tokenId] = { v: copia.v, h: assinatura(gravada) };
  localStorage.setItem(ESTADO, JSON.stringify(estado));
  return gravada.ficha;
}

// Para o mestre: a ficha (e as invocações) guardada num token, com a imagem do próprio token.
export async function fichasDoToken(OBR, tokenId) {
  const [item] = await OBR.scene.items.getItems([tokenId]);
  const copia = item && item.metadata[COPIA_KEY];
  if (!copia || !copia.ficha) return [];
  return [{ ...copia.ficha, token: tokenDaFicha(item) }, ...(copia.vinc || [])];
}
