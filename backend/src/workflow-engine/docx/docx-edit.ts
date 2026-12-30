import { markField } from '../../utils/field-marks';
import { readDocxPackage, writeDocxPackage } from './docx-package';
import { indexTree, orderedParts, readParagraph, replaceTokens } from './docx-template';
import { LivePreview, toLivePreview } from './live-preview';
import { ancestor, cloneNode, encodeXml, findAll, parseXml, removeAttr, serializeXml, setAttr, XmlElement } from './xml-tree';

/** Sửa chữ của một đoạn, thêm đoạn ngay sau hoặc bỏ đoạn. `id` lấy từ bản xem trước của đúng tệp đang sửa. */
export interface ParagraphEdit { id: string; text?: string; insertAfter?: string[]; remove?: boolean }
export interface EditTrace { id: string; before: string | null; after: string | null; anchor?: string }
export interface EditableParagraph { text: string; /** Có hình, ghi chú hoặc mã trường: sửa được chữ quanh nó nhưng không xóa được nó. */ fixed?: true }
export interface EditableDocument extends LivePreview { paragraphs: Record<string, EditableParagraph> }
export class EditError extends Error { constructor(readonly paragraph: string, message: string) { super(message); } }

/** Đại diện cho hình, mã trường… nằm lẫn trong chữ. */
export const OBJECT = '\uFFFC';
export const MAX_EDITS = 500;
const MAX_TEXT = 20_000;

interface Segment { node: XmlElement; text: string; insert: Map<number, string>; dropped: Set<number> }
type Unit = { char: string; segment: Segment; at: number } | { char: string; node: XmlElement };
const paragraphId = (part: string, index: number) => `${part}#${index + 1}`;

/** Đọc đoạn thành từng ký tự: ngắt dòng là \n, tab là \t, vật thể là OBJECT. */
function unitsOf(paragraph: XmlElement): Unit[] {
  const units: Unit[] = [];
  const visit = (node: XmlElement) => {
    for (const item of node.children) {
      if (item.type !== 'element' || item.name === 'w:p' || item.name === 'w:pPr' || item.name === 'w:rPr') continue;
      if (item.name === 'w:t') {
        const segment: Segment = { node: item, text: readText(item), insert: new Map(), dropped: new Set() };
        for (let at = 0; at < segment.text.length; at += 1) units.push({ char: segment.text[at], segment, at });
        continue;
      }
      if (item.name === 'w:tab') { units.push({ char: '\t', node: item }); continue; }
      if (item.name === 'w:br' || item.name === 'w:cr') { units.push({ char: /type="page"/.test(item.rawAttrs) ? OBJECT : '\n', node: item }); continue; }
      if (item.name === 'w:noBreakHyphen') { units.push({ char: '-', node: item }); continue; }
      if (['w:drawing', 'w:pict', 'w:object', 'w:fldChar', 'w:instrText', 'w:footnoteReference', 'w:endnoteReference', 'w:sym', 'mc:AlternateContent'].includes(item.name)) { units.push({ char: OBJECT, node: item }); continue; }
      if (item.name === 'w:del' || item.name === 'w:delText') continue;
      visit(item);
    }
  };
  visit(paragraph);
  return units;
}
const readText = (node: XmlElement) => readParagraph({ type: 'element', name: 'w:p', rawAttrs: '', selfClosing: false, children: [node], parent: null }).text;
export const paragraphText = (paragraph: XmlElement) => unitsOf(paragraph).map((unit) => unit.char).join('');

