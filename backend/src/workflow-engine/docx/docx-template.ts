import { isMissing, lookup } from '../core/conditions';
import { Binding, DocumentDef, EvalContext, FieldDef, PARSER_VERSION, RepeatRegion } from '../core/types';
import { defaultFormatter, formatValue } from '../core/values';
import { markField } from '../../utils/field-marks';
import { DocxParts, readDocxPackage, sha256, writeDocxPackage } from './docx-package';
import {
  ancestor, attr, cloneNode, decodeXml, encodeXml, findAll, parseXml, removeAttr, serializeXml, setAttr, walk, XmlElement, XmlNode,
} from './xml-tree';

export const ANNEX_SLOT = '__KHAI_TOAN_SLOT__';
const STANDARD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
/** Tên cũ từng dùng chung cho nhiều loại giá trong cùng một mẫu. */
const AMBIGUOUS_NAMES = new Set(['GiaGoiThau', 'GiaGoiThauBangChu']);

export interface Occurrence {
  id: string;
  name: string;
  part: string;
  paragraph: number;
  table: string | null;
  runs: number;
  split: boolean;
  standard: boolean;
  textBox: boolean;
  context: string;
  contextHash: string;
}
export interface TemplateIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  part: string;
  paragraph?: number;
  occurrenceId?: string;
  /** Khóa để người duyệt mẫu chấp nhận nội dung cố định. */
  ackId?: string;
}
export interface TemplateAnalysis {
  /** Nhãn người soạn đã gõ khi đặt ô; biến không có ở đây thì nhãn suy ra từ tên. */
  labels?: Record<string, string>;
  parserVersion: string;
  sha256: string;
  occurrences: Occurrence[];
  names: Array<{ name: string; count: number; standard: boolean; ambiguous: boolean }>;
  issues: TemplateIssue[];
  paragraphs: number;
  tables: number;
}

interface Segment { node: XmlElement; text: string; start: number }
interface Token { id: string; name: string; start: number; end: number }

const SUPPORTED_PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;
const OTHER_TEXT_PART = /^word\/(comments|glossary\/document)\.xml$/;

const wordText = (node: XmlElement) => node.children
  .map((child) => (child.type === 'text' ? decodeXml(child.raw) : child.type === 'other' && child.raw.startsWith('<![CDATA[') ? child.raw.slice(9, -3) : '')).join('');

/** Ghép chữ của một đoạn; ngắt dòng, tab và mã trường là ranh giới, token không được nối qua. */
export function readParagraph(paragraph: XmlElement): { text: string; segments: Segment[] } {
  const segments: Segment[] = [];
  let text = '';
  const visit = (node: XmlNode) => {
    if (node.type !== 'element') return;
    if (node !== paragraph && node.name === 'w:p') return;
    if (node.name === 'w:t') {
      const value = wordText(node);
      segments.push({ node, text: value, start: text.length });
      text += value;
      return;
    }
    if (['w:br', 'w:cr', 'w:tab', 'w:fldChar', 'w:instrText', 'w:delText', 'w:drawing', 'w:pict'].includes(node.name)) {
      if (ancestor(node, 'w:pPr') === null) text += '\n';
      if (node.name === 'w:instrText' || node.name === 'w:delText') return;
    }
    node.children.forEach(visit);
  };
  paragraph.children.forEach(visit);
  return { text, segments };
}

export const orderedParts = (parts: DocxParts) => [...parts.keys()].filter((name) => SUPPORTED_PART.test(name))
  .sort((left, right) => (left === 'word/document.xml' ? -1 : right === 'word/document.xml' ? 1 : left.localeCompare(right, 'en', { numeric: true })));

/** Tên biến viết liền, đủ rõ để hiểu đúng cả khi gõ lệch số dấu ngoặc. */
const PLAIN_NAME = /^\s*\p{L}[\p{L}\p{N}_/.-]{0,79}\s*$/u;
/** Ký tự không nhìn thấy do dán từ nơi khác; bỏ đi để cùng một tên không thành hai biến. */
const cleanName = (raw: string) => raw.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\u00A0/g, ' ').normalize('NFC');

