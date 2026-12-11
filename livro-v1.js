// Converte um arquivo de bestiário (JSON com a lista "monster") para o formato usado na extensão.
// A conversão acontece só neste navegador; nada é enviado nem publicado.
const TIPOS = { acid: "ácido", bludgeoning: "contundente", slashing: "cortante", lightning: "elétrico", force: "energético", cold: "frio", fire: "fogo", necrotic: "necrótico", piercing: "perfurante", psychic: "psíquico", radiant: "radiante", thunder: "trovejante", poison: "venenoso" };
const TAM = { T: "Tiny", S: "Small", M: "Medium", L: "Large", H: "Huge", G: "Gargantuan" };
const ALIN = { L: "Lawful", N: "Neutral", C: "Chaotic", G: "Good", E: "Evil", U: "Unaligned", A: "Any alignment" };
const ATK = { m: "Melee", r: "Ranged", mw: "Melee Weapon", rw: "Ranged Weapon", ms: "Melee Spell", rs: "Ranged Spell" };
const maiusc = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

const umaVez = (t) => String(t)
  .replace(/\{@atkr? ([^}]+)\}/g, (_, c) => c.split(",").map((k) => ATK[k] || k).join(" or ") + " Attack:")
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
}).map(maiusc).join("; ");

function ataque(a) {
  const bruto = (a.entries || []).filter((x) => typeof x === "string").join(" ");
  const acerto = bruto.match(/\{@hit \+?(-?\d+)/);
  const area = !acerto && /\{@dc /.test(bruto);
  if (!acerto && !area) return null;
  // Ignora o dano alternativo (ex.: arma usada com as duas mãos).
  const base = bruto.replace(/,? or \d+ \(\{@damage [^}]+\}\) \w+ damage (if|when)[^.]*/g, "");
  const dn = [...base.matchAll(/(?:\{@damage ([^}|]+)[^}]*\}\)|\{@h\}(\d+)) (\w+) damage/g)]
    .map((m) => ({ d: (m[1] || m[2]).replace(/\s/g, ""), t: TIPOS[m[3]] || "" }));
  return dn.length ? { n: limpar(a.name), h: acerto ? Number(acerto[1]) : 0, a: area ? 1 : 0, dn } : null;
}

export function converterLivro(dados) {
  if (!dados || !Array.isArray(dados.monster)) throw new Error("O arquivo não tem a lista de monstros.");
  return dados.monster.filter((m) => m.name && m.ac && m.hp && m.str).map((m) => {
    const atr = [m.str, m.dex, m.con, m.int, m.wis, m.cha];
    const cr = String((m.cr && m.cr.cr) || m.cr || "0");
    const crn = cr.includes("/") ? 1 / Number(cr.split("/")[1]) : Number(cr);
    const pb = Math.max(2, Math.ceil(crn / 4) + 1);
    const ca = m.ac[0];
    const tipo = typeof m.type === "string" ? m.type : m.type.type;
    const pares = (o) => Object.entries(o || {}).filter(([, v]) => typeof v === "string").map(([k, v]) => `${maiusc(k)} ${v}`).join(", ");
    const magias = (m.spellcasting || []).map((s) => ({ onde: s.displayAs, n: limpar(s.name), x: [
      ...textos(s.headerEntries), ...(s.will ? [`At will: ${s.will.map(limpar).join(", ")}`] : []),
      ...Object.entries(s.daily || {}).map(([k, v]) => `${k[0]}/day${k.endsWith("e") ? " each" : ""}: ${v.map(limpar).join(", ")}`)] }));
    const secao = (lista, onde) => [...(lista || []).map((i) => ({ n: limpar(i.name || ""), x: textos(i.entries) })),
      ...magias.filter((s) => (s.onde === "action" ? "aco" : "tra") === onde).map(({ n, x }) => ({ n, x }))];
    const r = {
      id: `${m.name}-${m.source}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      n: m.name, cr, crn, fonte: m.source, pag: m.page,
      tam: (m.size || []).map((s) => TAM[s] || s).join(" or "),
      tipo: maiusc(typeof tipo === "string" ? tipo : (tipo.choose || []).join(" or ")),
      alin: (m.alignment || []).map((a) => ALIN[a] || "").join(" ").trim(),
      ca: typeof ca === "number" ? ca : ca.ac, pv: m.hp.average || 1, pvf: m.hp.formula || "",
      ini: Math.floor((m.dex - 10) / 2),
      vel: Object.entries(m.speed || {}).filter(([k]) => ["walk", "fly", "swim", "climb", "burrow"].includes(k))
        .map(([k, v]) => `${k === "walk" ? "" : k + " "}${typeof v === "object" ? v.number : v} ft.`).join(", "),
      atr, pb, salv: pares(m.save), per: pares(m.skill),
      sen: [...(m.senses || []), `Passive Perception ${m.passive}`].map(limpar).join(", "),
      idi: (m.languages || []).map(limpar).join(", "),
      vul: defesas(m.vulnerable), res: defesas(m.resist), imu: defesas(m.immune), cim: defesas(m.conditionImmune),
      at: (m.action || []).map(ataque).filter(Boolean)
    };
    for (const [k, l] of [["tra", secao(m.trait, "tra")], ["aco", secao(m.action, "aco")], ["bon", secao(m.bonus)],
      ["rea", secao(m.reaction)], ["len", secao(m.legendary)]]) if (l.length) r[k] = l;
    if (r.len) r.lenq = m.legendaryActions || 3;
    return r;
  });
}
