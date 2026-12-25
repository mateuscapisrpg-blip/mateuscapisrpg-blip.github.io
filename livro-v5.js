// Converte um arquivo de bestiário (JSON com a lista "monster") para o formato usado na extensão.
// A conversão acontece só neste navegador; nada é enviado nem publicado.
const TIPOS = { acid: "ácido", bludgeoning: "contundente", slashing: "cortante", lightning: "elétrico", force: "energético", cold: "frio", fire: "fogo", necrotic: "necrótico", piercing: "perfurante", psychic: "psíquico", radiant: "radiante", thunder: "trovejante", poison: "venenoso" };
const TAM = { T: "Tiny", S: "Small", M: "Medium", L: "Large", H: "Huge", G: "Gargantuan" };
const ALIN = { L: "Lawful", N: "Neutral", C: "Chaotic", G: "Good", E: "Evil", U: "Unaligned", A: "Any alignment" };
const ATK = { m: "Melee", r: "Ranged", mw: "Melee Weapon", rw: "Ranged Weapon", ms: "Melee Spell", rs: "Ranged Spell" };
const ABIL = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const maiusc = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

const umaVez = (t) => String(t)
  .replace(/\{@atkr? ([^}]+)\}/g, (_, c) => c.split(",").map((k) => ATK[k] || k).join(" or ") + " Attack:")
  .replace(/\{@actSave ([^}]+)\}/g, (_, c) => (ABIL[c.trim().toLowerCase()] || c) + " Saving Throw:")
  .replace(/\{@actSaveFail\}/g, "Failure:").replace(/\{@actSaveSuccess\}/g, "Success:").replace(/\{@actSaveSuccessOrFail\}/g, "Success or Failure:")
  .replace(/\{@actTrigger\}/g, "Trigger:").replace(/\{@actResponse[^}]*\}/g, "Response:")
  .replace(/\{@hom\}/g, "Hit or Miss: ").replace(/\{@h\}/g, "Hit: ").replace(/\{@hit \+?(-?\d+)[^}]*\}/g, "+$1").replace(/\{@dc (\d+)[^}]*\}/g, "DC $1")
  .replace(/\{@recharge ?(\d?)\}/g, (_, n) => (n && n !== "6" ? `(Recharge ${n}-6)` : "(Recharge 6)"))
  .replace(/\{@\w+ ([^{}]*)\}/g, (_, c) => { const p = c.split("|"); return p[2] || p[0]; });
// Há marcações dentro de marcações: repete até não sobrar nenhuma.
const limpar = (t) => { let a = String(t), b = umaVez(a); while (a !== b) { a = b; b = umaVez(a); } return b; };

function textos(e) {
  if (typeof e === "string") return [limpar(e)];
  if (Array.isArray(e)) return e.flatMap(textos);
  if (!e) return [];
  const corpo = textos(e.entries || e.items || e.entry || []);
  return e.name ? [`${limpar(e.name)} ${corpo.join(" ")}`] : corpo;
}

const defesas = (l) => (l || []).map((x) => {
  if (typeof x === "string") return x;
  const dentro = x.resist || x.immune || x.vulnerable || x.conditionImmune;
  return dentro ? `${defesas(dentro)} ${x.note || ""}`.trim() : x.special || "";
}).map((t) => maiusc(limpar(t))).join("; ");

// Deixa a expressão de dano só com o que a extensão sabe rolar (dados e números). O que não der para
// ler (ex.: "PB", "nível da magia") vale 0 e é descartado, em vez de perder o ataque inteiro.
function expressaoDano(texto) {
  const termos = String(texto).replace(/\s/g, "").replace(/−/g, "-").match(/[+-]?[^+-]+/g) || [];
  const bons = termos.filter((t) => /^[+-]?(\d*d\d+|\d+)$/i.test(t)).map((t, i) => (i === 0 ? t.replace(/^\+/, "") : /^[+-]/.test(t) ? t : "+" + t));
  return bons.length ? bons.join("") : "0";
}

