import { humanize } from '../core/suggest';
import { MARK_CLOSE, MARK_OPEN, MARK_SPLIT } from '../../utils/field-marks';
import { ANNEX_SLOT } from './docx-template';
import { readDocxPackage } from './docx-package';
import { decodeXml, findAll, attr, parseXml, XmlElement } from './xml-tree';

/** Một mẩu chữ. Có `k` nghĩa là chữ do trường `k` điền vào; `t` rỗng là trường chưa có dữ liệu. */
export interface LiveRun { t: string; b?: true; i?: true; u?: true; z?: number; k?: string; r?: number; n?: number }
export type LiveBlock =
  | { kind: 'p'; /** Mã đoạn, chỉ có khi mở để sửa. */ id?: string; runs: LiveRun[]; align?: 'center' | 'right' | 'justify'; indent?: number; bullet?: true }
  | { kind: 'table'; grid?: true; rows: Array<Array<{ blocks: LiveBlock[]; span?: number; width?: number; joined?: true }>> };
/** `fields`: ô đã điền trên văn bản → các trường của biểu mẫu tạo ra nó, viết thường. */
export interface LivePreview { blocks: LiveBlock[]; fields: Record<string, string[]>; /** Tên tiếng Việt suy từ tên biến, dùng khi màn hình chưa có nhãn riêng. */ labels: Record<string, string>; truncated?: true }

interface Style { basedOn?: string; align?: string; b?: boolean; i?: boolean; size?: number }
interface Scan { styles: Map<string, Style>; marks: Map<string, number>; left: number; ids?: Map<XmlElement, string> }

const MAX_BLOCKS = 4_000;
const child = (node: XmlElement | undefined, name: string) => node?.children.find((item): item is XmlElement => item.type === 'element' && item.name === name);
const elements = (node: XmlElement) => node.children.filter((item): item is XmlElement => item.type === 'element');
const on = (node: XmlElement | undefined): boolean | undefined => (node ? !['0', 'false', 'none'].includes(attr(node, 'w:val') ?? '1') : undefined);
const number = (value: string | undefined): number | undefined => { const parsed = Number(value); return value !== undefined && Number.isFinite(parsed) ? parsed : undefined; };

/** Đổi DOCX đã điền thành khối chữ để trình duyệt vẽ ngay. Đây là bản xem nhanh, bản in vẫn là PDF. */
export function toLivePreview(buffer: Buffer, sourcesOf: (key: string) => string[], editable = false): LivePreview {
  const parts = readDocxPackage(buffer, true);
  const scan: Scan = { styles: readStyles(parts.get('word/styles.xml')?.toString('utf8')), marks: new Map(), left: MAX_BLOCKS, ...(editable ? { ids: new Map() } : {}) };
  const blocks: LiveBlock[] = [];
  const names = [...parts.keys()];
  const open = (part: string, xml: string) => { const tree = parseXml(xml); if (scan.ids) findAll(tree, 'w:p').forEach((node, index) => scan.ids!.set(node, `${part}#${index + 1}`)); return tree; };
  const side = (kind: 'header' | 'footer') => names.filter((name) => new RegExp(`^word/${kind}\\d*\\.xml$`).test(name)).sort()
    .map((name) => [name, parts.get(name)!.toString('utf8')]).filter(([, xml]) => editable || xml.includes(MARK_OPEN))
    .forEach(([name, xml]) => blocks.push(...readBlocks(rootOf(open(name, xml)), scan)));
  side('header');
  const body = findAll(open('word/document.xml', parts.get('word/document.xml')!.toString('utf8')), 'w:body')[0];
  if (body) blocks.push(...readBlocks(body, scan));
  side('footer');
  const keys = [...new Set([...scan.marks.keys()].map((entry) => entry.split('#')[0]))];
  return { blocks, labels: Object.fromEntries(keys.map((key) => [key, humanize(key)])), fields: Object.fromEntries(keys.map((key) => [key, [...new Set([key, ...sourcesOf(key)].map((name) => name.toLowerCase()))]])), ...(scan.left <= 0 ? { truncated: true as const } : {}) };
}

const rootOf = (tree: XmlElement): XmlElement => elements(tree)[0];

function readStyles(xml?: string): Map<string, Style> {
  const styles = new Map<string, Style>();
  if (!xml) return styles;
  for (const node of findAll(parseXml(xml), 'w:style')) {
    const id = attr(node, 'w:styleId');
    if (!id) continue;
    const run = child(node, 'w:rPr');
    const size = child(run, 'w:sz');
    const align = child(child(node, 'w:pPr'), 'w:jc');
    const base = child(node, 'w:basedOn');
    styles.set(id, { basedOn: base && attr(base, 'w:val'), align: align && attr(align, 'w:val'), b: on(child(run, 'w:b')), i: on(child(run, 'w:i')), size: size && number(attr(size, 'w:val')) });
  }
  return styles;
}

function styleOf(styles: Map<string, Style>, id: string | undefined): Style {
  const result: Style = {};
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    if (!style) break;
    result.align ??= style.align; result.b ??= style.b; result.i ??= style.i; result.size ??= style.size;
    id = style.basedOn;
  }
  return result;
}

function readBlocks(parent: XmlElement, scan: Scan): LiveBlock[] {
  const blocks: LiveBlock[] = [];
  for (const node of elements(parent)) {
    if (scan.left <= 0) break;
    if (node.name === 'w:p') { scan.left -= 1; blocks.push(...readParagraph(node, scan)); }
    else if (node.name === 'w:tbl') { scan.left -= 1; blocks.push(readTable(node, scan)); }
    else if (node.name === 'w:sdt') { const content = child(node, 'w:sdtContent'); if (content) blocks.push(...readBlocks(content, scan)); }
  }
  return blocks;
}

