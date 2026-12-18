/**
 * A very small PDF writer: one or more A4 pages of text and rules in Helvetica.
 * Enough for an invoice or a payslip, with no outside library.
 */

const W = 595.28;
const H = 841.89;

// Helvetica widths (per 1000 units) for the characters that need exact right alignment.
const NARROW = new Set(" .,:;'|!ijl".split(""));
const widthOf = (text: string, size: number) =>
  [...text].reduce((t, c) => t + (NARROW.has(c) ? 278 : /[0-9$#+\-_]/.test(c) ? 556 : /[A-Zmw@%&]/.test(c) ? 700 : 520), 0) * size / 1000;

// Standard fonts cover Latin-1. Anything else is swapped for a close plain character.
const plain = (s: string) =>
  s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?").replace(/([\\()])/g, "\\$1");

export type PdfPage = {
  /** y is measured from the top of the page. */
  text: (x: number, y: number, value: string, opts?: { size?: number; bold?: boolean; right?: boolean; gray?: boolean }) => void;
  rule: (y: number, x1?: number, x2?: number) => void;
  width: number;
  height: number;
};

export function buildPdf(draw: (page: PdfPage) => void): Uint8Array {
  const ops: string[] = [];
  const page: PdfPage = {
    width: W, height: H,
    text(x, y, value, opts = {}) {
      const size = opts.size ?? 11;
      const at = opts.right ? x - widthOf(value, size) : x;
      ops.push(`${opts.gray ? "0.4 0.42 0.5" : "0.08 0.08 0.17"} rg BT /${opts.bold ? "F2" : "F1"} ${size} Tf ${at.toFixed(2)} ${(H - y).toFixed(2)} Td (${plain(value)}) Tj ET`);
    },
    rule(y, x1 = 48, x2 = W - 48) {
      ops.push(`0.85 0.86 0.9 RG 0.75 w ${x1} ${(H - y).toFixed(2)} m ${x2} ${(H - y).toFixed(2)} l S`);
    },
  };
  draw(page);

  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}

export type InvoiceDoc = {
  company: string; fromEmail: string;
  number: string; clientName: string; contactName: string | null;
  issuedOn: string; dueOn: string | null; period: string;
  lines: { description: string; hours: number | null; rate: number | null; amount: number }[];
  total: number; notes: string | null;
};

const usd = (n: number) => `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

export function invoicePdf(doc: InvoiceDoc): Uint8Array {
  return buildPdf((p) => {
    const right = p.width - 48;
    p.text(48, 70, doc.company, { size: 20, bold: true });
    p.text(48, 88, doc.fromEmail, { gray: true });
    p.text(right, 70, "Invoice", { size: 20, bold: true, right: true });
    p.text(right, 88, doc.number, { right: true, gray: true });

    p.text(48, 140, "Billed to", { gray: true, size: 10 });
    p.text(48, 157, doc.clientName, { bold: true, size: 13 });
    if (doc.contactName) p.text(48, 173, doc.contactName);
    p.text(320, 140, "Issued", { gray: true, size: 10 });
    p.text(320, 157, doc.issuedOn);
    p.text(430, 140, "Due", { gray: true, size: 10 });
    p.text(430, 157, doc.dueOn ?? "On receipt");
    p.text(320, 183, "Period", { gray: true, size: 10 });
    p.text(320, 200, doc.period);

    let y = 250;
    p.text(48, y, "Description", { gray: true, size: 10 });
    p.text(370, y, "Hours", { gray: true, size: 10, right: true });
    p.text(450, y, "Rate", { gray: true, size: 10, right: true });
    p.text(right, y, "Amount", { gray: true, size: 10, right: true });
    p.rule(y + 10);
    y += 32;
    for (const line of doc.lines.slice(0, 22)) {
      p.text(48, y, line.description.slice(0, 58));
      if (line.hours !== null) p.text(370, y, line.hours.toFixed(2), { right: true });
      if (line.rate !== null) p.text(450, y, usd(line.rate), { right: true });
      p.text(right, y, usd(line.amount), { right: true });
      p.rule(y + 12);
      y += 30;
    }
    y += 8;
    p.text(450, y, "Total due", { bold: true, size: 13, right: true });
    p.text(right, y, usd(doc.total), { bold: true, size: 13, right: true });
    if (doc.notes) {
      y += 46;
      p.text(48, y, "Notes", { gray: true, size: 10 });
      doc.notes.split(/\r?\n/).slice(0, 8).forEach((row, i) => p.text(48, y + 17 + i * 15, row.slice(0, 95)));
    }
    p.text(48, p.height - 48, `Thank you. Questions about this invoice: ${doc.fromEmail}`, { gray: true, size: 10 });
  });
}
