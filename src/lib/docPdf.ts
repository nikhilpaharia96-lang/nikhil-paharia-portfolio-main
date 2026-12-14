import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import { INTER_REGULAR_BASE64, INTER_BOLD_BASE64 } from "../../api/_lib/pdfFonts";
import { OWNER } from "../../shared/quotation";
import type { DocSpec } from "../../shared/docSpec";

/** Draws any DocSpec (invoice, receipt, agreement, NDA, handover, policies) as an A4 PDF in the browser. Same look as the quotation PDF. */

const safe = (s: string) => (s ?? "").replace(/[\r\t]+/g, " ").replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u20B9\u2212\n]/g, "?");
const BLUE = rgb(0.07, 0.4, 0.945), NAVY = rgb(0.06, 0.09, 0.16), GREY = rgb(0.39, 0.45, 0.55), LIGHT = rgb(0.935, 0.957, 1), LINE = rgb(0.8, 0.85, 0.93), WHITE = rgb(1, 1, 1);
const W = 595.28, H = 841.89, M = 44, CW = W - M * 2, TOP = H - 66, BOTTOM = 48;

/** onlineUrl (optional): the client link; when given and short enough, a "scan to view online" QR code is printed top-right of page 1. */
export async function buildDocPdf(spec: DocSpec, signatureUrl = "/signature.png", onlineUrl?: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${spec.title} ${spec.footerId}`.trim());
  pdf.setAuthor(OWNER.name);
  pdf.registerFontkit(fontkit);
  const reg = await pdf.embedFont(INTER_REGULAR_BASE64);
  const bold = await pdf.embedFont(INTER_BOLD_BASE64);

  let sig: PDFImage | null = null;
  if (spec.signature?.signed) {
    try { const r = await fetch(signatureUrl); if (r.ok) sig = await pdf.embedPng(new Uint8Array(await r.arrayBuffer())); } catch { sig = null; }
  }

  let page!: PDFPage;
  let y = TOP;
  const pages: PDFPage[] = [];
  const wrap = (text: string, font: PDFFont, size: number, maxW: number): string[] => {
    const out: string[] = [];
    for (const para of safe(text).split("\n")) {
      let line = "";
      for (const word of para.split(" ")) {
        const t = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(t, size) <= maxW || !line) line = t; else { out.push(line); line = word; }
      }
      out.push(line);
    }
    return out;
  };
  const txt = (s: string, x: number, yy: number, size: number, font: PDFFont = reg, color = NAVY) => page.drawText(safe(s), { x, y: yy, size, font, color });
  const txtR = (s: string, xr: number, yy: number, size: number, font: PDFFont = reg, color = NAVY) =>
    page.drawText(safe(s), { x: xr - font.widthOfTextAtSize(safe(s), size), y: yy, size, font, color });

  const newPage = () => {
    page = pdf.addPage([W, H]); pages.push(page);
    txt(`${OWNER.name.toUpperCase()}  ·  WEB DEVELOPER, ${OWNER.place.toUpperCase()}`, M, H - 34, 8, bold);
    txt(`WhatsApp ${OWNER.whatsapp}  |  ${OWNER.site}`, M, H - 46, 7.5, reg, GREY);
    page.drawLine({ start: { x: M, y: H - 54 }, end: { x: W - M, y: H - 54 }, thickness: 1.2, color: BLUE });
    y = TOP;
  };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };
  const heading = (s: string) => { ensure(60); y -= 12; txt(s, M, y, 12, bold); y -= 18; };
  const para = (s: string, size = 9, color = NAVY, indent = 0) => { for (const l of wrap(s, reg, size, CW - indent)) { ensure(size + 5); txt(l, M + indent, y, size, reg, color); y -= size + 4; } };
  const bullet = (t: string, size = 8.8) => {
    const lines = wrap(t, reg, size, CW - 14);
    ensure(lines.length * (size + 3.6) + 2);
    txt("•", M + 2, y, size, bold, BLUE);
    lines.forEach((l) => { txt(l, M + 14, y, size); y -= size + 3.6; });
    y -= 1.5;
  };

  const table = (cols: { w: number; right?: boolean; bold?: boolean }[], rows: string[][], totalRow = false) => {
    const pad = 7, size = 8.8, lh = 12.2;
    const px = cols.map((c) => c.w * CW);
    rows.forEach((row, ri) => {
      const head = ri === 0, total = totalRow && ri === rows.length - 1;
      const cells = row.map((c, ci) => wrap(c, head || total || cols[ci]?.bold ? bold : reg, size, px[ci] - pad * 2));
      const h = Math.max(...cells.map((c) => c.length)) * lh + 10;
      ensure(h + (head ? lh * 3 : 0));
      page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: head ? NAVY : total ? BLUE : ri % 2 === 0 ? LIGHT : WHITE, borderColor: LINE, borderWidth: 0.4 });
      let x = M;
      cells.forEach((lines, ci) => {
        const f = head || total || cols[ci]?.bold ? bold : reg, color = head || total ? WHITE : NAVY;
        lines.forEach((l, li) => { const ty = y - 14 - li * lh; if (cols[ci]?.right) txtR(l, x + px[ci] - pad, ty, size, f, color); else txt(l, x + pad, ty, size, f, color); });
        x += px[ci];
      });
      y -= h;
    });
    y -= 6;
  };

  newPage();
  const QRS = 92;
  let titleW = CW, qrFloor = Infinity;
  if (onlineUrl && onlineUrl.length <= 1800) {
    const m = QRCode.create(onlineUrl, { errorCorrectionLevel: "L" }).modules;
    const cell = QRS / (m.size + 4), x0 = W - M - QRS, top = TOP;
    page.drawRectangle({ x: x0, y: top - QRS, width: QRS, height: QRS, color: WHITE, borderColor: LINE, borderWidth: 0.6 });
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) page.drawRectangle({ x: x0 + (c + 2) * cell, y: top - (r + 3) * cell, width: cell + 0.2, height: cell + 0.2, color: NAVY });
    const cap = "Scan to view online";
    page.drawText(cap, { x: x0 + (QRS - reg.widthOfTextAtSize(cap, 6.5)) / 2, y: top - QRS - 9, size: 6.5, font: reg, color: GREY });
    titleW = CW - QRS - 14; qrFloor = top - QRS - 16;
  }
  y -= 14;
  txt(spec.kind, M, y - 4, 8.5, bold, BLUE); y -= 18;
  txt(spec.title, M, y - 8, 24, bold); y -= 30;
  if (spec.subtitle) { for (const l of wrap(spec.subtitle, reg, 11, titleW)) { txt(l, M, y, 11, reg, BLUE); y -= 15; } }
  y = Math.min(y - 6, qrFloor);

  // details box
  const cw = [78, 170, 78, CW - 78 - 170 - 78];
  const rowH = spec.meta.map((r) => Math.max(wrap(r[1], reg, 8.8, cw[1] - 14).length, wrap(r[3], reg, 8.8, cw[3] - 14).length) * 12.2 + 10);
  const boxH = rowH.reduce((a, b) => a + b, 0);
  ensure(boxH + 10);
  page.drawRectangle({ x: M, y: y - boxH, width: CW, height: boxH, color: LIGHT, borderColor: LINE, borderWidth: 0.5 });
  spec.meta.forEach((r, i) => {
    const top = y - rowH.slice(0, i).reduce((a, b) => a + b, 0);
    let x = M;
    r.forEach((c, ci) => { const f = ci % 2 === 0 ? bold : reg; wrap(c, f, 8.8, cw[ci] - 14).forEach((l, li) => txt(l, x + 7, top - 14 - li * 12.2, 8.8, f)); x += cw[ci]; });
  });
  y -= boxH + 4;

  for (const b of spec.blocks) {
    if (b.t === "h") heading(b.text);
    else if (b.t === "p") { y -= 4; para(b.text, b.muted ? 8.5 : 9, b.muted ? GREY : NAVY); y -= 2; }
    else if (b.t === "bullets") b.items.forEach((i) => bullet(i));
    else if (b.t === "table") { y -= 4; table(b.cols, b.rows, b.total); }
    else if (b.t === "groups") {
      b.groups.forEach((g, gi) => {
        ensure(64); y -= gi === 0 ? 4 : 5;
        txt(`${b.prefix ? `${b.prefix}${gi + 1}` : `${gi + 1}.`}  ${g.heading}`, M, y, 9.5, bold, BLUE); y -= 14;
        g.points.forEach((p) => {
          bullet(p);
          if (b.lines) { ensure(22); y -= 8; page.drawLine({ start: { x: M + 14, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE }); y -= 8; }
        });
      });
    }
    else if (b.t === "qr") {
      const qr = QRCode.create(b.value, { errorCorrectionLevel: "M" }).modules;
      const n = qr.size, box = 104, cell = box / (n + 4);
      ensure(box + 16); y -= 4;
      page.drawRectangle({ x: M, y: y - box, width: box, height: box, color: WHITE, borderColor: LINE, borderWidth: 0.6 });
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.get(r, c)) page.drawRectangle({ x: M + (c + 2) * cell, y: y - (r + 3) * cell, width: cell + 0.2, height: cell + 0.2, color: NAVY });
      b.caption.split("\n").forEach((l, i) => txt(l, M + box + 14, y - 30 - i * 14, 9, i === 0 ? bold : reg, i === 0 ? NAVY : GREY));
      y -= box + 8;
    }
  }

  const s = spec.signature;
  if (s) {
    heading("Signatures");
    const bh = 128, bw = s.left ? CW / 2 : CW / 2, x0 = s.left ? M : M + CW / 2, total = s.left ? CW : CW / 2;
    ensure(bh + 6);
    page.drawRectangle({ x: x0, y: y - bh, width: total, height: bh, borderColor: LINE, borderWidth: 0.6 });
    page.drawRectangle({ x: x0, y: y - 22, width: total, height: 22, color: LIGHT, borderColor: LINE, borderWidth: 0.6 });
    const rx = s.left ? M + bw : x0;
    if (s.left) { page.drawLine({ start: { x: rx, y }, end: { x: rx, y: y - bh }, thickness: 0.6, color: LINE }); txt(s.left, M + 10, y - 15, 9, bold); ["Name: ____________________", "Signature: _________________", "Date: _____________________"].forEach((l, i) => txt(l, M + 10, y - 56 - i * 24, 9)); }
    txt(s.right, rx + 10, y - 15, 9, bold);
    if (sig) { const sw = 120, sh = (sig.height / sig.width) * sw; page.drawImage(sig, { x: rx + 10, y: y - 28 - sh, width: sw, height: sh }); }
    txt(OWNER.name, rx + 10, y - 92, 9, bold); txt(OWNER.role, rx + 10, y - 104, 8, reg, GREY);
    if (s.date) txt(`Date: ${s.date}`, rx + 10, y - 116, 8, reg, GREY);
    y -= bh;
  }

  pages.forEach((p, i) => p.drawText(`${spec.footerId}  ·  Page ${i + 1} of ${pages.length}`, { x: M, y: 24, size: 7.5, font: reg, color: GREY }));
  return pdf.save();
}
