import * as assert from 'node:assert/strict';
import AdmZip = require('adm-zip');
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { suggestBindings } from '../../src/workflow-engine/core/suggest';
import { FieldDef, WorkflowDraft } from '../../src/workflow-engine/core/types';
import { recompute } from '../../src/workflow-engine/core/values';
import { mergeAnnex } from '../../src/workflow-engine/docx/annex';
import { analyzeTemplate, renderTemplate } from '../../src/workflow-engine/docx/docx-template';
import { PRESETS } from '../../src/workflow-engine/presets';
import { ANNEX, check, DT02, finish, PACKAGES } from './fixtures';

const run = promisify(execFile);
const root = join(__dirname, '../../..');
const walk = (folder: string): string[] => readdirSync(folder).flatMap((name) => { const path = join(folder, name); return statSync(path).isDirectory() ? walk(path) : /^(?!~\$).*\.docx$/i.test(name) ? [path] : []; });
const load = new Function('path', 'return import(path)') as (path: string) => Promise<any>;

/**
 * T24: chuyển mẫu trước và sau khi điền sang PDF rồi so chữ, số trang, khổ giấy.
 * Giá trị thử chính là chuỗi {{Tên}} nên độ rộng không đổi: mọi khác biệt đều do bộ kết xuất. Cần libreoffice.
 */