// Plano B para textos sem a marcação {@damage}: lê "... Hit: 1d8 + 3 + o nível da magia Piercing damage".
function danosPeloTexto(bruto) {
  const texto = limpar(bruto);
  const i = texto.search(/Hit(?: or Miss)?:\s*/);
  const parte = (i >= 0 ? texto.slice(i) : texto).replace(/,? or [^.]*? damage (?:if|when)[^.]*/i, "");
  const re = new RegExp(`([^.;]*?)\\b(${Object.keys(TIPOS).join("|")})\\b\\s+damage`, "gi");
  const saida = [];
  for (const m of parte.matchAll(re)) {
    const exprs = m[1].match(/(?:\d*d\d+|\d+)(?:\s*[+\-−]\s*(?:\d*d\d+|\d+))*/gi) || [];
    // Sem nenhum número e com frase longa, é texto corrido ("... causa dano de fogo ou psíquico"), não uma fórmula de dano.
    if (!exprs.length && m[1].trim().length > 40) continue;
    const expr = exprs.find((x) => /d/i.test(x)) || exprs[0] || "0";
    saida.push({ d: expressaoDano(expr), t: TIPOS[m[2].toLowerCase()] || "" });
  }
  // Várias linhas sem nenhum valor legível são só texto corrido: vira um único dano 0, sem tipo.
  if (saida.length > 1 && saida.every((x) => x.d === "0")) return [{ d: "0", t: "" }];
  return saida;
}

// Último plano: dano com a marcação {@damage} mas sem tipo reconhecido ("dano do tipo escolhido").
function danosSemTipo(bruto) {
  return [...String(bruto).matchAll(/\{@damage ([^}|]+)[^}]*\}/g)].map((m) => ({ d: expressaoDano(limpar(m[1])), t: "" }));
}