function readTable(table: XmlElement, scan: Scan): LiveBlock {
  const properties = child(table, 'w:tblPr');
  const lined = (borders: XmlElement | undefined) => !!borders && elements(borders).some((edge) => !['nil', 'none'].includes(attr(edge, 'w:val') || 'nil'));
  const style = child(properties, 'w:tblStyle');
  const grid = lined(child(properties, 'w:tblBorders')) || /grid|luoi/i.test((style && attr(style, 'w:val')) || '')
    || findAll(table, 'w:tcBorders').some(lined);
  const rows = elements(table).filter((row) => row.name === 'w:tr').map((row) => elements(row).filter((cell) => cell.name === 'w:tc').map((cell) => {
    const props = child(cell, 'w:tcPr');
    const span = child(props, 'w:gridSpan');
    const merge = child(props, 'w:vMerge');
    const width = child(props, 'w:tcW');
    const spanned = span ? number(attr(span, 'w:val')) : undefined;
    const joined = !!merge && attr(merge, 'w:val') !== 'restart';
    const wide = width && attr(width, 'w:type') !== 'pct' ? number(attr(width, 'w:w')) : undefined;
    return { blocks: joined ? [] : readBlocks(cell, scan), ...(spanned && spanned > 1 ? { span: spanned } : {}), ...(wide ? { width: wide } : {}), ...(joined ? { joined: true as const } : {}) };
  }));
  return { kind: 'table', ...(grid ? { grid: true as const } : {}), rows };
}

/** Khung chữ nổi được tách thành khối riêng đặt trước đoạn chứa nó. */
function readParagraph(paragraph: XmlElement, scan: Scan): LiveBlock[] {
  const properties = child(paragraph, 'w:pPr');
  const styleNode = child(properties, 'w:pStyle');
  const style = styleOf(scan.styles, styleNode && attr(styleNode, 'w:val'));
  const jc = child(properties, 'w:jc');
  const align = (jc && attr(jc, 'w:val')) || style.align;
  const indent = child(properties, 'w:ind');
  const left = indent && number(attr(indent, 'w:left') ?? attr(indent, 'w:start'));
  const floating: LiveBlock[] = [];
  const runs: LiveRun[] = [];
  let mark: { key: string; row?: number; n: number } | null = null;
  let heading: string | null = null;

  const push = (text: string, format: Partial<LiveRun>) => {
    const last = runs[runs.length - 1];
    const extra: Partial<LiveRun> = mark ? { k: mark.key, n: mark.n, ...(mark.row === undefined ? {} : { r: mark.row }) } : {};
    if (last && last.k === extra.k && last.r === extra.r && last.n === extra.n && last.b === format.b && last.i === format.i && last.u === format.u && last.z === format.z) last.t += text;
    else if (text) runs.push({ t: text, ...format, ...extra });
  };
  const write = (text: string, format: Partial<LiveRun>) => {
    let plain = '';
    const flush = () => { if (plain) push(plain, format); plain = ''; };
    for (const char of text) {
      if (char === MARK_OPEN) { flush(); heading = ''; }
      else if (char === MARK_SPLIT && heading !== null) {
        const [key, row] = heading.split('#');
        const n = scan.marks.get(heading) || 0;
        scan.marks.set(heading, n + 1);
        mark = { key, n, ...(row === undefined ? {} : { row: Number(row) }) };
        heading = null;
        runs.push({ t: '', ...format, k: key, n, ...(row === undefined ? {} : { r: Number(row) }) });
      } else if (char === MARK_CLOSE) { flush(); mark = null; }
      else if (heading !== null) heading += char;
      else plain += char;
    }
    flush();
  };
  const visit = (node: XmlElement, format: Partial<LiveRun>) => {
    for (const item of elements(node)) {
      if (item.name === 'w:r') {
        const props = child(item, 'w:rPr');
        const size = child(props, 'w:sz');
        const bold = on(child(props, 'w:b')) ?? style.b;
        const italic = on(child(props, 'w:i')) ?? style.i;
        const half = (size && number(attr(size, 'w:val'))) ?? style.size;
        if (on(child(props, 'w:vanish'))) continue;
        visit(item, { ...(bold ? { b: true } : {}), ...(italic ? { i: true } : {}), ...(on(child(props, 'w:u')) ? { u: true } : {}), ...(half ? { z: half / 2 } : {}) });
      } else if (item.name === 'w:t') write(decodeXml(item.children.map((entry) => (entry.type === 'text' ? entry.raw : '')).join('')).replaceAll(ANNEX_SLOT, '[Phụ lục đính kèm được ghép tại đây]'), format);
      else if (item.name === 'w:tab') write('\t', format);
      else if (item.name === 'w:br' || item.name === 'w:cr') write('\n', format);
      else if (item.name === 'w:noBreakHyphen') write('-', format);
      else if (item.name === 'w:txbxContent') floating.push(...readBlocks(item, scan));
      else if (!['w:pPr', 'w:rPr', 'w:del', 'mc:Fallback', 'w:instrText'].includes(item.name)) visit(item, format);
    }
  };
  visit(paragraph, {});
  return [...floating, {
    kind: 'p', ...(scan.ids ? { id: scan.ids.get(paragraph) } : {}), runs,
    ...(align === 'center' ? { align: 'center' as const } : ['right', 'end'].includes(align || '') ? { align: 'right' as const } : ['both', 'distribute'].includes(align || '') ? { align: 'justify' as const } : {}),
    ...(left && left > 0 ? { indent: Math.min(left, 4_000) } : {}), ...(child(properties, 'w:numPr') ? { bullet: true as const } : {}),
  }];
}
