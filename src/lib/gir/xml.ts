/** Just enough XML for the GloBE Information Return: elements in the order written, nothing for what is absent. */
export interface Element { name: string; attributes: Record<string, string | undefined>; children: Element[]; text: string | null }
type Child = Element | null | undefined | false | Child[];
type Value = string | number | boolean | null | undefined;

const flat = (c: Child): Element[] => (Array.isArray(c) ? c.flatMap(flat) : c ? [c] : []);

/** An element with elements inside; null where none of them is there. */
export function group(name: string, ...children: Child[]): Element | null {
  const inside = children.flatMap(flat);
  return inside.length ? { name, attributes: {}, children: inside, text: null } : null;
}
/** An element with a value; null where there is none. */
export function value(name: string, v: Value, attributes: Element["attributes"] = {}): Element | null {
  return v === null || v === undefined || v === "" ? null : { name, attributes, children: [], text: String(v) };
}
/** Amounts are reported in whole units of the currency. */
export const whole = (x: number) => Math.round(x) || 0;
export const amount = (name: string, x: number | null | undefined) => value(name, x === null || x === undefined ? null : BigInt(whole(x)).toString());
/** Version 1.0 takes a share from 0 to 1 with four decimals. */
export const fraction = (name: string, x: number) => value(name, String(Math.round(Math.min(Math.max(x, 0), 1) * 1e4) / 1e4));
/** Version 2.0 takes any percentage as a decimal, negative or above 1 too: eight digits, six of them decimals. */
export const ratio = (name: string, x: number) => {
  const decimals = Math.max(0, Math.min(6, 8 - Math.trunc(Math.abs(x)).toString().length)), most = 99_999_999;
  return value(name, Number(Math.min(Math.max(x, -most), most).toFixed(decimals)).toFixed(decimals).replace(/\.?0+$/, (z) => (decimals ? "" : z)).replace(/^-0$/, "0"));
};
export const text = (name: string, x: string, limit = 200) => value(name, x.trim().slice(0, limit));

const NAMESPACES = { globe: "urn:oecd:ties:globe:v2", stf: "urn:oecd:ties:globestf:v5" };
const escape = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function document(root: Element): string {
  const write = (e: Element, depth: number, extra = ""): string => {
    const pad = "  ".repeat(depth), name = e.name.includes(":") ? e.name : `globe:${e.name}`;
    const attributes = Object.entries(e.attributes).map(([k, v]) => (v === undefined ? "" : ` ${k}="${escape(v)}"`)).join("") + extra;
    return e.text !== null ? `${pad}<${name}${attributes}>${escape(e.text)}</${name}>\n`
      : `${pad}<${name}${attributes}>\n${e.children.map((c) => write(c, depth + 1)).join("")}${pad}</${name}>\n`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n${write(root, 0, Object.entries(NAMESPACES).map(([k, v]) => ` xmlns:${k}="${v}"`).join(""))}`;
}