/**
 * Tìm biến và đúng vị trí của nó trong đoạn. "{{{Ten}}", "{{Ten}}}", "{Ten}}" và "{{Ten}" chỉ có một cách hiểu
 * nên được nhận là {{Ten}} và nuốt trọn dấu ngoặc thừa; trường hợp còn lại báo lỗi để người quản lý mẫu quyết định.
 */
function scanTokens(text: string): { tokens: Array<Omit<Token, 'id'>>; errors: string[]; fixed: string[] } {
  const tokens: Array<Omit<Token, 'id'>> = [];
  const errors: string[] = [];
  const fixed: string[] = [];
  const near = (from: number, to: number) => text.slice(Math.max(0, from), to).replace(/\n/g, ' ');
  for (const match of text.matchAll(/(\{+)([^{}]*)(\}*)|\}+/g)) {
    const start = match.index!;
    const end = start + match[0].length;
    const [, open = '', raw = '', close = ''] = match;
    if (!open) { if (match[0].length > 1) errors.push(`Thừa dấu "}}" gần "${near(start - 25, end)}"`); continue; }
    // Ngoặc nhọn đơn {X} là chữ thường của văn bản, được cảnh báo riêng.
    if (open.length < 2 && close.length < 2) continue;
    const exact = open.length === 2 && close.length === 2;
    if (!close || raw.includes('\n') || (!exact && Math.min(open.length, close.length) < 2 && !PLAIN_NAME.test(cleanName(raw)))) {
      errors.push(open.length > 1 ? `Thiếu dấu "}}" hoặc biến bị ngắt dòng gần "${near(start, start + 40)}"` : `Thừa dấu "}}" gần "${near(end - 27, end)}"`);
      continue;
    }
    const name = cleanName(raw);
    if (!name.trim()) { errors.push('Tên biến để trống'); continue; }
    if (!exact) fixed.push(`"${match[0]}" gõ lệch dấu ngoặc, đã nhận là {{${name.trim()}}}`);
    tokens.push({ name: name.trim(), start, end });
  }
  return { tokens, errors, fixed };
}

function tablePosition(paragraph: XmlElement, tables: Map<XmlElement, number>): string | null {
  const cell = ancestor(paragraph, 'w:tc');
  const row = cell && ancestor(cell, 'w:tr');
  const table = row && ancestor(row, 'w:tbl');
  if (!cell || !row || !table) return null;
  const position = (parent: XmlElement, name: string, item: XmlElement) =>
    parent.children.filter((child) => child.type === 'element' && child.name === name).indexOf(item) + 1;
  return `T${tables.get(table)}/R${position(table, 'w:tr', row)}/C${position(row, 'w:tc', cell)}`;
}

/** Biến ở đoạn tương ứng của bản khung chữ chính, khi đoạn này thuộc bản dự phòng. */
function twinTokens(paragraph: XmlElement): Token[] {
  const fallback = ancestor(paragraph, 'mc:Fallback');
  const choice = fallback?.parent?.children.find((node): node is XmlElement => node.type === 'element' && node.name === 'mc:Choice');
  if (!fallback || !choice) return [];
  const twin = findAll(choice, 'w:p')[findAll(fallback, 'w:p').indexOf(paragraph)];
  return twin && readParagraph(twin).text === readParagraph(paragraph).text ? [...(twin.meta?.tokens || [])] : [];
}

