import { PDFDocument, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import QRCode from "qrcode";
import { INTER_REGULAR_BASE64, INTER_BOLD_BASE64 } from "../../api/_lib/pdfFonts";
import { OWNER, addDaysISO, longDate, splitMilestones, sumItems, type Quotation } from "../../shared/quotation";

/**
 * Builds the client-facing quotation PDF (A4) in the browser from a Quotation.
 * Structure: details box · 1 Scope of Work · 2 Commercials · 3 Payment Schedule · 4 Timeline · 5 Terms · 6 Acceptance (+ signature).
 * Fonts: Inter subset (Latin + ₹), embedded from the same file the booking PDF uses.
 */

const safe = (s: string) => (s ?? "").replace(/[\r\t]+/g, " ").replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u20B9\n]/g, "?");
const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const BLUE = rgb(0.07, 0.4, 0.945);
const NAVY = rgb(0.06, 0.09, 0.16);
const GREY = rgb(0.39, 0.45, 0.55);
const LIGHT = rgb(0.935, 0.957, 1);
const LINE = rgb(0.8, 0.85, 0.93);
const WHITE = rgb(1, 1, 1);

const W = 595.28, H = 841.89, M = 44, CW = W - M * 2, TOP = H - 66, BOTTOM = 48;

/** onlineUrl (optional): the client link; when given and short enough, a "scan to view online" QR code is printed top-right of page 1. */
export async function buildQuotationPdf(q: Quotation, signatureUrl = "/signature.png", onlineUrl?: string): Promise<Uint8Array> {
  const total = sumItems(q.items);
  const pays = splitMilestones(total, q.milestones);
  const validUntil = addDaysISO(q.date, q.validDays);

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Quotation ${q.number} - ${q.title}`);
  pdf.setAuthor(OWNER.name);
  pdf.registerFontkit(fontkit);
  const reg = await pdf.embedFont(INTER_REGULAR_BASE64);
  const bold = await pdf.embedFont(INTER_BOLD_BASE64);

  let sig: PDFImage | null = null;
  if (q.signed) {
    try {
      const r = await fetch(signatureUrl);
      if (r.ok) sig = await pdf.embedPng(new Uint8Array(await r.arrayBuffer()));
    } catch { sig = null; }
  }

  let page: PDFPage;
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
  const txt = (s: string, x: number, yy: number, size: number, font: PDFFont = reg, color = NAVY) =>
    page.drawText(safe(s), { x, y: yy, size, font, color });
  const txtR = (s: string, xr: number, yy: number, size: number, font: PDFFont = reg, color = NAVY) =>
    page.drawText(safe(s), { x: xr - font.widthOfTextAtSize(safe(s), size), y: yy, size, font, color });

  const newPage = () => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    txt(`${OWNER.name.toUpperCase()}  ·  WEB DEVELOPER, ${OWNER.place.toUpperCase()}`, M, H - 34, 8, bold);
    txt(`WhatsApp ${OWNER.whatsapp}  |  ${OWNER.site}`, M, H - 46, 7.5, reg, GREY);
    page.drawLine({ start: { x: M, y: H - 54 }, end: { x: W - M, y: H - 54 }, thickness: 1.2, color: BLUE });
    y = TOP;
  };
  const ensure = (h: number) => { if (y - h < BOTTOM) newPage(); };

  const heading = (s: string) => { ensure(60); y -= 12; txt(s, M, y, 12, bold); y -= 18; };
  const para = (s: string, size = 9, color = NAVY, indent = 0) => {
    for (const l of wrap(s, reg, size, CW - indent)) { ensure(size + 5); txt(l, M + indent, y, size, reg, color); y -= size + 4; }
  };

  /** Generic table: cols = [{w, align?}] widths sum to CW. rows are string[][]; first row is the header. */
  const table = (cols: { w: number; right?: boolean; boldCol?: boolean }[], rows: string[][], opts: { totalRow?: boolean } = {}) => {
    const pad = 7, size = 8.8, lh = 12.2;
    rows.forEach((row, ri) => {
      const head = ri === 0, total = opts.totalRow && ri === rows.length - 1;
      const cells = row.map((c, ci) => wrap(c, head || total || cols[ci].boldCol ? bold : reg, size, cols[ci].w - pad * 2));
      const h = Math.max(...cells.map((c) => c.length)) * lh + 10;
      ensure(h + (head ? lh * 3 : 0));
      const fill = head ? NAVY : total ? BLUE : ri % 2 === 0 ? LIGHT : WHITE;
      page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: fill, borderColor: LINE, borderWidth: 0.4 });
      let x = M;
      cells.forEach((lines, ci) => {
        const f = head || total || cols[ci].boldCol ? bold : reg;
        const color = head || total ? WHITE : NAVY;
        lines.forEach((l, li) => {
          const ty = y - 14 - li * lh;
          if (cols[ci].right) txtR(l, x + cols[ci].w - pad, ty, size, f, color); else txt(l, x + pad, ty, size, f, color);
        });
        x += cols[ci].w;
      });
      y -= h;
    });
    y -= 6;
  };

  // ── page 1: title + details ──
  newPage();
  const QR = 92;
  let titleW = CW, qrFloor = Infinity;
  if (onlineUrl && onlineUrl.length <= 1800) {
    const m = QRCode.create(onlineUrl, { errorCorrectionLevel: "L" }).modules;
    const cell = QR / (m.size + 4), x0 = W - M - QR, top = TOP;
    page.drawRectangle({ x: x0, y: top - QR, width: QR, height: QR, color: WHITE, borderColor: LINE, borderWidth: 0.6 });
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(r, c)) page.drawRectangle({ x: x0 + (c + 2) * cell, y: top - (r + 3) * cell, width: cell + 0.2, height: cell + 0.2, color: NAVY });
    const cap = "Scan to view online";
    page.drawText(cap, { x: x0 + (QR - reg.widthOfTextAtSize(cap, 6.5)) / 2, y: top - QR - 9, size: 6.5, font: reg, color: GREY });
    titleW = CW - QR - 14; qrFloor = top - QR - 16;
  }
  y -= 14; txt("Quotation", M, y - 8, 26, bold); y -= 32;
  for (const l of wrap(q.title + (q.subtitle ? ` — ${q.subtitle}` : ""), reg, 11, titleW)) { txt(l, M, y, 11, reg, BLUE); y -= 15; }
  y = Math.min(y - 6, qrFloor);

  const client = [q.clientName, q.clientCompany].filter(Boolean).join(", ") || "Client / Business Name";
  const contact = [q.clientPhone && `+91 ${q.clientPhone}`, q.clientEmail].filter(Boolean).join("  |  ");
  const boxRows: [string, string, string, string][] = [
    ["Quotation No.", q.number, "Date", longDate(q.date)],
    ["Prepared for", client, "Valid until", longDate(validUntil)],
    ["Prepared by", `${OWNER.name}\n${OWNER.role}`, "Contact", `${OWNER.whatsapp} (WhatsApp)\n${OWNER.site}`],
  ];
  const cw = [84, 160, 70, CW - 84 - 160 - 70];
  const rowH = boxRows.map((r) => Math.max(wrap(r[1], reg, 8.8, cw[1] - 14).length, wrap(r[3], reg, 8.8, cw[3] - 14).length) * 12.2 + 10);
  const boxH = rowH.reduce((a, b) => a + b, 0);
  page.drawRectangle({ x: M, y: y - boxH, width: CW, height: boxH, color: LIGHT, borderColor: LINE, borderWidth: 0.5 });
  boxRows.forEach((r, i) => {
    const top = y - rowH.slice(0, i).reduce((a, b) => a + b, 0);
    let x = M;
    r.forEach((c, ci) => {
      wrap(c, ci % 2 === 0 ? bold : reg, 8.8, cw[ci] - 14).forEach((l, li) => txt(l, x + 7, top - 14 - li * 12.2, 8.8, ci % 2 === 0 ? bold : reg));
      x += cw[ci];
    });
  });
  y -= boxH;
  if (contact) { y -= 14; para(`Client contact: ${contact}`, 8, GREY); }

  // ── 1 Scope ──
  heading("1. Scope of Work");
  if (q.intro.trim()) { para(q.intro); y -= 3; }
  if (q.modules.length) table([{ w: 120, boldCol: true }, { w: CW - 120 }], [["Module", "Inclusions"], ...q.modules.map((m) => [m.name, m.details])]);

  // ── 2 Commercials ──
  heading("2. Commercials");
  table([{ w: 150, boldCol: true }, { w: CW - 150 - 90 }, { w: 90, right: true }],
    [["Item", "Basis", "Amount"], ...q.items.map((i) => [i.item, i.basis, rs(Math.round(i.amount))]), ["Total project cost", "One-time, fixed for the scope in Section 1", rs(total)]], { totalRow: true });
  if (q.recurring.length) {
    const monthly = sumItems(q.recurring);
    y -= 4; para("Monthly services (billed every month, separate from the one-time cost above)", 9, BLUE);
    y -= 2;
    table([{ w: 150, boldCol: true }, { w: CW - 150 - 90 }, { w: 90, right: true }],
      [["Service", "Included", "Per month"], ...q.recurring.map((i) => [i.item, i.basis, rs(Math.round(i.amount))]), ["Monthly total", `First month: ${rs(total + monthly)} (one-time ${rs(total)} + monthly ${rs(monthly)}), then ${rs(monthly)}/month`, rs(monthly)]], { totalRow: true });
  }
  if (q.commercialNote.trim()) { y -= 6; para(q.commercialNote, 8.5, GREY); }

  // ── 3 Payment schedule ──
  heading("3. Payment Schedule");
  table([{ w: CW - 70 - 110 }, { w: 70 }, { w: 110, right: true }],
    [["Milestone", "Share", "Amount (INR)"], ...pays.map((p) => [p.label, `${p.percent}%`, rs(p.amount)]), ["Total", "100%", rs(total)]], { totalRow: true });

  // ── 4 Timeline ──
  if (q.timeline.length) {
    heading("4. Timeline");
    table([{ w: CW - 150 }, { w: 150 }], [["Phase", "Duration"], ...q.timeline.map((t) => [t.phase, t.duration])]);
    if (q.timelineNote.trim()) { y -= 6; para(q.timelineNote, 8.5, GREY); }
  }

  // ── 5 Terms ──
  heading("5. Terms and Conditions");
  const bullet = (t: string) => {
    const lines = wrap(t, reg, 8.8, CW - 14);
    ensure(lines.length * 12.4 + 2);
    txt("•", M + 2, y, 8.8, bold, BLUE);
    lines.forEach((l) => { txt(l, M + 14, y, 8.8); y -= 12.4; });
    y -= 1.5;
  };
  const groups = [{ heading: "Validity", points: [`Prices are valid for ${q.validDays} days from the date of this quotation (until ${longDate(validUntil)}).`] },
    ...q.termGroups.map((g) => ({ heading: g.heading, points: g.points.filter((p) => p.trim()) })).filter((g) => g.points.length)];
  groups.forEach((g, gi) => {
    ensure(64); y -= gi === 0 ? 0 : 5;
    txt(`5.${gi + 1}  ${g.heading}`, M, y, 9.5, bold, BLUE); y -= 14;
    g.points.forEach(bullet);
  });

  // ── 6 Acceptance ──
  heading("6. Acceptance");
  const boxW = CW / 2, bh = 128;
  ensure(bh + 6);
  page.drawRectangle({ x: M, y: y - bh, width: CW, height: bh, borderColor: LINE, borderWidth: 0.6 });
  page.drawRectangle({ x: M, y: y - 22, width: CW, height: 22, color: LIGHT, borderColor: LINE, borderWidth: 0.6 });
  page.drawLine({ start: { x: M + boxW, y }, end: { x: M + boxW, y: y - bh }, thickness: 0.6, color: LINE });
  txt("Accepted by (Client)", M + 10, y - 15, 9, bold);
  txt(`For ${OWNER.name}`, M + boxW + 10, y - 15, 9, bold);
  ["Name: ____________________", "Signature: _________________", "Date: _____________________"].forEach((l, i) => txt(l, M + 10, y - 56 - i * 24, 9));
  const sx = M + boxW + 10;
  if (sig) { const sw = 120, sh = (sig.height / sig.width) * sw; page.drawImage(sig, { x: sx, y: y - 28 - sh, width: sw, height: sh }); }
  txt(OWNER.name, sx, y - 92, 9, bold);
  txt(OWNER.role, sx, y - 104, 8, reg, GREY);
  txt(`Date: ${longDate(q.date)}`, sx, y - 116, 8, reg, GREY);
  y -= bh;

  pages.forEach((p, i) => p.drawText(`${q.number}  ·  Page ${i + 1} of ${pages.length}`, { x: M, y: 24, size: 7.5, font: reg, color: GREY }));
  return pdf.save();
}