async function main() {
  const folder = mkdtempSync(join(tmpdir(), 'wf-layout-'));
  const pdfjs = await load(join(root, 'frontend/node_modules/pdfjs-dist/legacy/build/pdf.mjs'));
  const read = async (path: string) => {
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise;
    const pages: Array<{ size: string; text: string }> = [];
    for (let index = 1; index <= pdf.numPages; index += 1) {
      const page = await pdf.getPage(index);
      pages.push({ size: page.view.map(Math.round).join(), text: (await page.getTextContent()).items.map((item: any) => item.str).join('').normalize('NFC').replace(/\s+/g, '') });
    }
    return pages;
  };
  const cases: Array<{ name: string; index: number; fixed: boolean }> = []; const skipped: string[] = [];
  for (const side of ['before', 'after', 'pdf-before', 'pdf-after', 'extra']) mkdirSync(join(folder, side));
  try {
    for (const path of walk(join(root, 'FileMau')).sort()) {
      const name = relative(root, path);
      try {
        const template = readFileSync(path);
        const analysis = analyzeTemplate(template);
        if (!analysis.names.length || analysis.issues.some((issue: any) => issue.level === 'error')) { skipped.push(name); continue; }
        const keys = analysis.names.map((item) => item.name);
        const fields = Object.fromEntries(keys.map((_, index): [string, FieldDef] => [`f${index}`, { id: `${index}`, key: `f${index}`, label: `f${index}`, type: 'text', source: { kind: 'INPUT' } }]));
        const { buffer } = renderTemplate({ template, document: { bindings: { byName: Object.fromEntries(keys.map((key, index) => [key, { field: `f${index}` }])) }, repeats: {} }, fields, context: { data: Object.fromEntries(keys.map((key, index) => [`f${index}`, `{{${key}}}`])) } } as any);
        const index = cases.length;
        writeFileSync(join(folder, 'before', `${index}.docx`), template);
        writeFileSync(join(folder, 'after', `${index}.docx`), buffer);
        cases.push({ name, index, fixed: analysis.issues.some((issue) => issue.code === 'TOKEN_FIXED') });
      } catch (error: any) { skipped.push(`${name} (${error.message.slice(0, 60)})`); }
    }
    const draft: WorkflowDraft = structuredClone(PRESETS.find((item) => item.code === 'DU_TOAN')!.draft);
    const analysis = analyzeTemplate(DT02());
    draft.documents.DT02 = suggestBindings(draft, { ...draft.documents.DT02, templateVersionId: 'v' }, analysis);
    const [ten, gia] = analysis.occurrences.filter((item) => item.context.includes('Chi phí'));
    draft.documents.DT02.repeats!.chiPhi = { id: 'chiPhi', kind: 'paragraph', anchor: ten.id, collection: 'goiThau' };
    Object.assign(draft.documents.DT02.bindings.byOccurrence!, { [ten.id]: { field: 'row.ten' }, [gia.id]: { field: 'row.giaDuToan' } });
    const many = Array.from({ length: 60 }, (_, index) => ({ ...PACKAGES[index % 3], id: `P${index}`, ten: `Gói số ${index + 1}` }));
    const long = renderTemplate({ template: DT02(), document: draft.documents.DT02, fields: draft.fields, context: { data: recompute(draft.fields, { tenDuAn: 'DA', thuTruong: 'Ông A', soToTrinh: '01/TTr', canCu: ['Luật A'], thuyetMinh: 'TM', mucTieu: 'MT', namThucHien: 2027, nguonVon: 'NS', khaiToan: { artifactId: 'x' }, goiThau: many }) } });
    writeFileSync(join(folder, 'extra', 'long.docx'), long.buffer);
    const wide = new AdmZip(ANNEX('KHỔ NGANG'));
    wide.updateFile('word/document.xml', Buffer.from(wide.readAsText('word/document.xml').replace('<w:pgSz w:w="11906" w:h="16838"/>', '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>')));
    writeFileSync(join(folder, 'extra', 'annex.docx'), await mergeAnnex(long.buffer, wide.toBuffer()));
    writeFileSync(join(folder, 'extra', 'same.docx'), await mergeAnnex(long.buffer, ANNEX('CÙNG KHỔ')));

    const convert = async (source: string, target: string) => { const files = readdirSync(join(folder, source)).map((name) => join(folder, source, name)); await run('libreoffice', [`-env:UserInstallation=file://${join(folder, `profile-${source}`)}`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', join(folder, target), ...files], { timeout: 240_000, maxBuffer: 1e8 }); };
    await Promise.all([convert('before', 'pdf-before'), convert('after', 'pdf-after'), convert('extra', 'extra')]);

    await check(`T24 ${cases.length} mẫu (${cases.filter((item) => item.fixed).length} mẫu gõ lệch ngoặc) FileMau hợp lệ: chữ, số trang và khổ giấy giữ nguyên sau khi điền`, async () => {
      assert.ok(cases.length > 0);
      const wrong: string[] = [];
      for (const { name, index, fixed } of cases) {
        // Mẫu gõ lệch ngoặc thì bản in có số dấu ngoặc khác bản gốc: bỏ qua đúng ký tự đó.
        // Bớt ngoặc làm chữ ngắn đi nên điểm ngắt trang có thể dời; toàn bộ chữ, số trang và khổ giấy vẫn phải trùng.
        const plain = (text: string) => (fixed ? text.replace(/[{}]/g, '') : text);
        const [before, after] = await Promise.all(['before', 'after'].map((side) => read(join(folder, `pdf-${side}`, `${index}.pdf`))));
        const whole = (pages: typeof before) => plain(pages.map((page) => page.text).join(''));
        const same = before.length === after.length && whole(before) === whole(after) && before.every((page, at) => page.size === after[at].size && (fixed || page.text === after[at].text));
        if (!same) { const at = before.findIndex((page, i) => plain(page.text) !== plain(after[i]?.text || '')); const [a, b] = [plain(before[at]?.text || ''), plain(after[at]?.text || '')]; let from = 0; while (from < a.length && a[from] === b[from]) from += 1; wrong.push(`${name}${fixed ? ' (gõ lệch)' : ''}: ${before.length}/${after.length} trang, trang ${at + 1}: "${a.slice(Math.max(0, from - 15), from + 25)}" → "${b.slice(Math.max(0, from - 15), from + 25)}"`); }
      }
      assert.deepEqual(wrong, []);
    });
    await check('T24 tờ trình 60 gói: tự sang trang, đủ dòng, tiêu đề đầu trang lặp lại', async () => {
      const pages = await read(join(folder, 'extra', 'long.pdf'));
      assert.ok(pages.length > 1);
      const text = pages.map((page) => page.text).join('');
      for (const row of many) assert.ok(text.includes(row.ten.replace(/\s/g, '')), row.ten);
      assert.ok(pages.every((page) => page.text.includes('DựánDA')));
      assert.doesNotMatch(text, /\{\{|\}\}/);
    });
    await check('T24 phụ lục khổ ngang ghép vào tờ trình khổ dọc: phụ lục giữ khổ ngang, trang ký giữ khổ dọc', async () => {
      const pages = await read(join(folder, 'extra', 'annex.pdf'));
      const shape = pages.map((page) => { const [, , width, height] = page.size.split(',').map(Number); return width > height ? 'ngang' : 'dọc'; });
      const annex = pages.findIndex((page) => page.text.includes('PHỤLỤCKHỔNGANG'));
      const sign = pages.findIndex((page) => page.text.includes('THỦTRƯỞNG'));
      assert.ok(annex >= 0 && sign >= 0 && annex !== sign, JSON.stringify({ shape, annex, sign }));
      assert.equal(shape[annex], 'ngang', JSON.stringify({ shape, annex, sign }));
      assert.equal(shape[sign], 'dọc', JSON.stringify({ shape, annex, sign }));
      assert.ok(pages.every((page) => page.text && !page.text.includes('KHAI_TOAN_SLOT')), 'Có trang trắng hoặc còn dấu vị trí');
      assert.ok(pages.every((page) => page.text.includes('DựánDA')), 'Mất đầu trang');
      const same = await read(join(folder, 'extra', 'same.pdf'));
      assert.ok(same.every((page) => page.size === same[0].size) && same.some((page) => page.text.includes('PHỤLỤCCÙNGKHỔ')));
    });
    console.log(`Bỏ qua ${skipped.length} mẫu không có biến hoặc có biến lỗi (bộ quét chặn phát hành):\n  ${skipped.join('\n  ')}`);
  } finally { if (process.env.WF_KEEP) console.log(folder); else rmSync(folder, { recursive: true, force: true }); }
  finish();
}
main().then(() => process.exit(process.exitCode || 0), (error) => { console.error(error); process.exit(1); });
