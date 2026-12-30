import { appendDocxAttachment } from '../../utils/docx-template-renderer';
import { readDocxPackage, writeDocxPackage } from './docx-package';
import { ANNEX_SLOT } from './docx-template';
import { ancestor, attr, cloneNode, findAll, parseXml, removeAttr, serializeXml, XmlElement } from './xml-tree';

const DOCUMENT = 'word/document.xml';
const child = (element: XmlElement | null | undefined, name: string) => element?.children.find((item): item is XmlElement => item.type === 'element' && item.name === name);
const textOf = (element: XmlElement) => findAll(element, 'w:t').map((item) => serializeXml(item).replace(/<[^>]*>/g, '')).join('');
/** Khổ A4 dọc là mặc định của Word khi phần không khai báo khổ giấy. */
const size = (section?: XmlElement) => { const page = child(section, 'w:pgSz'); return { width: Number((page && attr(page, 'w:w')) || 11906), height: Number((page && attr(page, 'w:h')) || 16838) }; };
const sameSize = (left?: XmlElement, right?: XmlElement) => { const [a, b] = [size(left), size(right)]; return Math.abs(a.width - b.width) <= 60 && Math.abs(a.height - b.height) <= 60; };
/** Đoạn ngắt phần cao một phần mười điểm để không đẩy thêm trang trắng. */
const breakParagraph = (section: string, parent: XmlElement): XmlElement => {
  const paragraph = parseXml(`<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${section}</w:pPr></w:p>`).children[0] as XmlElement;
  paragraph.parent = parent;
  return paragraph;
};

/**
 * Ghép phụ lục vào vị trí đánh dấu bằng bộ ghép đang dùng của hệ thống. Bộ ghép đó
 * bỏ khổ giấy của phụ lục, nên khi khác khổ thì đặt phụ lục vào một phần riêng trước.
 */
export async function mergeAnnex(main: Buffer, annex: Buffer): Promise<Buffer> {
  const parts = readDocxPackage(main);
  const tree = parseXml(parts.get(DOCUMENT)!.toString('utf8'));
  const slot = findAll(tree, 'w:p').find((paragraph) => textOf(paragraph).includes(ANNEX_SLOT));
  const annexBody = findAll(parseXml(readDocxPackage(annex).get(DOCUMENT)!.toString('utf8')), 'w:body')[0];
  const annexSection = child(annexBody, 'w:sectPr');
  const inner = annexBody ? findAll(annexBody, 'w:sectPr').length > (annexSection ? 1 : 0) : false;
  const body = slot && ancestor(slot, 'w:body');
  if (!slot || !body) return appendDocxAttachment(main, annex);

  let top: XmlElement = slot;
  while (top.parent && top.parent !== body) top = top.parent;
  const following = body.children.slice(body.children.indexOf(top)).filter((item): item is XmlElement => item.type === 'element');
  const governing = following.map((item) => (item.name === 'w:sectPr' ? item : child(child(item, 'w:pPr'), 'w:sectPr'))).find(Boolean);
  if (!inner && sameSize(governing, annexSection)) return appendDocxAttachment(main, annex);
  if (top !== slot) throw new Error('Phụ lục khác khổ giấy không ghép được vào ô bảng. Hãy đặt biến phụ lục ở một đoạn riêng ngoài bảng');

  const before = governing ? serializeXml(cloneNode(governing)) : '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
  const layout = ['w:pgSz', 'w:pgMar'].map((name) => child(annexSection, name)).filter((item): item is XmlElement => Boolean(item)).map(serializeXml).join('') || '<w:pgSz w:w="11906" w:h="16838"/>';
  if (governing) {
    // Phần sau phụ lục nối tiếp số trang và không lặp lại đầu trang riêng của trang nhất.
    governing.children = governing.children.filter((item) => !(item.type === 'element' && item.name === 'w:titlePg'));
    const numbering = child(governing, 'w:pgNumType');
    if (numbering) removeAttr(numbering, 'w:start');
  }
  body.children.splice(body.children.indexOf(slot), 1, breakParagraph(before, body), slot, breakParagraph(`<w:sectPr>${layout}</w:sectPr>`, body));
  parts.set(DOCUMENT, Buffer.from(serializeXml(tree), 'utf8'));
  return appendDocxAttachment(writeDocxPackage(parts), annex);
}
