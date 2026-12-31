// Turns the sample RFQ into the formats a client would really send: .docx and .pdf.
// Run: npm run specs   (the PDF step needs Chrome or Edge installed)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

const base = 'client_rfq_selat_harbour_tug';
const lines = readFileSync(`specs/${base}.md`, 'utf8').split('\n');
type Block = { kind: 'h1' | 'h2' | 'p' | 'li'; text: string } | { kind: 'table'; rows: string[][] };
const blocks: Block[] = [];
for (const l of lines) {
  if (!l.trim()) continue;
  if (l.startsWith('|')) {
    if (/^\|[\s|:-]+$/.test(l)) continue;
    const cells = l.slice(1, l.lastIndexOf('|')).split('|').map((c) => c.trim());
    const last = blocks.at(-1);
    if (last?.kind === 'table') last.rows.push(cells); else blocks.push({ kind: 'table', rows: [cells] });
  } else if (l.startsWith('## ')) blocks.push({ kind: 'h2', text: l.slice(3) });
  else if (l.startsWith('# ')) blocks.push({ kind: 'h1', text: l.slice(2) });
  else if (l.startsWith('- ')) blocks.push({ kind: 'li', text: l.slice(2) });
  else blocks.push({ kind: 'p', text: l });
  // A heading or paragraph between tables keeps them separate.
}

const margins = { top: 80, bottom: 80, left: 120, right: 120 };
const doc = new Document({
  styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
  sections: [{
    children: blocks.flatMap((b) => {
      if (b.kind === 'table') return [
        new Table({ width: { size: 9000, type: WidthType.DXA }, columnWidths: [3000, 6000], rows: b.rows.map((r, i) => new TableRow({ tableHeader: i === 0, children: r.map((c, j) => new TableCell({ margins, width: { size: j ? 6000 : 3000, type: WidthType.DXA }, shading: i === 0 ? { fill: 'DDE6EC' } : undefined, children: [new Paragraph({ children: [new TextRun({ text: c, bold: i === 0 })] })] })) })) }),
        new Paragraph({ text: '' }),
      ];
      if (b.kind === 'li') return [new Paragraph({ text: b.text, bullet: { level: 0 } })];
      return [new Paragraph({ text: b.text, spacing: { after: 140 }, heading: b.kind === 'h1' ? HeadingLevel.HEADING_1 : b.kind === 'h2' ? HeadingLevel.HEADING_2 : undefined })];
    }),
  }],
});
writeFileSync(`specs/${base}.docx`, await Packer.toBuffer(doc));

const html = `<!doctype html><meta charset="utf-8"><title>RFP</title><style>@page{size:A4;margin:22mm}body{font:11pt/1.45 Calibri,Arial,sans-serif;color:#1a2229}h1{font-size:19pt}h2{font-size:13pt;margin-top:18pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #9aa8b2;padding:5pt 8pt;text-align:left}td:first-child,th:first-child{width:34%}th{background:#dde6ec}tr{break-inside:avoid}</style>` +
  blocks.map((b) => b.kind === 'table' ? `<table>${b.rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('')}</table>` : `<${b.kind}>${b.text}</${b.kind}>`).join('');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
if (!chrome) console.log('No Chrome or Edge found: skipped the PDF');
else {
  const dir = mkdtempSync(join(tmpdir(), 'spec-'));
  writeFileSync(join(dir, 'rfq.html'), html);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', `--user-data-dir=${join(dir, 'profile')}`, '--no-pdf-header-footer', `--print-to-pdf=${resolve(`specs/${base}.pdf`)}`, pathToFileURL(join(dir, 'rfq.html')).href], { stdio: 'ignore' });
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log('Wrote sample specs');