/** Gắn token và ID vị trí vào cây; dùng chung cho phân tích và kết xuất. */
export function indexTree(tree: XmlElement, part: string, counter: { value: number }) {
  const found: Array<{ occurrence: Occurrence; paragraph: XmlElement }> = [];
  const issues: TemplateIssue[] = [];
  const texts: string[] = [];
  const tables = new Map<XmlElement, number>();
  findAll(tree, 'w:tbl').forEach((table, index) => tables.set(table, index + 1));
  findAll(tree, 'w:p').forEach((paragraph, index) => {
    const { text, segments } = readParagraph(paragraph);
    texts.push(text.replace(/\n/g, ' '));
    const { tokens, errors, fixed } = scanTokens(text);
    // {MaSoHD} viết một ngoặc sẽ in nguyên văn ra giấy, người dùng thường không nhận ra.
    for (const match of text.matchAll(/(?:^|[^{])\{([\p{L}][\p{L}\p{N}_ ]{1,60})\}(?!\})/gu)) issues.push({ level: 'warning', code: 'SINGLE_BRACE', part, paragraph: index + 1, ackId: sha256(`brace|${text}`).slice(0, 16), message: `"{${match[1]}}" chỉ có một dấu ngoặc nên sẽ in nguyên văn. Biến phải viết {{${match[1]}}}` });
    errors.forEach((message) => issues.push({ level: 'error', code: 'TOKEN_BROKEN', message, part, paragraph: index + 1 }));
    fixed.forEach((message) => issues.push({ level: 'warning', code: 'TOKEN_FIXED', message, part, paragraph: index + 1 }));
    if (!tokens.length) return;
    // Word lưu khung chữ hai lần (bản mới và bản dự phòng). Cả hai đều được điền nhưng chỉ tính là một chỗ.
    const twins = twinTokens(paragraph);
    paragraph.meta = {
      tokens: tokens.map((token): Token => {
        counter.value += 1;
        const twin = twins.find((item) => item.name === token.name);
        if (twin) { twins.splice(twins.indexOf(twin), 1); return { ...token, id: twin.id }; }
        const id = `O${String(counter.value).padStart(3, '0')}`;
        const runs = segments.filter((segment) => segment.start < token.end && segment.start + segment.text.length > token.start).length;
        const context = `${text.slice(Math.max(0, token.start - 60), token.start)}⟦${token.name}⟧${text.slice(token.end, token.end + 40)}`.replace(/\n/g, ' ');
        found.push({
          paragraph,
          occurrence: {
            id, name: token.name, part, paragraph: index + 1, table: tablePosition(paragraph, tables), runs, split: runs > 1,
            standard: STANDARD_NAME.test(token.name), textBox: ancestor(paragraph, 'w:txbxContent') !== null,
            context, contextHash: sha256(context.replace(/\s+/g, ' ')).slice(0, 16),
          },
        });
        return { ...token, id };
      }),
    };
  });
  return { found, issues, texts, tables: tables.size };
}

const FIXED_CONTENT: Array<[RegExp, string]> = [
  [/(^|\s)0?\d{1,2}\s*(\([^)]*\)\s*)?gói thầu/iu, 'Số lượng gói thầu viết sẵn'],
  [/\d{1,2}([.,]\d+)?\s?%/u, 'Tỷ lệ phần trăm viết sẵn'],
  [/(^|\s)năm\s+20\d{2}/iu, 'Năm viết sẵn'],
  [/\d{1,3}([.,]\d{3}){2,}/u, 'Số tiền viết sẵn'],
  [/(^|\s)\d{1,2}\/\d{1,2}\/20\d{2}/u, 'Ngày viết sẵn'],
  [/\d{2}\s*bản/iu, 'Số bản giao nhận viết sẵn'],
  [/chỉ định thầu(\s+rút gọn)?|chào hàng cạnh tranh|đấu thầu rộng rãi/iu, 'Hình thức lựa chọn viết sẵn'],
];

function fixedContent(texts: string[], part: string): TemplateIssue[] {
  const issues: TemplateIssue[] = [];
  texts.forEach((text, index) => {
    const plain = text.trim();
    if (!plain || /^[-–+\s]*(căn cứ|theo) /iu.test(plain)) return;
    for (const [pattern, label] of FIXED_CONTENT) {
      if (!pattern.test(plain)) continue;
      issues.push({
        level: 'warning', code: 'FIXED_CONTENT', part, paragraph: index + 1, ackId: sha256(`${label}|${plain}`).slice(0, 16),
        message: `${label}: "${plain.slice(0, 160)}"`,
      });
    }
    const glued = /\}\}(?=\p{L})/u.exec(plain);
    if (glued) {
      issues.push({
        level: 'warning', code: 'MISSING_SPACE', part, paragraph: index + 1, ackId: sha256(`glued|${plain}`).slice(0, 16),
        message: `Thiếu khoảng trắng sau biến: "${plain.slice(Math.max(0, glued.index - 25), glued.index + 20)}"`,
      });
    }
  });
  return issues;
}

