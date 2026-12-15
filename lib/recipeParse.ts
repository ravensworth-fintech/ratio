import { G_PER_OZ, round } from "./units";
import { COUNT_G, CUP_G, TSP_G } from "./kitchen";

export type RawRecipe = {
  title: string; category: string; ingredientLines: string[]; steps: string; servings: number; servingsHint: string;
};
export type Parsed = {
  raw: string; name: string; grams: number | null; how: "exact" | "estimate" | null;
};

/* ---------- Splitting a sheet into recipes ---------- */

const QTY = /^(about\s+|around\s+|approximately\s+|~)?(\d|[¼½¾⅓⅔⅛])/i;
const WORDQTY = /^(about\s+)?(a\s+)?(pinch|handful|bunch|splash|dash)\b/i;
const isQty = (s: string) => QTY.test(s) || WORDQTY.test(s);
const NOTE = /^(for every|makes\b|enough\b|serves?\b|best\b|can use|keeps?\b|note\b)/i;

function isHeaderLine(line: string, idx: number, block: string[]): boolean {
  if (/[:：]$/.test(line) || /\.\.\.$/.test(line)) return true;
  const letters = line.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  if (idx === 0 && block.length >= 3 && line.split(/\s+/).length <= 2 && !/\d/.test(line) && line.length <= 20) {
    const rest = block.slice(1);
    return rest.filter(isQty).length / rest.length >= 0.6;
  }
  return false;
}