/** Các đoạn chữ khác nhau giữa hai bản, so theo từ để chữ không đổi giữ nguyên định dạng của nó. */
function changes(before: string, after: string): Array<{ from: number; to: number; text: string }> {
  const split = (value: string) => value.match(/[\p{L}\p{N}_]+|\s|[^\p{L}\p{N}_\s]/gu) || [];
  const a = split(before); const b = split(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail); const y = b.slice(head, b.length - tail);
  const start = a.slice(0, head).join('').length;
  if (!x.length && !y.length) return [];
  if (x.length * y.length > 4_000_000) return [{ from: start, to: start + x.join('').length, text: y.join('') }];
  const width = y.length + 1;
  const table = new Uint32Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  const output: Array<{ from: number; to: number; text: string }> = [];
  let i = 0; let j = 0; let offset = start;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { offset += x[i].length; i += 1; j += 1; continue; }
    const change = { from: offset, to: offset, text: '' };
    while ((i < x.length || j < y.length) && !(i < x.length && j < y.length && x[i] === y[j])) {
      if (j >= y.length || (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) { change.to += x[i].length; offset += x[i].length; i += 1; }
      else change.text += y[j++];
    }
    output.push(change);
  }
  return output;
}

function writeRich(node: XmlElement, value: string): void {
  const pieces = value.split(/([\n\t])/);
  setText(node, pieces[0]);
  const parent = node.parent!;
  const added: XmlElement[] = [];
  for (let index = 1; index < pieces.length; index += 2) {
    added.push({ type: 'element', name: pieces[index] === '\t' ? 'w:tab' : 'w:br', rawAttrs: '', selfClosing: true, children: [], parent });
    if (pieces[index + 1]) { const next = cloneNode(node, parent); setText(next, pieces[index + 1]); added.push(next); }
  }
  parent.children.splice(parent.children.indexOf(node) + 1, 0, ...added);
}
function setText(node: XmlElement, value: string): void {
  node.selfClosing = false;
  node.children = value ? [{ type: 'text', raw: encodeXml(value), parent: node }] : [];
  if (/^\s|\s$|\s{2}/.test(value)) setAttr(node, 'xml:space', 'preserve');
}

function appendRun(paragraph: XmlElement, text: string): void {
  const mark = paragraph.children.find((item): item is XmlElement => item.type === 'element' && item.name === 'w:pPr')?.children.find((item): item is XmlElement => item.type === 'element' && item.name === 'w:rPr');
  const run: XmlElement = { type: 'element', name: 'w:r', rawAttrs: '', selfClosing: false, children: [], parent: paragraph };
  if (mark) run.children.push(cloneNode(mark, run));
  const node: XmlElement = { type: 'element', name: 'w:t', rawAttrs: '', selfClosing: false, children: [], parent: run };
  run.children.push(node);
  paragraph.selfClosing = false;
  paragraph.children.push(run);
  writeRich(node, text);
}

function rewrite(paragraph: XmlElement, id: string, next: string): void {
  const units = unitsOf(paragraph);
  const before = units.map((unit) => unit.char).join('');
  const segments = new Set<Segment>();
  for (const change of changes(before, next).reverse()) {
    if (change.text.includes(OBJECT)) throw new EditError(id, 'Đoạn này có hình hoặc mã tự động, không di chuyển được. Hãy sửa đoạn này trong Word');
    for (let index = change.from; index < change.to; index += 1) {
      const unit = units[index];
      if ('segment' in unit) { unit.segment.dropped.add(unit.at); segments.add(unit.segment); } else {
        if (unit.char === OBJECT) throw new EditError(id, 'Đoạn này có hình, ngắt trang hoặc mã tự động, không xóa được ở đây. Hãy sửa đoạn này trong Word');
        const parent = unit.node.parent!;
        parent.children = parent.children.filter((item) => item !== unit.node);
      }
    }
    if (!change.text) continue;
    const put = (segment: Segment, at: number) => { segment.insert.set(at, change.text + (segment.insert.get(at) || '')); segments.add(segment); };
    const first = units.slice(change.from, change.to).find((unit): unit is Extract<Unit, { segment: Segment }> => 'segment' in unit);
    const previous = units[change.from - 1]; const following = units[change.to];
    if (first) put(first.segment, first.at);
    else if (previous && 'segment' in previous) put(previous.segment, previous.at + 1);
    else if (following && 'segment' in following) put(following.segment, following.at);
    else if (previous) insertBeside(previous.node, change.text, 'after');
    else if (following && !('segment' in following)) insertBeside(following.node, change.text, 'before');
    else appendRun(paragraph, change.text);
  }
  for (const segment of segments) {
    let value = '';
    for (let at = 0; at <= segment.text.length; at += 1) value += (segment.insert.get(at) || '') + (at < segment.text.length && !segment.dropped.has(at) ? segment.text[at] : '');
    writeRich(segment.node, value);
  }
}
function insertBeside(node: XmlElement, text: string, side: 'before' | 'after'): void {
  const parent = node.parent!;
  const created: XmlElement = { type: 'element', name: 'w:t', rawAttrs: '', selfClosing: false, children: [], parent };
  parent.children.splice(parent.children.indexOf(node) + (side === 'after' ? 1 : 0), 0, created);
  writeRich(created, text);
}

