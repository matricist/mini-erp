/** Excel files in one look, shared by the return, the template and the entries that go back to the ERP. */
import writeExcelFile, { type SheetData } from "write-excel-file/node";

export type Value = string | number | null | undefined;
/** head and section span the row; note wraps; total is bold. */
export interface Line { cells: Value[]; style?: "title" | "head" | "section" | "total" | "note"; /** Shares, by column. */ percent?: number[] }
export interface Page { name: string; widths: number[]; lines: Line[]; /** Rows that stay in sight. */ sticky?: number; /** Data to be read by a program: numbers as they are. */ raw?: boolean }

const STYLES = {
  title: { fontWeight: "bold", fontSize: 14 }, head: { fontWeight: "bold", backgroundColor: "#e4f0ea", wrap: true, alignVertical: "center" },
  section: { fontWeight: "bold", backgroundColor: "#f0f2ef" }, total: { fontWeight: "bold" }, note: { textColor: "#5b6861" },
} as const;

export function workbook(pages: Page[]): Promise<Buffer> {
  return writeExcelFile(pages.map((p) => ({
    sheet: p.name, columns: p.widths.map((width) => ({ width })), stickyRowsCount: p.sticky,
    data: p.lines.map((l) => {
      const style = l.style ? STYLES[l.style] : {}, wide = l.style === "section" ? p.widths.length : l.cells.length;
      return Array.from({ length: wide }, (_, i) => {
        const v = l.cells[i];
        if (v === null || v === undefined || v === "") return l.style === "section" || l.style === "head" ? { value: "", type: String, ...style } : null;
        return typeof v === "number" ? { value: v, type: Number, format: p.raw ? undefined : l.percent?.includes(i) ? "0.00%" : Number.isInteger(v) ? "#,##0" : "#,##0.########", ...style } : { value: v, type: String, ...style };
      });
    }) as SheetData,
  }))).toBuffer();
}
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const download = (body: Buffer, name: string) => new Response(new Uint8Array(body), {
  headers: { "content-type": XLSX, "content-disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`, "cache-control": "no-store" },
});
