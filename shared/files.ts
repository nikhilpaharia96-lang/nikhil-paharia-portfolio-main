/** Business OS attachments: what may be uploaded. Pure so the browser and the server apply the same rules. */
export const MAX_FILE_BYTES = 3 * 1024 * 1024; // JSON/base64 upload through a serverless function (4.5 MB request cap)
export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  txt: "text/plain", csv: "text/csv", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const safeName = (n: string) => n.replace(/[\u0000-\u001f\u007f/\\]/g, "").replace(/[^\p{L}\p{N} ._()-]/gu, "_").replace(/^\.+/, "").trim().slice(0, 100);
export const extOf = (n: string) => (n.split(".").length > 1 ? n.split(".").pop()!.toLowerCase() : "");
/** Magic-number check so a renamed .exe/.html can't pass as a PDF or image. Text/CSV must be valid UTF-8 without NULs. */
export function sniffOk(ext: string, b: Uint8Array): boolean {
  const s = (...x: number[]) => x.every((v, i) => b[i] === v);
  switch (ext) {
    case "pdf": return s(0x25, 0x50, 0x44, 0x46);
    case "png": return s(0x89, 0x50, 0x4e, 0x47);
    case "jpg": case "jpeg": return s(0xff, 0xd8, 0xff);
    case "webp": return s(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45;
    case "docx": case "xlsx": case "pptx": return s(0x50, 0x4b, 0x03, 0x04);
    case "txt": case "csv": return !b.slice(0, 4096).includes(0);
    default: return false;
  }
}