/** Đoạn mới lấy cách trình bày của đoạn đứng trước nó. */
function cloneParagraph(source: XmlElement, text: string): XmlElement {
  const copy = cloneNode(source, source.parent);
  const properties = copy.children.find((item): item is XmlElement => item.type === 'element' && item.name === 'w:pPr');
  if (properties) properties.children = properties.children.filter((item) => item.type !== 'element' || item.name !== 'w:sectPr');
  const format = findAll(copy, 'w:r').map((run) => run.children.find((item): item is XmlElement => item.type === 'element' && item.name === 'w:rPr')).find(Boolean);
  copy.children = properties ? [properties] : [];
  removeAttr(copy, 'w14:paraId'); removeAttr(copy, 'w14:textId');
  copy.selfClosing = false;
  if (text) {
    const run: XmlElement = { type: 'element', name: 'w:r', rawAttrs: '', selfClosing: false, children: [], parent: copy };
    if (format) run.children.push(cloneNode(format, run));
    const node: XmlElement = { type: 'element', name: 'w:t', rawAttrs: '', selfClosing: false, children: [], parent: run };
    run.children.push(node); copy.children.push(run);
    writeRich(node, text);
  }
  return copy;
}

const loadTrees = (parts: Map<string, Buffer>) => orderedParts(parts).map((part) => ({ part, tree: parseXml(parts.get(part)!.toString('utf8')) }));

/** Áp các chỗ sửa vào bản sao của tệp. Mọi phần không được nhắc tới giữ nguyên từng byte. */
export function editDocument(buffer: Buffer, edits: ParagraphEdit[], own = false): { buffer: Buffer; trace: EditTrace[] } {
  const parts = readDocxPackage(buffer, own);
  const trees = loadTrees(parts);
  const located = new Map<string, XmlElement>();
  for (const { part, tree } of trees) findAll(tree, 'w:p').forEach((paragraph, index) => located.set(paragraphId(part, index), paragraph));
  const touched = new Set<string>();
  const trace: EditTrace[] = [];
  const seen = new Set<string>();
  for (const edit of edits) {
    const paragraph = located.get(edit.id);
    if (!paragraph || seen.has(edit.id)) throw new EditError(edit.id, 'Không tìm thấy đoạn cần sửa. Tải lại bản mới nhất rồi sửa tiếp');
    seen.add(edit.id);
    const before = paragraphText(paragraph);
    for (const text of [edit.text, ...(edit.insertAfter || [])]) if (text !== undefined && (typeof text !== 'string' || text.length > MAX_TEXT)) throw new EditError(edit.id, 'Nội dung đoạn không hợp lệ hoặc quá dài');
    const added = (edit.insertAfter || []).map((text) => clean(text));
    const copies = added.map((text) => cloneParagraph(paragraph, text));
    const parent = paragraph.parent!;
    parent.children.splice(parent.children.indexOf(paragraph) + 1, 0, ...copies);
    added.forEach((text) => trace.push({ id: edit.id, before: null, after: text, anchor: before }));
    if (edit.remove) {
      const siblings = parent.children.filter((item) => item.type === 'element' && item.name === 'w:p');
      if (before.includes(OBJECT) || findAll(paragraph, 'w:sectPr').length) throw new EditError(edit.id, 'Đoạn này có hình hoặc ngắt phần, không bỏ được ở đây. Hãy sửa trong Word');
      // Ô bảng phải còn ít nhất một đoạn thì Word mới mở được.
      if (siblings.length === 1 || (parent.name === 'w:tc' && parent.children.filter((item) => item.type === 'element').at(-1) === paragraph)) rewrite(paragraph, edit.id, '');
      else parent.children = parent.children.filter((item) => item !== paragraph);
      trace.push({ id: edit.id, before, after: null });
    } else if (edit.text !== undefined && clean(edit.text) !== before.normalize('NFC')) {
      // Khung chữ nổi được Word ghi hai lần (bản mới và bản dự phòng); sửa cả hai để mọi phần mềm hiện giống nhau.
      const holder = ancestor(paragraph, 'mc:AlternateContent');
      const twins = holder ? findAll(holder, 'w:p').filter((other) => other !== paragraph && paragraphText(other) === before) : [];
      [paragraph, ...(twins.length === 1 ? twins : [])].forEach((node) => rewrite(node, edit.id, clean(edit.text!)));
      trace.push({ id: edit.id, before, after: clean(edit.text) });
    }
    touched.add(edit.id.slice(0, edit.id.lastIndexOf('#')));
  }
  if (!trace.length) return { buffer, trace };
  for (const { part, tree } of trees) {
    if (!touched.has(part)) continue;
    const xml = serializeXml(tree);
    parseXml(xml);
    parts.set(part, Buffer.from(xml, 'utf8'));
  }
  const output = writeDocxPackage(parts);
  readDocxPackage(output, own);
  return { buffer: output, trace };
}
const clean = (value: string) => value.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\uE000-\uE002]/g, '');

