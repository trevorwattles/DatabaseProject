// Display helpers. Values arrive as NUMERIC strings; these only format.
import Decimal from "decimal.js";

/** 12500 g -> "12.5 kg", 950 ml -> "950 ml", 3 each -> "3 each". */
export function formatQty(value: Decimal.Value | null | undefined, unit: string) {
  if (value === null || value === undefined) return "—";
  let d = new Decimal(value);
  let u = unit;
  if (unit === "g" && d.abs().gte(1000)) { d = d.div(1000); u = "kg"; }
  if (unit === "ml" && d.abs().gte(1000)) { d = d.div(1000); u = "L"; }
  const places = d.abs().gte(100) ? 0 : d.abs().gte(10) ? 1 : 2;
  return `${Number(d.toDecimalPlaces(places).toString()).toLocaleString("en-US")} ${u}`;
}

export function formatMoney(value: Decimal.Value | null | undefined) {
  if (value === null || value === undefined) return "—";
  const n = new Decimal(value).toDecimalPlaces(2).toNumber();
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Cost per base unit, scaled to a readable unit: $/kg, $/L, $/each. */
export function formatUnitCost(value: Decimal.Value | null | undefined, unit: string) {
  if (value === null || value === undefined) return "—";
  const d = new Decimal(value);
  if (unit === "g") return `${formatMoney(d.times(1000))}/kg`;
  if (unit === "ml") return `${formatMoney(d.times(1000))}/L`;
  return `${formatMoney(d)}/${unit}`;
}

export function formatDate(value: Date | string | null | undefined, timeZone = "America/Denver") {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatPercent(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export const statusLabel: Record<string, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_received: "Partly received",
  received: "Received",
  canceled: "Canceled",
};
