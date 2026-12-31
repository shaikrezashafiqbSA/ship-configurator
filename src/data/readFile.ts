// Turns a dropped client document into plain lines. Table rows become "cell | cell".
export const SPEC_TYPES = ['md', 'txt', 'docx', 'pdf'];
export const extension = (name: string) => name.toLowerCase().split('.').pop() ?? '';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
export function htmlToLines(html: string): string {
  return html
    .replace(/<\/(?:td|th)>\s*<(?:td|th)[^>]*>/gi, ' | ')
    .replace(/<t[dh][^>]*>([\s\S]*?)(?=<\/tr>)/gi, (m) => m.replace(/<\/p>\s*<p[^>]*>/gi, ' ').replace(/<\/?p[^>]*>/gi, ''))
    .replace(/<\/(?:p|h\d|li|tr)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(#39|\w+);/g, (m, e) => ENTITIES[e] ?? m);
}

export interface PdfItem { str: string; transform: number[]; width: number; height: number }
/** Rebuilds lines from positioned PDF text; a wide horizontal gap marks a table column. */
export function pdfItemsToLines(items: PdfItem[]): string[] {
  const rows: { y: number; items: PdfItem[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = it.transform[5], row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (row) row.items.push(it); else rows.push({ y, items: [it] });
  }
  const lines: string[] = [];
  for (const r of rows.sort((a, b) => b.y - a.y)) {
    let text = '', endX = 0;
    for (const it of r.items.sort((a, b) => a.transform[4] - b.transform[4])) {
      const gap = it.transform[4] - endX;
      text += (text ? (gap > 14 ? ' | ' : gap > 1 && !text.endsWith(' ') ? ' ' : '') : '') + it.str;
      endX = it.transform[4] + it.width;
    }
    // A line starting in lower case or with a digit after an unfinished sentence is a wrapped line.
    const prev = lines.at(-1);
    if (prev && !/[.:;!?]$/.test(prev) && /^[a-z(]/.test(text) && !text.includes(' | ')) lines[lines.length - 1] = `${prev} ${text}`;
    else lines.push(text);
  }
  return lines;
}

export async function readSpec(file: File): Promise<string> {
  const ext = extension(file.name);
  if (ext === 'md' || ext === 'txt') return file.text();
  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    return htmlToLines((await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })).value);
  }
  if (ext === 'pdf') {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const lines: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) lines.push(...pdfItemsToLines((await (await pdf.getPage(i)).getTextContent()).items as PdfItem[]));
    if (lines.join('').length < 40) throw new Error('This PDF has no readable text. It is probably a scan; ask the client for a text PDF or Word file.');
    return lines.join('\n');
  }
  throw new Error(`.${ext} files are not supported. Use .docx, .pdf, .md or .txt.`);
}
