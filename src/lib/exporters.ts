/**
 * Downloads: real Excel workbooks (.xlsx, one sheet per table, numbers stay numbers)
 * and PDF reports with the business name on top. Both libraries load only when used.
 */
type Cell = string | number | null | undefined;
export interface Sheet { name: string; head: string[]; rows: Cell[][]; widths?: number[] }

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
const col = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const save = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
};

/** Write an .xlsx file: bold header row, frozen, numbers as numbers. */
export async function downloadXlsx(fileName: string, sheets: Sheet[]) {
  const { zipSync, strToU8 } = await import('fflate');
  const sheetXml = (s: Sheet) => {
    const rows = [s.head, ...s.rows].map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = `${col(ci)}${ri + 1}`;
      if (v == null || v === '') return '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${ri === 0 ? ' s="1"' : ''}><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xml(String(v))}</t></is></c>`;
    }).join('')}</row>`).join('');
    const widths = s.head.map((h, i) => s.widths?.[i] ?? Math.min(40, Math.max(10, h.length + 2, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))));
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`;
  };
  const names = sheets.map((s, i) => xml(s.name.replace(/[[\]*?:/\\]/g, ' ').slice(0, 31) || `Sheet${i + 1}`));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s)); });
  save(new Blob([zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
}

export interface PdfSection { heading?: string; head: string[]; rows: Cell[][]; numeric?: number[] }
/** A PDF report: title, a line under it, key figures in boxes, then tables. */
export async function downloadPdf(fileName: string, r: { business: string; title: string; subtitle?: string; figures?: [string, string][]; sections: PdfSection[]; footer?: string }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(23, 21, 30); doc.rect(0, 0, W, 70, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text(r.business, 40, 32);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(255, 178, 125); doc.text(r.title, 40, 50);
  if (r.subtitle) { doc.setTextColor(210, 210, 215); doc.text(r.subtitle, W - 40, 50, { align: 'right' }); }
  let y = 92;
  if (r.figures?.length) {
    const w = (W - 80 - (r.figures.length - 1) * 8) / r.figures.length;
    r.figures.forEach(([label, value], i) => {
      const x = 40 + i * (w + 8);
      doc.setFillColor(255, 241, 232); doc.roundedRect(x, y, w, 46, 6, 6, 'F');
      doc.setTextColor(107, 104, 120); doc.setFontSize(8); doc.text(label.toUpperCase(), x + 10, y + 16);
      doc.setTextColor(22, 20, 31); doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text(value, x + 10, y + 34); doc.setFont('helvetica', 'normal');
    });
    y += 64;
  }
  for (const s of r.sections) {
    if (s.heading) { doc.setTextColor(22, 20, 31); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(s.heading, 40, y + 4); doc.setFont('helvetica', 'normal'); y += 10; }
    autoTable(doc, {
      startY: y, head: [s.head], body: s.rows.map((row) => row.map((v) => (typeof v === 'number' ? v.toLocaleString('en-US') : v ?? ''))),
      margin: { left: 40, right: 40 }, styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: [234, 88, 12], textColor: 255 },
      alternateRowStyles: { fillColor: [250, 248, 246] },
      columnStyles: Object.fromEntries((s.numeric ?? []).map((i) => [i, { halign: 'right' as const }])),
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 22;
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(8); doc.setTextColor(140, 140, 150);
    doc.text(`${r.footer ?? `Made with Tilli · ${new Date().toLocaleString('en-GB')}`}`, 40, doc.internal.pageSize.getHeight() - 20);
    doc.text(`Page ${i} of ${pages}`, W - 40, doc.internal.pageSize.getHeight() - 20, { align: 'right' });
  }
  doc.save(fileName);
}