/** Bản xem trước kèm mã từng đoạn để bấm vào sửa. `template`: tô các biến {{…}} chưa điền. */
export function readEditable(buffer: Buffer, options: { template?: boolean; own?: boolean } = {}): EditableDocument {
  const parts = readDocxPackage(buffer, options.own);
  const paragraphs: Record<string, EditableParagraph> = {};
  const counter = { value: 0 };
  for (const { part, tree } of loadTrees(parts)) {
    const nodes = findAll(tree, 'w:p');
    nodes.forEach((paragraph, index) => { const text = paragraphText(paragraph); paragraphs[paragraphId(part, index)] = { text, ...(text.includes(OBJECT) ? { fixed: true as const } : {}) }; });
    if (options.template) {
      indexTree(tree, part, counter);
      for (const paragraph of nodes) if (paragraph.meta?.tokens) replaceTokens(paragraph, paragraph.meta.tokens, paragraph.meta.tokens.map((token: { name: string }) => markField(token.name, `{{${token.name}}}`)));
      parts.set(part, Buffer.from(serializeXml(tree), 'utf8'));
    }
  }
  return { ...toLivePreview(options.template ? writeDocxPackage(parts) : buffer, () => [], true), paragraphs };
}

/** Bỏ dấu định vị ô nhập của bản xem nhanh, chỉ giữ chữ người đọc thấy. */
const unmark = (text: string) => text.replace(/\uE000[^\uE001]*\uE001|\uE002/g, '');