export function analyzeTemplate(buffer: Buffer): TemplateAnalysis {
  return analyzeParts(readDocxPackage(buffer), sha256(buffer));
}

function analyzeParts(parts: DocxParts, hash: string): TemplateAnalysis {
  const counter = { value: 0 };
  const occurrences: Occurrence[] = [];
  const issues: TemplateIssue[] = [];
  let paragraphs = 0;
  let tables = 0;
  for (const part of orderedParts(parts)) {
    const tree = parseXml(parts.get(part)!.toString('utf8'));
    const tracked = ['w:ins', 'w:del', 'w:moveFrom', 'w:moveTo'].some((name) => findAll(tree, name).some((node) => !ancestor(node, 'w:trPr') || node.children.length > 0));
    if (tracked) issues.push({ level: 'error', code: 'TRACKED_CHANGES', message: 'Mẫu còn thay đổi theo dõi. Hãy chấp nhận hoặc bỏ hết trước khi tải', part });
    for (const name of ['w:instrText', 'w:delText']) {
      if (findAll(tree, name).some((node) => /\{\{|\}\}/.test(wordText(node)))) {
        issues.push({ level: 'error', code: 'TOKEN_IN_FIELD_CODE', message: 'Có biến nằm trong mã trường tự động hoặc nội dung đã xóa, chưa được hỗ trợ', part });
      }
    }
    const indexed = indexTree(tree, part, counter);
    occurrences.push(...indexed.found.map((item) => item.occurrence));
    issues.push(...indexed.issues, ...fixedContent(indexed.texts, part));
    paragraphs += indexed.texts.length;
    tables += indexed.tables;
  }
  for (const [part, data] of parts) {
    if (!OTHER_TEXT_PART.test(part)) continue;
    const text = findAll(parseXml(data.toString('utf8')), 'w:p').map((paragraph) => readParagraph(paragraph).text).join('\n');
    if (/\{\{|\}\}/.test(text)) {
      issues.push({ level: 'error', code: 'UNSUPPORTED_REGION', message: 'Biến nằm trong bình luận nên không được điền. Hãy đưa biến vào nội dung văn bản', part });
    }
  }
  const counts = new Map<string, number>();
  occurrences.forEach(({ name }) => counts.set(name, (counts.get(name) || 0) + 1));
  const folded = new Map<string, Set<string>>();
  for (const name of counts.keys()) {
    const key = name.normalize('NFC').replace(/\s+/g, '').toLocaleLowerCase('vi');
    folded.set(key, (folded.get(key) || new Set()).add(name));
  }
  for (const group of folded.values()) {
    if (group.size > 1) {
      issues.push({ level: 'warning', code: 'SIMILAR_NAMES', part: 'word/document.xml', message: `Tên gần giống nhau, cần gắn nguồn riêng cho từng tên: ${[...group].join(', ')}` });
    }
  }
  for (const name of counts.keys()) {
    if (!STANDARD_NAME.test(name)) {
      issues.push({ level: 'warning', code: 'NON_STANDARD_NAME', part: 'word/document.xml', message: `Tên cũ "${name}" có khoảng trắng hoặc ký tự đặc biệt. Vẫn dùng được khi khai báo nguồn tường minh` });
    }
  }
  return {
    parserVersion: PARSER_VERSION, sha256: hash, occurrences, issues, paragraphs, tables,
    names: [...counts].map(([name, count]) => ({ name, count, standard: STANDARD_NAME.test(name), ambiguous: AMBIGUOUS_NAMES.has(name) && count > 1 })),
  };
}

export interface RenderIssue { occurrenceId?: string; name?: string; code: string; message: string }
export class RenderError extends Error {
  constructor(readonly issues: RenderIssue[]) {
    super(issues.slice(0, 5).map((issue) => issue.message).join('; ') || 'Không kết xuất được tài liệu');
  }
}

