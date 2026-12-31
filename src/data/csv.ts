export type CsvRow = Record<string, string>;

export function parseCsv(text: string): { columns: string[]; rows: CsvRow[] } {
  const lines: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); lines.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); lines.push(row); }
  const [columns = [], ...body] = lines.filter((l) => l.some((c) => c.trim()));
  const head = columns.map((c) => c.trim());
  return { columns: head, rows: body.map((l) => Object.fromEntries(head.map((h, i) => [h, (l[i] ?? '').trim()]))) };
}