export const humanCategory = (sheet: string) => {
  const parts = sheet.replace(/([a-z])([A-Z])/g, "$1 $2").split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} & ${parts[parts.length - 1]}` : parts[0] ?? sheet;
};

const guessServings = (text: string): { n: number; hint: string } => {
  const m = text.match(/\bmakes?\s+(?:about\s+|around\s+|approximately\s+)?(\d+)(?:\s*-\s*\d+)?\s+([a-z]+)/i);
  const n = m ? parseInt(m[1], 10) : 0;
  return n >= 1 && n <= 50 ? { n, hint: m![0] } : { n: 1, hint: "" };
};

// cells = the first column of one sheet, top to bottom ("" for empty rows).
export function parseSheet(sheetName: string, cells: string[]): RawRecipe[] {
  const lines = cells.map((c) => (c ?? "").trim());
  const starts: number[] = [];
  let blanks = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]) { blanks++; continue; }
    // A recipe starts at the top, after 3+ blank rows, or after 2 blank rows when it looks like a title (blank row follows).
    if (starts.length === 0 || blanks >= 3 || (blanks === 2 && lines[i + 1] === "")) starts.push(i);
    blanks = 0;
  }

  const out: RawRecipe[] = [];
  starts.forEach((s, k) => {
    const slice = lines.slice(s, k + 1 < starts.length ? starts[k + 1] : lines.length);
    const blocks: string[][] = [];
    let cur: string[] = [];
    for (const l of slice) { if (l) cur.push(l); else if (cur.length) { blocks.push(cur); cur = []; } }
    if (cur.length) blocks.push(cur);

    const title = blocks[0][0].replace(/\s*\((?:makes|serves)[^)]*\)\s*$/i, "").trim();
    const content = [blocks[0].slice(1), ...blocks.slice(1)].filter((b) => b.length);
    const ing: string[] = [], steps: string[] = [];
    content.forEach((block, bi) => {
      const heads = block.map((l, i) => isHeaderLine(l, i, block));
      const body = block.filter((_, i) => !heads[i]);
      const isIng = body.length > 0 && (bi === 0 || body.filter(isQty).length / body.length >= 0.5);
      if (isIng) body.forEach((l) => (NOTE.test(l) ? steps.push(l) : ing.push(l)));
      else block.forEach((l) => steps.push(l));
    });

    const g = guessServings(`${blocks[0][0]}\n${steps.join("\n")}`);
    out.push({ title, category: humanCategory(sheetName), ingredientLines: ing, steps: steps.join("\n"), servings: g.n, servingsHint: g.hint });
  });
  return out;
}

/* ---------- Reading one ingredient line ---------- */

const UF: Record<string, string> = { "¼": " 0.25", "½": " 0.5", "¾": " 0.75", "⅓": " 0.3333", "⅔": " 0.6667", "⅛": " 0.125" };
const toNum = (s: string) =>
  s.replace(/[¼½¾⅓⅔⅛]/g, (c) => UF[c]).trim().split(/\s+/)
    .reduce((sum, p) => sum + (p.includes("/") ? parseInt(p.split("/")[0], 10) / parseInt(p.split("/")[1], 10) : parseFloat(p)), 0);

const NUM = String.raw`(?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[¼½¾⅓⅔⅛]`;
const QTY_RE = new RegExp(String.raw`^(?:about|around|approximately|~)?\s*(${NUM})(?:\s*(?:-|–|to)\s*(${NUM}))?\s*`, "i");
const UNIT_RE = /^(kilograms?|kg|grams?|g|ounces?|oz|pounds?|lbs?|lb|cups?|tablespoons?|tbsp|teaspoons?|tsp|cans?|cloves?|sticks?|stalks?|slices?|pieces?|bunch(?:es)?|pinch(?:es)?|handfuls?|dash(?:es)?|splash(?:es)?)\b\.?\s*/i;
const UNIT_MAP: Record<string, string> = {
  kilogram: "kg", kilograms: "kg", kg: "kg", gram: "g", grams: "g", g: "g", ounce: "oz", ounces: "oz", oz: "oz",
  pound: "lb", pounds: "lb", lb: "lb", lbs: "lb", cup: "cup", cups: "cup", tablespoon: "tbsp", tablespoons: "tbsp", tbsp: "tbsp",
  teaspoon: "tsp", teaspoons: "tsp", tsp: "tsp", can: "can", cans: "can", clove: "clove", cloves: "clove", stick: "stick", sticks: "stick",
  stalk: "stalk", stalks: "stalk", slice: "slice", slices: "slice", piece: "piece", pieces: "piece", bunch: "bunch", bunches: "bunch",
  pinch: "pinch", pinches: "pinch", handful: "handful", handfuls: "handful", dash: "dash", dashes: "dash", splash: "splash", splashes: "splash",
};
const WEIGHT_G: Record<string, number> = { g: 1, kg: 1000, oz: G_PER_OZ, lb: 453.592 };

function readQty(s: string): { qty: number; unit: string | null; rest: string } | null {
  const m = s.match(QTY_RE);
  if (!m) return null;
  const a = toNum(m[1]);
  const qty = m[2] ? (a + toNum(m[2])) / 2 : a;
  let rest = s.slice(m[0].length);
  const u = rest.match(UNIT_RE);
  let unit: string | null = null;
  if (u) { unit = UNIT_MAP[u[1].toLowerCase()] ?? null; rest = rest.slice(u[0].length); }
  return { qty, unit, rest };
}

export function estimateGrams(qty: number, unit: string | null, name: string): number | null {
  const n = name.toLowerCase();
  if (unit === "pinch") return qty * 0.3;
  if (unit === "stick") return /butter|margarine/.test(n) ? qty * 113.4 : null;
  if (unit === "clove") return /garlic/.test(n) ? qty * 3 : null;
  if (unit === "stalk") return /celery/.test(n) ? qty * 40 : null;
  if (unit === "cup" || unit === "tbsp" || unit === "tsp") {
    const per = unit === "cup" ? 1 : unit === "tbsp" ? 1 / 16 : 1 / 48;
    const cup = CUP_G.find(([re]) => re.test(n));
    if (cup) return qty * cup[1] * per;
    if (unit !== "cup") {
      const t = TSP_G.find(([re]) => re.test(n));
      if (t) return qty * t[1] * (unit === "tbsp" ? 3 : 1);
    }
    return null;
  }
  if (unit === null) { const c = COUNT_G.find(([re]) => re.test(n)); return c ? qty * c[1] : null; }
  return null;
}

const SIZE = /^(large|medium|small)(-sized)?\s+/i;
function cleanName(s: string): string {
  let t = s.replace(/\([^)]*\)/g, " ").split(",")[0];
  t = t.replace(/\bto (taste|coat)\b.*$/i, " ").replace(/\bfor\b.*$/i, " ").replace(/\bplus more\b.*$/i, " ");
  t = t.replace(/\b(room temperature|softened|melted|chopped|minced|diced|sliced|shredded|grated|freshly|fresh|finely|roughly|extra)\b/gi, " ");
  t = t.replace(/^\s*of\s+/i, "").replace(SIZE, "").replace(/\s+/g, " ").trim();
  // "ginger or dried ginger" -> "ginger"; "all purpose or bread flour" -> "all purpose flour"
  const alt = t.split(/\s+or\s+/i);
  if (alt.length === 2) {
    const [a, b] = alt;
    const lastB = b.split(" ").pop()!;
    t = /^(all[- ]purpose|white|brown|red|green|yellow|whole wheat)$/i.test(a) ? `${a} ${lastB}` : a;
  }
  return t;
}

export function parseIngredient(raw: string): Parsed {
  const line = raw.trim();
  // quantities written in brackets: "(226g)", "(1/4 tsp)", "(3-4 pounds)"
  let paren: { qty: number; unit: string | null } | null = null;
  let parenGrams: number | null = null;
  for (const m of line.matchAll(/\(([^)]*)\)/g)) {
    const q = readQty(m[1].replace(/^\s*(about|around|approximately)\s+/i, ""));
    if (!q) continue;
    if (q.unit && WEIGHT_G[q.unit] && parenGrams == null) parenGrams = q.qty * WEIGHT_G[q.unit];
    else if (q.unit && !paren) paren = { qty: q.qty, unit: q.unit };
  }

  let qty: number | null = null, unit: string | null = null, rest = line;
  const lead = readQty(line);
  if (lead) { qty = lead.qty; unit = lead.unit; rest = lead.rest; }
  else {
    const w = line.match(/^(?:about\s+)?(?:a\s+)?(pinch|handful|bunch|splash|dash)\b\s*(?:of\s+)?/i);
    if (w) { qty = 1; unit = UNIT_MAP[w[1].toLowerCase()]; rest = line.slice(w[0].length); }
  }
  const name = cleanName(rest) || cleanName(line) || line;

  if (qty != null && (unit === "pinch" || unit === "dash" || unit === "splash") && paren) { qty = paren.qty; unit = paren.unit; }
  if (qty == null && paren) { qty = paren.qty; unit = paren.unit; }

  let grams: number | null = null;
  let how: Parsed["how"] = null;
  if (qty != null && unit && WEIGHT_G[unit]) { grams = qty * WEIGHT_G[unit]; how = "exact"; }
  else if (parenGrams != null) { grams = parenGrams; how = "exact"; }
  else if (qty != null) { const e = estimateGrams(qty, unit, name); if (e != null) { grams = e; how = "estimate"; } }
  return { raw: line, name, grams: grams == null ? null : round(grams, 1), how };
}

/* ---------- Matching a line to a pantry food ---------- */

const STOP = new Set(["and", "or", "of", "the", "a", "an", "for", "to", "with", "plus", "more", "fresh", "freshly", "large", "medium", "small", "unsalted", "salted", "all", "purpose"]);
const FORM = new Set(["powder", "paste", "sauce", "juice", "oil", "extract", "seasoning", "flake", "dried", "ground", "broth", "stock", "syrup", "vinegar", "milk", "cream"]);
const sing = (w: string) =>
  w.length > 3 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("oes") ? w.slice(0, -2)
  : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
export const tokens = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, " ").split(" ").filter((w) => w && !STOP.has(w)).map(sing);
export const foodKey = (name: string) => tokens(name).sort().join(" ") || name.toLowerCase().trim();

export function matchFood<T extends { id: string; name: string }>(name: string, foods: T[]): T | null {
  const I = new Set(tokens(name));
  if (!I.size) return null;
  let best: T | null = null, bestScore = 0;
  for (const f of foods) {
    const F = tokens(f.name);
    if (!F.length || !F.every((t) => I.has(t))) continue;               // the pantry name must be contained in the line
    const fSet = new Set(F);
    if ([...I].some((t) => FORM.has(t) && !fSet.has(t))) continue;       // "garlic powder" is not "garlic"
    const score = F.length / I.size;
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return bestScore >= 0.34 ? best : null;
}

export const isIgnorable = (name: string) => /^(purified |warm |cold |hot |boiling )?water$/i.test(name.trim()) || /\bpot of water$/i.test(name.trim());