function ataque(a) {
  const bruto = (a.entries || []).filter((x) => typeof x === "string").join(" ");
  const acerto = bruto.match(/\{@hit \+?(-?\d+)/);
  const comRolagem = /\{@atkr? |\{@hit |\{@h\}|\{@hom\}/.test(bruto);
  const comSalvaguarda = /\{@actSave|\{@dc /.test(bruto);
  const area = !acerto && !comRolagem && comSalvaguarda;
  // Só é ataque quem tem rolagem de ataque ou salvaguarda com dano no texto ("Spellcasting" e afins ficam de fora).
  if (!comRolagem && !(comSalvaguarda && /damage/i.test(bruto))) return null;
  // Ignora o dano alternativo (ex.: arma usada com as duas mãos).
  const base = bruto.replace(/,? or \d+ \(\{@damage [^}]+\}\) \w+ damage (if|when)[^.]*/g, "");
  let dn = [...base.matchAll(/(?:\{@damage ([^}|]+)[^}]*\}\)|\{@h\}(\d+)) (\w+) damage/gi)]
    .map((m) => ({ d: expressaoDano(m[1] || m[2]), t: TIPOS[m[3].toLowerCase()] || "" }));
  if (!dn.length) dn = danosPeloTexto(bruto);
  if (!dn.length) dn = danosSemTipo(bruto);
  if (!dn.length) dn = [{ d: "0", t: "" }]; // não deu para ler o dano: entra com 0, para o ataque não se perder
  return { n: limpar(a.name), h: acerto ? Number(acerto[1]) : 0, a: area ? 1 : 0, dn };
}


// ---- Efeitos em área ----
// Reconhece, no texto de uma ação, um efeito em área com salvaguarda e dano: forma (cone, linha, esfera/raio ou cubo), tamanho em ft,
// salvaguarda, CD e os danos de quem falha. Emanações e áreas sem forma clara ficam de fora (continuam como ataques).
const SALV = { strength: "for", dexterity: "des", constitution: "con", intelligence: "int", wisdom: "sab", charisma: "car" };
const FT = "(\\d+)[- ]?(?:foot|feet|ft\\.?)";
const UN = "(?:foot|feet|ft\\.?)";
// Linha: devolve [comprimento, largura] em ft ou null.
function linhaArea(t) {
  const pats = [
    [`(\\d+)[- ]?${UN}[- ]long,?\\s*(?:and\\s*)?(\\d+)[- ]?${UN}[- ]wide\\s+line`, false],
    [`(\\d+)[- ]?${UN}[- ]wide\\s+line\\s+that\\s+is\\s+(\\d+)[- ]?${UN}[- ]?\\s*long`, true],
    [`line\\s+that\\s+is\\s+(\\d+)\\s*${UN}\\s+long\\s+and\\s+(\\d+)\\s*${UN}\\s+wide`, false],
    [`(\\d+)[- ]?${UN}\\s+line\\s+that\\s+is\\s+(\\d+)\\s*${UN}\\s+wide`, false]
  ];
  for (const [p, invertido] of pats) {
    const m = t.match(new RegExp(p, "i"));
    if (m) { const a = Number(m[1]), b = Number(m[2]); return invertido ? [b, a] : [a, b]; }
  }
  return null;
}
// Devolve [forma, tamanho em ft, largura em ft (só linha)] ou null.
export function formaArea(t) {
  const l = linhaArea(t);
  if (l) return ["linha", l[0], Math.max(5, l[1])];
  if (/\bLine\b/.test(t) && new RegExp(FT + "[- ]long", "i").test(t)) return null;
  let m = t.match(new RegExp(FT + "(?:-long)?\\s+(?:\\[?[A-Za-z ]*?\\]?\\s*)?cone\\b", "i"));
  if (m) return ["cone", Number(m[1])];
  m = t.match(new RegExp(FT + "[- ]radius(?:,\\s*\\d+[- ]?(?:foot|feet|ft\\.?)[- ](?:high|tall))?\\s*(?:sphere|cylinder|circle|emanation)?", "i"));
  if (m && /sphere|cylinder|circle|radius/i.test(t) && !/emanation/i.test(t)) return ["circulo", Number(m[1])];
  m = t.match(new RegExp(FT + "\\s+cube\\b", "i"));
  if (m) return ["quadrado", Number(m[1])];
  return null;
}
// Só o dano de quem falha na salvaguarda (o resultado do sucesso, em geral "metade", vem depois).
function danosArea(t) {
  const corte = t.search(/\bSuccess:|On a successful save|\bOn a success\b|,? or half as much/);
  const parte = corte >= 0 ? t.slice(0, corte) : t;
  const saida = [];
  for (const m of parte.matchAll(/\d+\s*\(\s*([^)]*?\d*d\d+[^)]*?)\s*\)\s+(\w+)\s+damage/gi)) {
    const tipo = TIPOS[m[2].toLowerCase()];
    if (tipo) saida.push({ d: expressaoDano(m[1]), t: tipo });
  }
  if (!saida.length) { // "28 (8d6) damage of the type chosen...": o tipo é escolhido depois
    for (const m of parte.matchAll(/\d+\s*\(\s*([^)]*?\d*d\d+[^)]*?)\s*\)\s+damage\b/gi)) saida.push({ d: expressaoDano(m[1]), t: "" });
  }
  return saida;
}
export function areaDoTexto(nome, texto) {
  const f = formaArea(texto);
  if (!f) return null;
  const ms = texto.match(/\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving throw/i);
  if (!ms) return null;
  const dn = danosArea(texto);
  if (!dn.length) return null;
  const mc = texto.match(/\bDC\s*(\d+)/);
  const r = { n: nome, f: f[0], t: f[1], s: SALV[ms[1].toLowerCase()], c: mc ? Number(mc[1]) : 0, dn };
  if (f[2]) r.w = f[2];
  return r;
}
// Efeitos em área de um monstro do 5etools: ações, ações bônus, reações e ações lendárias (sem rolagem de ataque).
function areasDoMonstro(m) {
  const saida = [], vistos = new Set();
  for (const lista of [m.action, m.bonus, m.reaction, m.legendary]) {
    for (const a of lista || []) {
      if (/\{@atkr? |\{@hit /.test(JSON.stringify(a.entries || []))) continue;
      const nome = limpar(a.name || "");
      const r = areaDoTexto(nome, textos(a.entries).join(" "));
      if (r && !vistos.has(nome)) { saida.push(r); vistos.add(nome); }
    }
  }
  return saida;
}

// Aceita o arquivo do 5etools em qualquer um destes formatos: { monster: [...] }, uma lista [ {...}, {...} ]
// ou um monstro solto ({ name, ac, hp, ... }). Devolve sempre { monster: [...] } ou null se não parece ser de monstros.
export function normalizarBestiario(x) {
  if (Array.isArray(x)) return x.length && x.every((i) => i && typeof i === "object" && typeof i.name === "string") ? { monster: x } : null;
  if (!x || typeof x !== "object") return null;
  if (Array.isArray(x.monster)) return x;
  if (!x.app && typeof x.name === "string" && (x.hp || x.ac || x._copy)) return { monster: [x] };
  return null;
}

// Motivo para um monstro não poder ser lido (ou null se dá para ler).
function motivoIgnorar(m) {
  if (!m || typeof m !== "object") return "item inválido";
  if (!m.name) return "sem nome";
  if (m._copy) return `é uma variação de "${(m._copy && m._copy.name) || "outro monstro"}" e o arquivo não traz o original`;
  if (!m.ac) return "sem CA";
  if (!m.hp) return "sem PV";
  if (!m.hp.average && !/\d/.test(String(m.hp.special || ""))) return "sem PV (não há valor médio nem texto com número)";
  if (!m.str) return "sem atributos (FOR, DES...)";
  return null;
}

// Ações que parecem ataque ou área (têm {@hit}/{@dc}) mas das quais não consegui ler o dano.
function acoesNaoLidas(m) {
  return (m.action || []).filter((a) => /\{@atkr? |\{@hit |\{@actSave|\{@dc /.test(JSON.stringify(a.entries || [])) && !ataque(a)).map((a) => limpar(a.name || "?"));
}

export function converterLivroRelatorio(dados) {
  if (!dados || !Array.isArray(dados.monster)) throw new Error("O arquivo não tem a lista de monstros.");
  const ignorados = [];
  const avisos = [];
  const itens = [];
  for (const m of dados.monster) {
    const motivo = motivoIgnorar(m);
    if (motivo) { ignorados.push({ nome: (m && m.name) || "(sem nome)", motivo }); continue; }
    const r = converterUm(m);
    itens.push(r);
    const nome = r.n;
    if (!m.hp.average) avisos.push({ nome, texto: `PV sem média no arquivo; usei ${r.pv}` });
    const naoLidas = acoesNaoLidas(m);
    if (naoLidas.length) avisos.push({ nome, texto: `não consegui ler o dano de: ${naoLidas.join(", ")} (ficaram fora dos ataques)` });
    const semTipo = r.at.filter((a) => a.dn.some((d) => !d.t)).map((a) => a.n);
    if (semTipo.length) avisos.push({ nome, texto: `dano sem tipo reconhecido em: ${semTipo.join(", ")}` });
  }
  return { itens, ignorados, avisos };
}

export function converterLivro(dados) {
  return converterLivroRelatorio(dados).itens;
}

function converterUm(m) {
  const atr = [m.str, m.dex, m.con, m.int, m.wis, m.cha];
  const cr = String((m.cr && m.cr.cr) || m.cr || "0");
  const crn = cr.includes("/") ? 1 / Number(cr.split("/")[1]) : Number(cr);
  const pb = Math.max(2, Math.ceil(crn / 4) + 1);
  const ca = m.ac[0];
  const tipo = typeof m.type === "string" ? m.type : m.type.type;
  const pares = (o) => Object.entries(o || {}).filter(([, v]) => typeof v === "string").map(([k, v]) => `${maiusc(k)} ${v}`).join(", ");
  const ONDE = { action: "aco", bonus: "bon", reaction: "rea" };
  const magias = (m.spellcasting || []).map((s) => {
    const oculto = new Set(s.hidden || []);
    return { onde: ONDE[s.displayAs] || "tra", n: limpar(s.name), x: [
      ...textos(s.headerEntries),
      ...(s.will && !oculto.has("will") ? [`At will: ${s.will.map(limpar).join(", ")}`] : []),
      ...(oculto.has("daily") ? [] : Object.entries(s.daily || {}).map(([k, v]) => `${k[0]}/day${k.endsWith("e") ? " each" : ""}: ${v.map(limpar).join(", ")}`))] };
  });
  const secao = (lista, onde) => [...(lista || []).map((i) => ({ n: limpar(i.name || ""), x: textos(i.entries) })),
    ...magias.filter((s) => s.onde === onde).map(({ n, x }) => ({ n, x }))];
  // Iniciativa: formato novo (2024) pode ter proficiência ({ proficiency: 1 } = bônus de proficiência) ou valor fixo.
  const modDes = Math.floor((m.dex - 10) / 2);
  const ini0 = m.initiative;
  const ini = ini0 && typeof ini0 === "object"
    ? (typeof ini0.initiative === "number" ? ini0.initiative : modDes + pb * (Number(ini0.proficiency) || 0))
    : modDes;
  const r = {
    id: `${m.name}-${m.source}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    n: m.name, cr, crn, fonte: m.source, pag: m.page,
    tam: (m.size || []).map((s) => TAM[s] || s).join(" or "),
    tipo: maiusc(typeof tipo === "string" ? tipo : (tipo.choose || []).join(" or ")),
    alin: (m.alignment || []).map((a) => ALIN[a] || "").join(" ").trim(),
    ca: typeof ca === "number" ? ca : ca.ac, pv: m.hp.average || Number((String(m.hp.special).match(/\d+/) || [1])[0]), pvf: m.hp.formula || "",
    ini,
    vel: Object.entries(m.speed || {}).filter(([k]) => ["walk", "fly", "swim", "climb", "burrow"].includes(k))
      .map(([k, v]) => `${k === "walk" ? "" : k + " "}${typeof v === "object" ? v.number : v} ft.`).join(", "),
    atr, pb, salv: pares(m.save), per: pares(m.skill),
    sen: [...(m.senses || []), `Passive Perception ${m.passive}`].map(limpar).join(", "),
    idi: (m.languages || []).map(limpar).join(", "),
    vul: defesas(m.vulnerable), res: defesas(m.resist), imu: defesas(m.immune), cim: defesas(m.conditionImmune),
    at: (m.action || []).map(ataque).filter(Boolean)
  };
  // O que for efeito em área (cone, esfera, cubo) sai dos ataques e vai para os efeitos em área.
  const ar = areasDoMonstro(m);
  if (ar.length) {
    const nomesAr = new Set(ar.map((x) => x.n));
    r.at = r.at.filter((a) => !(a.a && nomesAr.has(a.n)));
    r.ar = ar;
  }
  for (const [k, l] of [["tra", secao(m.trait, "tra")], ["aco", secao(m.action, "aco")], ["bon", secao(m.bonus, "bon")],
    ["rea", secao(m.reaction, "rea")], ["len", secao(m.legendary)]]) if (l.length) r[k] = l;
  if (r.len) r.lenq = m.legendaryActions || 3;
  return r;
}