export interface RenderInput {
  template: Buffer;
  expectedSha256?: string;
  document: Pick<DocumentDef, 'bindings' | 'repeats'>;
  fields: Record<string, FieldDef>;
  context: EvalContext;
  /** Xem trước khi đang nhập: đánh dấu chỗ điền và chấp nhận thiếu dữ liệu. Không dùng để tạo văn bản lưu. */
  live?: boolean;
}
export interface RenderResult {
  buffer: Buffer;
  trace: Array<{ occurrenceId: string; name: string; field: string; rowId?: string; text: string }>;
  /** Trường tệp cần ghép vào vị trí đánh dấu. */
  annexFields: string[];
}

export function resolveBinding(document: Pick<DocumentDef, 'bindings'>, occurrence: { id: string; name: string }): Binding | undefined {
  return document.bindings.byOccurrence?.[occurrence.id] ?? document.bindings.byName[occurrence.name];
}

export function fieldAt(fields: Record<string, FieldDef>, path: string, collection?: string): FieldDef | undefined {
  if (path.startsWith('row.')) return collection ? fields[collection]?.columns?.[path.slice(4)] : undefined;
  return fields[path];
}

export function renderTemplate(input: RenderInput): RenderResult {
  if (input.expectedSha256 && sha256(input.template) !== input.expectedSha256) {
    throw new RenderError([{ code: 'TEMPLATE_HASH_MISMATCH', message: 'Tệp mẫu không khớp mã băm đã phát hành' }]);
  }
  const parts = readDocxPackage(input.template);
  const issues: RenderIssue[] = [];
  const trace: RenderResult['trace'] = [];
  const annexFields = new Set<string>();
  const counter = { value: 0 };
  const trees = orderedParts(parts).map((part) => ({ part, tree: parseXml(parts.get(part)!.toString('utf8')) }));
  const located = new Map<string, XmlElement>();
  for (const { part, tree } of trees) {
    const indexed = indexTree(tree, part, counter);
    if (indexed.issues.some((issue) => issue.level === 'error')) {
      throw new RenderError(indexed.issues.filter((issue) => issue.level === 'error').map((issue) => ({ code: issue.code, message: issue.message })));
    }
    indexed.found.forEach(({ occurrence, paragraph }) => located.set(occurrence.id, paragraph));
  }
  const sequence = { value: 0 };
  for (const region of Object.values(input.document.repeats || {})) {
    const problem = expandRegion(region, located.get(region.anchor), input.context, sequence, input.live);
    if (problem) issues.push({ code: 'REPEAT_INVALID', message: problem, occurrenceId: region.anchor });
  }
  if (issues.length) throw new RenderError(issues);

  for (const { tree } of trees) {
    for (const paragraph of findAll(tree, 'w:p')) {
      if (paragraph.meta?.tokens) fillParagraph(paragraph, input, issues, trace, annexFields);
    }
  }
  if (issues.length) throw new RenderError(issues);
  for (const { part, tree } of trees) {
    const xml = serializeXml(tree);
    parseXml(xml);
    parts.set(part, Buffer.from(xml, 'utf8'));
  }
  const buffer = writeDocxPackage(parts);
  readDocxPackage(buffer);
  return { buffer, trace, annexFields: [...annexFields] };
}

function rowContext(paragraph: XmlElement): { collection: string; row: any; index: number } | null {
  let node: XmlElement | null = paragraph;
  while (node) {
    if (node.meta?.row) return node.meta.row;
    node = node.parent;
  }
  return null;
}

