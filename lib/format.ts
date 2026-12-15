import { G_PER_OZ, round } from "./units";
import type { Macro } from "./macros";

export type WUnit = "g" | "oz";
export const isWeight = (m: Macro) => m.unit === "g";
export const unitText = (m: Macro, u: WUnit) => (isWeight(m) ? u : m.unit);
export const fmt = (m: Macro, n: number, u: WUnit) => {
  if (m.unit === "kcal") return String(Math.round(n));
  const oz = isWeight(m) && u === "oz";
  return String(round(oz ? n / G_PER_OZ : n, oz ? 2 : 1));
};

// Dates are handled as local "YYYY-MM-DD" strings so time zones never shift a meal to another day.
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const fromYmd = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
