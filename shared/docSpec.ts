/** Renderer-agnostic description of a one-to-three page business document. Built by shared/documents.ts, drawn by src/lib/docPdf.ts. */
export type Block =
  | { t: "h"; text: string }
  | { t: "p"; text: string; muted?: boolean }
  | { t: "bullets"; items: string[] }
  /** cols[].w are fractions that sum to 1. The last row is drawn as a coloured total row when `total` is set. */
  | { t: "table"; cols: { w: number; right?: boolean; bold?: boolean }[]; rows: string[][]; total?: boolean }
  /** Numbered sub-sections. prefix "4." gives 4.1, 4.2 …; prefix "" gives 1., 2. … */
  | { t: "groups"; groups: { heading: string; points: string[] }[]; prefix: string; /** draw an answer line under each point (questionnaires) */ lines?: boolean }
  /** A QR code with a caption beside it (UPI pay-now on invoices). */
  | { t: "qr"; value: string; caption: string };

export interface DocSpec {
  kind: string;                         // small label above the title, e.g. "TAX INVOICE"
  title: string;
  subtitle?: string;
  meta: [string, string, string, string][]; // rows of label,value,label,value for the details box
  blocks: Block[];
  /** null = no signature box. left = client box label (null = only the developer box). */
  signature: null | { left: string | null; right: string; signed: boolean; date?: string };
  footerId: string;                     // shown in the page footer, e.g. the document number
}
