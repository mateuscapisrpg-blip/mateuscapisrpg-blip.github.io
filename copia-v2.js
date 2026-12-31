// Cópia da ficha guardada no token, para o jogador continuar em outro aparelho.
// O token é o ponto de encontro. Só um aparelho controla a ficha por vez: quem usa "Recuperar ficha"
// assume, e o aparelho anterior mantém a ficha, mas desvinculada do token.
export const COPIA_KEY = "fichas-dnd/copia"; // no token: { v, ativo, donos, nomes, nome, ficha, vinc }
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

// Identifica este navegador (o mesmo jogador pode ter vários).
function aparelho() {
  let id = localStorage.getItem("fichas-dnd:aparelho");
  if (!id) { id = Math.random().toString(36).slice(2, 12); localStorage.setItem("fichas-dnd:aparelho", id); }
  return id;
}

// O controle passou para outro aparelho: a ficha continua na lista daqui, só que desvinculada do token.
function ceder(fichaId) {
  const lista = ler(STORE, []);
  const saem = lista.filter((x) => x.id === fichaId || x.pai === fichaId);
  const tokens = new Set(saem.map((x) => x.tokenId).filter(Boolean));
  if (!tokens.size) return null;
  localStorage.setItem(STORE, JSON.stringify(lista.map((x) => saem.includes(x) ? { ...x, tokenId: null } : x)));
  // avisos de efeito em área que esperavam resposta aqui passam a valer só no outro aparelho
  for (const k of Object.keys(localStorage).filter((k) => k.startsWith("fichas-dnd:pend:"))) {
    const pend = ler(k, []);
    const resto = pend.filter((p) => !tokens.has(p.tokenId));
    if (resto.length !== pend.length) localStorage.setItem(k, JSON.stringify(resto));
  }
  return saem.find((x) => x.id === fichaId);
}

let ocupado = false, avisou = false;
export async function sincronizarCopias(OBR) {
  if (ocupado) return;
  ocupado = true;
  try {
    // Sem a lista salva (navegador limpo ou erro de leitura) nada é apagado nem enviado.
    const lista = ler(STORE, null);
    if (!Array.isArray(lista) || !(await OBR.scene.isReady())) return;
    const estado = ler(ESTADO, {});
    const quem = await eu(OBR);
    const comToken = lista.filter((c) => !c.pai && c.tokenId);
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
      if (copia && copia.ativo && copia.ativo !== aparelho()) {
        const saiu = ceder(c.id);
        delete estado[k]; // sem isso, o vínculo desfeito aqui faria a cópia ser removida do token
        if (saiu) OBR.notification.show(`${saiu.name} foi desvinculada do token: outro aparelho assumiu. Use "Recuperar ficha" para retomar.`, "INFO");
        continue;
      }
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
          ativo: (copia && copia.ativo) || aparelho(),
          donos: [...new Set([...((copia && copia.donos) || []), quem.id])].slice(-6),
          nomes: [...new Set([...((copia && copia.nomes) || []), quem.nome])].slice(-6),
          nome: c.name, ...local
        };
        try {
          await OBR.scene.items.updateItems([c.tokenId], (its) => {
            for (const it of its) {
              const agora = it.metadata[COPIA_KEY];
              if (!agora || !agora.ativo || agora.ativo === nova.ativo) it.metadata[COPIA_KEY] = nova;
            }
          });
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
  const quem = await eu(OBR);
  if (!copia || !minha(copia, quem)) return null;
  // Assume o controle antes de trazer a ficha; sem permissão no token, falha e nada muda.
  const nova = {
    ...copia, v: copia.v + 1, ativo: aparelho(),
    donos: [...new Set([...(copia.donos || []), quem.id])].slice(-6),
    nomes: [...new Set([...(copia.nomes || []), quem.nome])].slice(-6)
  };
  await OBR.scene.items.updateItems([tokenId], (its) => { for (const it of its) it.metadata[COPIA_KEY] = nova; });
  const gravada = gravarLocal(copia, item);
  const estado = ler(ESTADO, {});
  estado[copia.ficha.id + "|" + tokenId] = { v: nova.v, h: assinatura(gravada) };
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
