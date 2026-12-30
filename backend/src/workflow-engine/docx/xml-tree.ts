/**
 * Cây XML tối giản, không mất thông tin: mọi thẻ và đoạn chữ không bị sửa được
 * ghi lại đúng từng ký tự. Không hỗ trợ DOCTYPE/ENTITY nên không có đường cho
 * thực thể ngoài hoặc bom thực thể.
 */
export interface XmlElement {
  type: 'element';
  name: string;
  /** Phần thô giữa tên thẻ và dấu đóng, gồm khoảng trắng và thuộc tính. */
  rawAttrs: string;
  selfClosing: boolean;
  children: XmlNode[];
  parent: XmlElement | null;
  /** Dữ liệu gắn thêm lúc xử lý, được giữ khi nhân bản. */
  meta?: Record<string, any>;
}
export interface XmlText { type: 'text'; raw: string; parent: XmlElement | null }
export interface XmlOther { type: 'other'; raw: string; parent: XmlElement | null }
export type XmlNode = XmlElement | XmlText | XmlOther;

export class XmlParseError extends Error {}

const MAX_DEPTH = 256;

export function parseXml(source: string): XmlElement {
  const xml = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const root: XmlElement = {
    type: 'element', name: '#document', rawAttrs: '', selfClosing: false, children: [], parent: null,
  };
  let current = root;
  let depth = 0;
  let index = 0;
  const push = (type: 'text' | 'other', raw: string) => {
    if (raw) current.children.push({ type, raw, parent: current } as XmlNode);
  };
  while (index < xml.length) {
    const open = xml.indexOf('<', index);
    if (open < 0) {
      push('text', xml.slice(index));
      break;
    }
    if (open > index) push('text', xml.slice(index, open));
    if (xml.startsWith('<!--', open)) {
      const end = xml.indexOf('-->', open + 4);
      if (end < 0) throw new XmlParseError('Chú thích XML không đóng');
      push('other', xml.slice(open, end + 3));
      index = end + 3;
    } else if (xml.startsWith('<![CDATA[', open)) {
      const end = xml.indexOf(']]>', open + 9);
      if (end < 0) throw new XmlParseError('CDATA không đóng');
      push('other', xml.slice(open, end + 3));
      index = end + 3;
    } else if (xml.startsWith('<?', open)) {
      const end = xml.indexOf('?>', open + 2);
      if (end < 0) throw new XmlParseError('Chỉ thị XML không đóng');
      push('other', xml.slice(open, end + 2));
      index = end + 2;
    } else if (xml.startsWith('<!', open)) {
      throw new XmlParseError('XML chứa DOCTYPE hoặc ENTITY không được phép');
    } else {
      const end = tagEnd(xml, open + 1);
      const body = xml.slice(open + 1, end);
      if (body.startsWith('/')) {
        const name = body.slice(1).trim();
        if (current === root || current.name !== name) {
          throw new XmlParseError(`Thẻ đóng không khớp: ${name.slice(0, 60)}`);
        }
        current = current.parent!;
        depth -= 1;
      } else {
        const selfClosing = body.endsWith('/');
        const content = selfClosing ? body.slice(0, -1) : body;
        const name = /^[^\s/>]+/.exec(content)?.[0];
        if (!name) throw new XmlParseError('Thẻ XML không có tên');
        const element: XmlElement = {
          type: 'element', name, rawAttrs: content.slice(name.length), selfClosing, children: [], parent: current,
        };
        current.children.push(element);
        if (!selfClosing) {
          current = element;
          depth += 1;
          if (depth > MAX_DEPTH) throw new XmlParseError('XML lồng quá sâu');
        }
      }
      index = end + 1;
    }
  }
  if (current !== root) throw new XmlParseError(`Thẻ chưa đóng: ${current.name}`);
  return root;
}

function tagEnd(xml: string, from: number): number {
  let quote = '';
  for (let i = from; i < xml.length; i += 1) {
    const char = xml[i];
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '>') return i;
    else if (char === '<') break;
  }
  throw new XmlParseError('Thẻ XML không đóng');
}

export function serializeXml(node: XmlNode): string {
  const output: string[] = [];
  const visit = (item: XmlNode) => {
    if (item.type !== 'element') {
      output.push(item.raw);
      return;
    }
    if (item.name === '#document') {
      item.children.forEach(visit);
      return;
    }
    if (item.selfClosing && !item.children.length) {
      output.push('<', item.name, item.rawAttrs, '/>');
      return;
    }
    output.push('<', item.name, item.rawAttrs, '>');
    item.children.forEach(visit);
    output.push('</', item.name, '>');
  };
  visit(node);
  return output.join('');
}

export function attr(element: XmlElement, name: string): string | undefined {
  const pattern = new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = pattern.exec(element.rawAttrs);
  return match ? decodeXml(match[1] ?? match[2] ?? '') : undefined;
}

export function setAttr(element: XmlElement, name: string, value: string): void {
  const escaped = encodeXml(value).replace(/"/g, '&quot;');
  const pattern = new RegExp(`(^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(?:"[^"]*"|'[^']*')`);
  element.rawAttrs = pattern.test(element.rawAttrs)
    ? element.rawAttrs.replace(pattern, (_all, lead: string) => `${lead}${name}="${escaped}"`)
    : `${element.rawAttrs.trimEnd()} ${name}="${escaped}"`;
}

export function removeAttr(element: XmlElement, name: string): void {
  element.rawAttrs = element.rawAttrs.replace(
    new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`), '',
  );
}

export function walk(node: XmlNode, visit: (element: XmlElement) => boolean | void): void {
  if (node.type !== 'element') return;
  if (visit(node) === false) return;
  for (const child of [...node.children]) walk(child, visit);
}

export function findAll(node: XmlNode, name: string): XmlElement[] {
  const found: XmlElement[] = [];
  walk(node, (element) => { if (element.name === name) found.push(element); });
  return found;
}

export function ancestor(node: XmlNode, name: string): XmlElement | null {
  let current = node.parent;
  while (current && current.name !== name) current = current.parent;
  return current;
}

export function cloneNode<T extends XmlNode>(node: T, parent: XmlElement | null = null): T {
  if (node.type !== 'element') return { ...node, parent } as T;
  const copy: XmlElement = {
    ...node, parent, children: [], ...(node.meta ? { meta: { ...node.meta } } : {}),
  };
  copy.children = node.children.map((child) => cloneNode(child, copy));
  return copy as T;
}

export function decodeXml(value: string): string {
  return value.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(lt|gt|amp|quot|apos));/g, (all, hex, dec, name) => {
    if (name) return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[name];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

export function encodeXml(value: string): string {
  return value
    // XML 1.0 không cho phép ký tự điều khiển, Word sẽ báo tệp hỏng.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