function expandRegion(region: RepeatRegion, paragraph: XmlElement | undefined, context: EvalContext, sequence: { value: number }, live = false): string | null {
  if (!paragraph) return `Vùng lặp ${region.id} không tìm thấy vị trí ${region.anchor} trong mẫu`;
  const target = region.kind === 'paragraph' ? paragraph : ancestor(paragraph, 'w:tr');
  if (!target?.parent) return `Vùng lặp ${region.id}: vị trí ${region.anchor} không nằm trong bảng`;
  if (rowContext(paragraph)) return `Vùng lặp ${region.id} chồng lên một vùng lặp khác`;
  const parent = target.parent;
  const siblings = parent.children.filter((node): node is XmlElement => node.type === 'element' && node.name === target.name);
  const from = siblings.indexOf(target);
  const group = siblings.slice(from, from + 1 + (region.dropFollowing || 0));
  if (group.length !== 1 + (region.dropFollowing || 0)) return `Vùng lặp ${region.id} vượt quá cuối bảng hoặc cuối phần`;
  for (const item of group) {
    if (findAll(item, 'w:vMerge').length) return `Vùng lặp ${region.id} cắt qua ô gộp dọc, chưa được hỗ trợ`;
    if (findAll(item, 'w:sectPr').length) return `Vùng lặp ${region.id} chứa ngắt phần, chưa được hỗ trợ`;
  }
  const found = lookup(context, region.collection);
  const rows = live && !(Array.isArray(found) && found.length) ? [{}] : found;
  if (!Array.isArray(rows) || !rows.length) {
    if (region.onEmpty !== 'remove') return `Vùng lặp ${region.id}: bảng dữ liệu chưa có dòng nào`;
  }
  const clones = (Array.isArray(rows) ? rows : []).map((row: any, index: number) => {
    const copy = cloneNode(target, parent);
    copy.meta = { ...copy.meta, row: { collection: region.collection, row, index: index + 1 } };
    if (index > 0) makeUnique(copy, sequence);
    if (region.kind === 'tableRow' && region.numberCell) writeRowNumber(copy, region.numberCell, index + 1);
    return copy;
  });
  const position = parent.children.indexOf(target);
  parent.children = parent.children.filter((node) => !group.includes(node as XmlElement));
  parent.children.splice(position, 0, ...clones);
  if (!clones.length) {
    if (parent.name === 'w:tbl' && !parent.children.some((node) => node.type === 'element' && node.name === 'w:tr')) {
      const holder = parent.parent!;
      holder.children = holder.children.filter((node) => node !== parent);
      ensureCellParagraph(holder);
    } else ensureCellParagraph(parent);
  }
  return null;
}

function ensureCellParagraph(parent: XmlElement): void {
  if (parent.name !== 'w:tc' || parent.children.some((node) => node.type === 'element' && node.name === 'w:p')) return;
  parent.children.push({ type: 'element', name: 'w:p', rawAttrs: '', selfClosing: true, children: [], parent });
}

/** Bản sao không được trùng ID đoạn, bookmark hay hình vẽ với hàng gốc. */
function makeUnique(copy: XmlElement, sequence: { value: number }): void {
  walk(copy, (element) => {
    removeAttr(element, 'w14:paraId');
    removeAttr(element, 'w14:textId');
    element.children = element.children.filter((child) => child.type !== 'element' || !['w:bookmarkStart', 'w:bookmarkEnd'].includes(child.name));
    if (element.name === 'wp:docPr') {
      sequence.value += 1;
      setAttr(element, 'id', String(1_500_000_000 + sequence.value));
    }
  });
}

function writeRowNumber(row: XmlElement, cellNumber: number, value: number): void {
  const cell = row.children.filter((node): node is XmlElement => node.type === 'element' && node.name === 'w:tc')[cellNumber - 1];
  const paragraph = cell && findAll(cell, 'w:p')[0];
  if (!paragraph || paragraph.meta?.tokens) return;
  const [first, ...rest] = findAll(paragraph, 'w:t');
  rest.forEach((node) => setText(node, ''));
  if (first) { setText(first, String(value)); return; }
  const run: XmlElement = { type: 'element', name: 'w:r', rawAttrs: '', selfClosing: false, children: [], parent: paragraph };
  const text: XmlElement = { type: 'element', name: 'w:t', rawAttrs: '', selfClosing: false, children: [], parent: run };
  run.children.push(text);
  paragraph.selfClosing = false;
  paragraph.children.push(run);
  setText(text, String(value));
}