/** Áp lại các chỗ sửa tay lên bản vừa dựng lại. Chỗ nào chữ gốc đã đổi thì trả về để người dùng biết. `marked`: bản xem nhanh còn dấu định vị. */
export function replayEdits(buffer: Buffer, trace: EditTrace[], marked = false): { buffer: Buffer; trace: EditTrace[]; lost: EditTrace[] } {
  const parts = readDocxPackage(buffer, true);
  const texts = new Map<string, string>();
  for (const { part, tree } of loadTrees(parts)) findAll(tree, 'w:p').forEach((paragraph, index) => texts.set(paragraphId(part, index), marked ? unmark(paragraphText(paragraph)) : paragraphText(paragraph)));
  const find = (id: string, text: string): string | null => {
    if (texts.get(id) === text) return id;
    const same = [...texts].filter(([, value]) => value === text);
    return text.trim() && same.length === 1 ? same[0][0] : null;
  };
  const edits = new Map<string, ParagraphEdit>();
  const lost: EditTrace[] = [];
  for (const item of trace) {
    const target = find(item.id, item.before ?? item.anchor ?? '');
    if (!target) { lost.push(item); continue; }
    const edit = edits.get(target) || { id: target };
    if (item.before === null) edit.insertAfter = [...(edit.insertAfter || []), item.after!];
    else if (item.after === null) edit.remove = true;
    else edit.text = item.after;
    edits.set(target, edit);
  }
  return edits.size ? { ...editDocument(buffer, [...edits.values()], true), lost } : { buffer, trace: [], lost };
}

const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/**
 * Lỗi gõ dấu ngoặc và thiếu khoảng trắng sau biến, nhận ra được chắc chắn. Chỉ là đề nghị: người quản lý mẫu xem
 * từng chỗ rồi mới lưu thành phiên bản mới, tệp gốc không đổi.
 */
export function suggestRepairs(paragraphs: Record<string, EditableParagraph>): Array<{ id: string; before: string; after: string }> {
  const names = new Map<string, string>();
  const known = Object.values(paragraphs).map((item) => item.text);
  known.forEach((text) => { for (const match of text.matchAll(/\{\{([^{}\n]+)\}\}/g)) names.set(fold(match[1]), names.get(fold(match[1])) || match[1].trim()); });
  const output: Array<{ id: string; before: string; after: string }> = [];
  for (const [id, { text }] of Object.entries(paragraphs)) {
    if (!/[{}]/.test(text)) continue;
    let next = text
      .replace(/\{{3,}\s*([^{}\n]+?)\s*\}{2,}/g, '{{$1}}').replace(/\{{2}\s*([^{}\n]+?)\s*\}{3,}/g, '{{$1}}')
      .replace(/(^|[^{])\{([^{}\n]+)\}\}/g, '$1{{$2}}').replace(/\{\{([^{}\n]+)\}(?!\})/g, '{{$1}}')
      .replace(/(^|[^{])\{([\p{L}][\p{L}\p{N}_ ]{1,60})\}(?!\})/gu, (_all, lead: string, name: string) => `${lead}{{${names.get(fold(name)) || (/\s/.test(name) ? pascal(name) : name)}}}`);
    // Còn lại các dấu }} không có dấu mở: tên biến đứng ngay trước thì thêm dấu mở, trong ngoặc đơn chưa đóng thì là dấu ).
    let cursor = 0; let result = '';
    for (const match of next.matchAll(/\{\{[^{}\n]+\}\}|\}\}/g)) {
      const lead = next.slice(cursor, match.index);
      if (match[0] !== '}}') { result += lead + match[0]; cursor = match.index! + match[0].length; continue; }
      const name = /(^|[\s/,(:;-])([A-Za-z_][A-Za-z0-9_]{1,60})$/.exec(lead);
      const plain = (result + lead).replace(/\{\{[^{}\n]+\}\}/g, '');
      if ((plain.match(/\(/g) || []).length > (plain.match(/\)/g) || []).length) result += `${lead})`;
      else if (name && (names.has(fold(name[2])) || /[\/,]\s*$/.test(lead.slice(0, lead.length - name[2].length)))) result += `${lead.slice(0, lead.length - name[2].length)}{{${names.get(fold(name[2])) || name[2]}}}`;
      else result += lead;
      cursor = match.index! + 2;
    }
    // Biến dính liền chữ sau nó in ra cũng dính; "{{SoTien}}đ" là đơn vị nên giữ nguyên.
    next = (result + next.slice(cursor)).replace(/\}\}(?=\p{L})(?!đ(?!\p{L}))/gu, '}} ');
    if (next !== text) output.push({ id, before: text, after: next });
  }
  return output;
}
const pascal = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').split(/\s+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join('');
