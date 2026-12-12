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

function ataque(a) {
  const bruto = (a.entries || []).filter((x) => typeof x === "string").join(" ");
  const acerto = bruto.match(/\{@hit \+?(-?\d+)/);
  const area = !acerto && /\{@dc /.test(bruto);
  if (!acerto && !area) return null;
  // Ignora o dano alternativo (ex.: arma usada com as duas mãos).
  const base = bruto.replace(/,? or \d+ \(\{@damage [^}]+\}\) \w+ damage (if|when)[^.]*/g, "");
  const dn = [...base.matchAll(/(?:\{@damage ([^}|]+)[^}]*\}\)|\{@h\}(\d+)) (\w+) damage/gi)]
    .map((m) => ({ d: (m[1] || m[2]).replace(/\s/g, ""), t: TIPOS[m[3].toLowerCase()] || "" }));
  return dn.length ? { n: limpar(a.name), h: acerto ? Number(acerto[1]) : 0, a: area ? 1 : 0, dn } : null;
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
  for (const [k, l] of [["tra", secao(m.trait, "tra")], ["aco", secao(m.action, "aco")], ["bon", secao(m.bonus, "bon")],
    ["rea", secao(m.reaction, "rea")], ["len", secao(m.legendary)]]) if (l.length) r[k] = l;
  if (r.len) r.lenq = m.legendaryActions || 3;
  return r;
}