function setText(node: XmlElement, value: string): void {
  node.selfClosing = false;
  node.children = value ? [{ type: 'text', raw: encodeXml(value), parent: node }] : [];
  if (/^\s|\s$|\s{2}/.test(value)) setAttr(node, 'xml:space', 'preserve');
}

function mark(path: string, output: string | string[], scope: { collection: string; index: number } | null): string | string[] {
  if (Array.isArray(output)) return output.map((line, index) => markField(path, line, index));
  return path.startsWith('row.') && scope ? markField(`${scope.collection}.${path.slice(4)}`, output, scope.index - 1) : markField(path, output);
}

function fillParagraph(paragraph: XmlElement, input: RenderInput, issues: RenderIssue[], trace: RenderResult['trace'], annexFields: Set<string>): void {
  const tokens: Token[] = paragraph.meta!.tokens;
  const scope = rowContext(paragraph);
  const { text } = readParagraph(paragraph);
  const standalone = tokens.length === 1 && text.trim() === text.slice(tokens[0].start, tokens[0].end);
  const values = tokens.map((token): string | string[] | null => {
    const binding = resolveBinding(input.document, token);
    const report = (code: string, message: string) => { if (input.live) return mark(token.name, '', null); issues.push({ occurrenceId: token.id, name: token.name, code, message: `${token.id} {{${token.name}}}: ${message}` }); return null; };
    if (!binding) return report('BINDING_MISSING', 'chưa gắn nguồn dữ liệu');
    const isRow = binding.field.startsWith('row.');
    if (isRow && !scope) return report('BINDING_ROW_OUTSIDE', 'dùng dữ liệu dòng nhưng nằm ngoài vùng lặp');
    const field = fieldAt(input.fields, binding.field, scope?.collection);
    const value = !isRow ? lookup(input.context, binding.field)
      : binding.field === 'row.index' ? scope!.index : scope!.row?.[binding.field.slice(4)];
    let output: string | string[];
    try {
      const format = binding.format ?? (binding.field === 'row.index' ? 'plain' : defaultFormatter(field));
      if (format === 'annexBlock' && !isMissing(value)) {
        if (!standalone) return report('ANNEX_NOT_STANDALONE', 'khối phụ lục phải đứng riêng một đoạn');
        annexFields.add(binding.field);
        output = ANNEX_SLOT;
      } else output = formatValue(value, format, field);
    } catch (error: any) {
      if (input.live) return mark(binding.field, '', scope);
      return report('FORMAT_INVALID', error.message);
    }
    if (input.live) return mark(binding.field, isMissing(output) ? '' : output, scope);
    if (isMissing(output)) {
      if (!binding.allowBlank) return report('VALUE_MISSING', `chưa có dữ liệu cho "${field?.label ?? binding.field}"`);
      output = binding.blankText ?? '';
    }
    trace.push({
      occurrenceId: token.id, name: token.name, field: binding.field, ...(isRow ? { rowId: scope!.row?.id } : {}),
      text: Array.isArray(output) ? output.join('\n') : output,
    });
    return output;
  });
  if (values.some((value) => value === null)) return;
  const [only] = values;
  if (standalone && Array.isArray(only)) {
    const parent = paragraph.parent!;
    const sequence = { value: 500_000 + trace.length * 100 };
    const copies = only.map((line, index) => {
      const copy = cloneNode(paragraph, parent);
      if (index > 0) makeUnique(copy, sequence);
      replaceTokens(copy, tokens, [line]);
      return copy;
    });
    parent.children.splice(parent.children.indexOf(paragraph), 1, ...copies);
    return;
  }
  replaceTokens(paragraph, tokens, values.map((value) => (Array.isArray(value) ? value.join('; ') : value!)));
}

/** Thay từ phải sang trái trên offset gốc; giá trị nhận định dạng của ký tự đầu biến. */
export function replaceTokens(paragraph: XmlElement, tokens: Token[], values: string[]): void {
  const segments = readParagraph(paragraph).segments.map((segment) => ({ ...segment, current: segment.text }));
  const touched = new Set<(typeof segments)[number]>();
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    const { start, end } = tokens[index];
    let written = false;
    for (const segment of segments) {
      const from = Math.max(start, segment.start) - segment.start;
      const to = Math.min(end, segment.start + segment.text.length) - segment.start;
      if (from >= to) continue;
      segment.current = segment.current.slice(0, from) + (written ? '' : values[index]) + segment.current.slice(to);
      written = true;
      touched.add(segment);
    }
  }
  for (const segment of touched) writeLines(segment.node, segment.current.replace(/\r\n?/g, '\n'));
}

function writeLines(node: XmlElement, value: string): void {
  const [first, ...rest] = value.split('\n');
  setText(node, first);
  if (!rest.length) return;
  const parent = node.parent!;
  const added = rest.flatMap((line): XmlElement[] => {
    const next = cloneNode(node, parent);
    setText(next, line);
    return [{ type: 'element', name: 'w:br', rawAttrs: '', selfClosing: true, children: [], parent }, next];
  });
  parent.children.splice(parent.children.indexOf(node) + 1, 0, ...added);
}

/** Chữ của từng đoạn, dùng để so nội dung hai tài liệu mà không so byte. */
export function documentText(buffer: Buffer): string[] {
  const parts = readDocxPackage(buffer);
  return orderedParts(parts).flatMap((part) => findAll(parseXml(parts.get(part)!.toString('utf8')), 'w:p')
    .map((paragraph) => readParagraph(paragraph).text.replace(/\s+/g, ' ').trim()));
}

export function diffLines(left: string[], right: string[]): Array<{ kind: 'removed' | 'added'; text: string }> {
  const a = left.slice(0, 3_000);
  const b = right.slice(0, 3_000);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  const width = y.length + 1;
  const table = new Uint16Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i -= 1) {
    for (let j = y.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const output: Array<{ kind: 'removed' | 'added'; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i += 1; j += 1; }
    else if (j >= y.length || (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) output.push({ kind: 'removed', text: x[i++] });
    else output.push({ kind: 'added', text: y[j++] });
  }
  return output.filter((line) => line.text);
}

/**
 * Chuyển ánh xạ sang bản mẫu mới. Tên giữ nguyên được mang theo; ánh xạ theo
 * vị trí chỉ được mang khi đúng một chỗ trong bản mới có cùng tên và ngữ cảnh.
 */
export function carryBindings(document: DocumentDef, previous: TemplateAnalysis | null, next: TemplateAnalysis): { document: DocumentDef; review: string[] } {
  const review: string[] = [];
  const names = new Set(next.occurrences.map((item) => item.name));
  const match = (id: string): string | null => {
    const old = previous?.occurrences.find((item) => item.id === id);
    if (!old) return null;
    const candidates = next.occurrences.filter((item) => item.name === old.name && item.contextHash === old.contextHash);
    const before = previous!.occurrences.filter((item) => item.name === old.name && item.contextHash === old.contextHash);
    return candidates.length === 1 && before.length === 1 ? candidates[0].id : null;
  };
  const byName = Object.fromEntries(Object.entries(document.bindings.byName).filter(([name]) => {
    if (names.has(name)) return true;
    review.push(`Biến {{${name}}} không còn trong bản mẫu mới`);
    return false;
  }));
  const byOccurrence: Record<string, Binding> = {};
  for (const [id, binding] of Object.entries(document.bindings.byOccurrence || {})) {
    const target = match(id);
    if (target) byOccurrence[target] = binding;
    else review.push(`Vị trí ${id} cần gắn lại vì ngữ cảnh đã đổi`);
  }
  const repeats: Record<string, RepeatRegion> = {};
  for (const region of Object.values(document.repeats || {})) {
    const target = match(region.anchor);
    if (target) repeats[region.id] = { ...region, anchor: target };
    else review.push(`Vùng lặp ${region.id} cần chọn lại vị trí`);
  }
  return { document: { ...document, bindings: { byName, byOccurrence }, repeats, acknowledged: document.acknowledged || [] }, review };
}

export { attr };
