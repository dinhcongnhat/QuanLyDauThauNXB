import { randomUUID } from 'node:crypto';
import { TemplateAnalysis } from '../docx/docx-template';
import { own } from './path';
import { Binding, DocumentDef, FieldDef, Formatter, StepDef, WorkflowDraft } from './types';

const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
const NUMBER_NAMES = new Set(['sovanban', 'soquyetdinh', 'sototrinh', 'sophieu', 'so']);
const DATE_NAMES = new Set(['ngaybanhanh', 'ngayky', 'ngaytrinh']);
const DATE_PARTS: Record<string, Formatter> = { ngay: 'day', thang: 'month', nam: 'year' };

const matches = (field: FieldDef, name: string) => field.key === name || field.aliases?.includes(name) || fold(field.key) === fold(name) || field.aliases?.some((alias) => fold(alias) === fold(name));

/** Gợi ý gắn biến theo tên đã khai báo. Không gắn khi có nhiều trường cùng khớp. */
export function suggestBindings(draft: WorkflowDraft, document: DocumentDef, analysis: TemplateAnalysis): DocumentDef {
  const next: DocumentDef = structuredClone(document);
  const byOccurrence = (next.bindings.byOccurrence ??= {});
  const repeats = (next.repeats ??= {});
  const tables = Object.values(draft.fields).filter((field) => field.type === 'table');
  const rows = new Map<string, TemplateAnalysis['occurrences']>();
  for (const occurrence of analysis.occurrences) {
    if (!occurrence.table) continue;
    const key = `${occurrence.part}|${occurrence.table.replace(/\/C\d+$/, '')}`;
    rows.set(key, [...(rows.get(key) || []), occurrence]);
  }
  const inRegion = new Set<string>();
  const anchored = new Set(Object.values(repeats).map((region) => region.anchor));
  for (const [, occurrences] of rows) {
    if (occurrences.some((item) => anchored.has(item.id))) { occurrences.forEach((item) => inRegion.add(item.id)); continue; }
    let best: { table: FieldDef; hits: Array<[string, FieldDef]> } | null = null;
    for (const table of tables) {
      const hits = occurrences.flatMap((item): Array<[string, FieldDef]> => {
        const column = Object.values(table.columns || {}).find((candidate) => matches(candidate, item.name));
        return column ? [[item.id, column]] : [];
      });
      if (new Set(hits.map(([, column]) => column.key)).size >= 2 && hits.length > (best?.hits.length || 0)) best = { table, hits };
    }
    if (!best) continue;
    const id = `lap_${best.table.key}_${Object.keys(repeats).length + 1}`;
    repeats[id] = { id, kind: 'tableRow', anchor: occurrences[0].id, collection: best.table.key };
    occurrences.forEach((item) => inRegion.add(item.id));
    best.hits.forEach(([occurrenceId, column]) => { byOccurrence[occurrenceId] ??= { field: `row.${column.key}`, ...(column.required ? {} : { allowBlank: true }) }; });
    occurrences.filter((item) => fold(item.name) === 'stt').forEach((item) => { byOccurrence[item.id] ??= { field: 'row.index' }; });
  }
  for (const { name, ambiguous } of analysis.names) {
    if (own(next.bindings.byName, name) || ambiguous) continue;
    if (analysis.occurrences.filter((item) => item.name === name).every((item) => byOccurrence[item.id])) continue;
    const binding = suggestOne(draft, next, name);
    if (binding) next.bindings.byName[name] = binding;
  }
  return next;
}

function suggestOne(draft: WorkflowDraft, document: DocumentDef, name: string): Binding | null {
  const key = fold(name);
  if (document.numberField && NUMBER_NAMES.has(key) && !(key === 'sototrinh' && document.kind === 'DECISION')) return { field: document.numberField };
  if (document.dateField && DATE_NAMES.has(key)) return { field: document.dateField };
  if (document.dateField && DATE_PARTS[key]) return { field: document.dateField, format: DATE_PARTS[key] };
  const candidates = Object.values(draft.fields).filter((field) => field.type !== 'table' && !field.retired && matches(field, name));
  return candidates.length === 1 ? { field: candidates[0].key, ...(isOptional(draft, candidates[0]) ? { allowBlank: true } : {}) } : null;
}

const isOptional = (draft: WorkflowDraft, field: FieldDef) => field.source.kind === 'INPUT' && !field.required
  && !Object.values(draft.steps).some((step) => step.fields?.some((item) => item.key === field.key && item.required));

/** Cụm từ hay gặp trong tên biến không dấu. Khớp cụm dài trước, vì một âm tiết không dấu có nhiều nghĩa. */
const PHRASES = new Map((
  'bằng chữ|họ và tên|họ tên|địa chỉ|thành tiền|số tiền|đơn vị tính|phòng ban|hồ sơ|chỉ định|chỉ huy|ngày sinh|nơi sinh|giới tính|quốc tịch|dân tộc|quê quán|nghề nghiệp|trình độ|học vấn|chuyên môn|kinh nghiệm|'
  + 'thường trú|tạm trú|nơi ở|nơi cấp|ngày cấp|điện thoại|số điện thoại|căn cước|công dân|chứng minh|hộ chiếu|giám đốc|tổng giám đốc|giám sát|kế toán|thủ trưởng|trưởng phòng|cán bộ|nhân viên|kính gửi|nơi nhận|'
  + 'lý do|mô tả|nhận xét|kiến nghị|đề nghị|đề xuất|yêu cầu|mục đích|mục tiêu|hàng hóa|thiết bị|dịch vụ|xuất xứ|nhãn hiệu|ký hiệu|thông số|kỹ thuật|số lượng|khối lượng|chất lượng|đơn giá|bảo hành|bảo đảm|dự thầu|'
  + 'từ ngày|đến ngày|bắt đầu|kết thúc|thời hạn|tiến độ|biên bản|cuộc họp|thành phần|chủ trì|thư ký|đại diện|ủy quyền|doanh nghiệp|công ty|trụ sở|đăng ký|kinh doanh|kinh phí|chi phí|học phí|lệ phí|phần trăm|tỷ lệ|thuế suất|'
  + 'chủ đầu tư|nhà thầu|gói thầu|dự án|dự toán|giá trị|tổng mức đầu tư|số trang|số bản|khổ sách|tác giả|tác phẩm|bản thảo|xuất bản|nhà xuất bản|biên tập|tạm ứng|tài khoản|số tài khoản|ngân hàng|mã số thuế|ghi chú|chức vụ|chức danh|'
  + 'hạng mục|danh mục|phụ lục|phụ trách|phụ cấp|hình thức|phương thức|chính thức|thời điểm|vị trí|số thứ tự|đấu thầu|mời thầu|trúng thầu|chào hàng|chào giá|báo giá|báo cáo|tổng cộng|bên mua|bên bán|kích thước|trọng lượng|tình trạng|'
  + 'hội đồng|chủ tịch|ủy viên|thành viên|tổ trưởng|tổ chuyên gia|cơ quan|công tác|công văn|giấy phép|chữ ký|người ký|năm sinh|tỉnh thành|thành phố|quận huyện|phường xã|mã số|mã hàng|kết luận|quyết toán|nghị quyết|thông tư|luật'
).split('|').map((phrase) => [fold(phrase), phrase]));
const SYLLABLES = Object.fromEntries(('ten:tên goi:gói thau:thầu du:dự an:án chu:chủ dau:đầu tu:tư nha:nhà don:đơn vi:vị trinh:trình so:số to:tờ quyet:quyết dinh:định '
  + 'hop:hợp dong:đồng ngay:ngày thang:tháng nam:năm gia:giá tri:trị bang:bằng thoi:thời gian:gian ky:ký dia:địa diem:điểm danh:danh dien:diện dai:đại chuc:chức vu:vụ '
  + 'thoai:thoại tai:tài khoan:khoản ngan:ngân hang:hàng thue:thuế ma:mã can:căn cu:cứ van:văn ban:bản phap:pháp ly:lý lien:liên quan:quan noi:nội dung:dung chi:chi phi:phí '
  + 'truoc:trước sau:sau nguon:nguồn von:vốn thuc:thực hien:hiện hinh:hình lua:lựa chon:chọn phuong:phương loai:loại ket:kết qua:quả phe:phê duyet:duyệt ke:kế hoach:hoạch tong:tổng luong:lượng '
  + 'san:sản pham:phẩm nghiem:nghiệm thu:thu giao:giao thanh:thanh toan:toán tam:tạm ung:ứng ghi:ghi khac:khác ben:bên moi:mời viet:viết tat:tắt co:cơ in:in sach:sách tac:tác trang:trang kho:khổ '
  + 'bao:bảo dam:đảm han:hạn hieu:hiệu luc:lực kiem:kiểm tra:tra trien:triển khai:khai mo:mở ty:tỷ le:lệ muc:mức phat:phạt toi:tối da:đa nguoi:người ho:họ va:và phong:phòng tien:tiền '
  + 'cong:công viec:việc quy:quy lanh:lãnh dao:đạo y:ý kien:kiến den:đến phoi:phối cap:cấp nhan:nhận gui:gửi hoc:học vien:viên truong:trưởng nhom:nhóm lam:làm thuong:thường trong:trong ngoai:ngoài '
  + 'sinh:sinh doi:đối tuong:tượng nghi:nghị thuoc:thuộc sam:sắm').split(' ').map((pair) => pair.split(':')));

/** Tách tên biến thành từ: hoVaTen, HoVaTen, ho_va_ten, "Họ và tên" cho cùng kết quả. */
const wordsOf = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/(\p{Ll}|\d)(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').replace(/(\p{Ll})(\d)/gu, '$1 $2').split(/\s+/).filter(Boolean);

/** Nhãn gợi ý từ tên biến không dấu; Admin sửa lại được mà không đổi khóa. */
export function humanize(name: string): string {
  const words = wordsOf(name);
  // Tên đã có dấu thì giữ nguyên chữ người soạn viết.
  const native = /[^\x00-\x7F]/.test(name);
  const result: string[] = [];
  for (let index = 0; index < words.length;) {
    if (native || /^\p{Lu}{2,}$/u.test(words[index])) { result.push(/^\p{Lu}{2,}$/u.test(words[index]) ? words[index] : words[index].toLocaleLowerCase('vi')); index += 1; continue; }
    let size = Math.min(4, words.length - index);
    while (size > 1 && !PHRASES.has(fold(words.slice(index, index + size).join('')))) size -= 1;
    const phrase = size > 1 ? PHRASES.get(fold(words.slice(index, index + size).join('')))! : null;
    result.push(phrase ?? own(SYLLABLES, words[index].toLowerCase()) ?? words[index].toLowerCase());
    index += phrase ? size : 1;
  }
  const label = result.join(' ') || name;
  return label.charAt(0).toLocaleUpperCase('vi') + label.slice(1);
}

/** Nhãn tiếng Việt cho các biến của một mẫu Word. */
export const templateLabels = (keys: string[]): Record<string, string> => Object.fromEntries(keys.flatMap((key) => [[key, humanize(key)], [key.replace(/\s+/g, ''), humanize(key)]]));

/** Đoán kiểu ô nhập từ tên biến. Chỉ đoán khi tên đủ rõ; không rõ thì để ô chữ vì ô chữ nhận mọi nội dung. */
export function guessType(name: string): 'text' | 'textarea' | 'date' | 'money' | 'integer' | 'decimal' {
  const key = wordsOf(name).map(fold).join('_');
  if (/_bang_chu$/.test(key)) return 'text';
  if (/^so_(luong|ngay|thang|trang|ban|nguoi|gio|lan|bo|cuon)(_|$)/.test(key)) return 'integer';
  if (/^(ngay|tu_ngay|den_ngay)(_|$)|_ngay$/.test(key) && !/^ngay_(cong|nghi|lam)|^(so|ten|ma|moi|hang)_/.test(key)) return 'date';
  if (/^(ty_le|ti_le|phan_tram|thue_suat)(_|$)/.test(key)) return 'decimal';
  if (/^(so_tien|thanh_tien|tong_tien|tien_(coc|tam_ung|ung|phat|thue|hang|cong|luong)|don_gia|tong_gia|tong_muc_dau_tu|kinh_phi|hoc_phi|le_phi|gia$|gia_(tri|goi|hop|du|trung|de|chao|thau|ban|mua|truoc|sau)|tong_(gia|kinh_phi|chi_phi|du_toan|cong))(_|$)/.test(key)) return 'money';
  if (/^(can_cu|noi_dung|ghi_chu|thuyet_minh|danh_sach|ho_so|mo_ta|ly_do|y_kien|nhan_xet|yeu_cau|muc_tieu|muc_dich|kien_nghi|de_xuat)(_|$)/.test(key)) return 'textarea';
  return 'text';
}

/** "Hà Nội, {{NgayKy}}" in ngày bằng chữ; "Ngày sinh: {{NgaySinh}}" in dd/mm/yyyy để không lặp chữ "ngày". */
const dateFormat = (places: TemplateAnalysis['occurrences']): Formatter => (places.length > 0 && places.every((place) => /,\s*⟦/.test(place.context)) ? 'viLongDate' : 'viShortDate');

/** Văn bản chưa thuộc bước nào thì đặt vào bước nhập liệu còn trống, nếu không có thì vào bước nhập liệu cuối trước khi thẩm định. */
export function placeDocument(draft: WorkflowDraft, code: string): StepDef | null {
  const placed = Object.values(draft.steps).find((item) => item.documents?.includes(code));
  if (placed) return placed;
  const order = draft.stepOrder.map((key) => own(draft.steps, key)!).filter(Boolean);
  const gate = order.findIndex((item) => item.type === 'REVIEW' || item.type === 'APPROVAL');
  const forms = (gate < 0 ? order : order.slice(0, gate)).filter((item) => item.type === 'FORM' && !item.when);
  const step = forms.find((item) => !item.documents?.length && !item.fields?.length) || forms.at(-1);
  if (!step) return null;
  (step.documents ??= []).push(code);
  return step;
}

/** Trường nhập tay đã gắn vào mẫu mà chưa có trên màn hình nào thì đưa vào bước sinh văn bản. */
function showBoundFields(draft: WorkflowDraft, document: DocumentDef, step: StepDef): void {
  // Ô chỉ nằm ở bước sau thì tới đây vẫn chưa có dữ liệu để in, nên đưa thêm vào bước này; ở bước sau vẫn sửa được.
  const place = draft.stepOrder.indexOf(step.key);
  const shown = new Set(Object.values(draft.steps).filter((item) => place < 0 || draft.stepOrder.indexOf(item.key) <= place).flatMap((item) => (item.fields || []).map((entry) => entry.key)));
  const show = (key: string, required: boolean, seen = new Set<string>()): void => {
    const field = own(draft.fields, key);
    if (!field || seen.has(key)) return;
    seen.add(key);
    if (field.source.kind === 'COMPUTED') { field.source.args.forEach((arg) => show(arg.split('.')[0], required, seen)); return; }
    if (field.source.kind !== 'INPUT' || field.retired || shown.has(key)) return;
    (step.fields ??= []).push({ key, required });
    shown.add(key);
  };
  Object.values(document.repeats || {}).forEach((region) => show(region.collection, region.onEmpty !== 'remove'));
  [...Object.values(document.bindings.byName), ...Object.values(document.bindings.byOccurrence || {})]
    .filter((binding) => !binding.field.startsWith('row.')).forEach((binding) => show(binding.field.split('.')[0], !binding.allowBlank));
}

/** Tạo ô nhập cho các biến còn thiếu nguồn, đặt ở đúng bước sinh tài liệu. Trả về khóa các trường mới. */
export function createMissingFields(draft: WorkflowDraft, code: string, analysis: TemplateAnalysis): string[] {
  const document = draft.documents[code];
  const step = placeDocument(draft, code);
  const byOccurrence = (document.bindings.byOccurrence ??= {});
  const created: string[] = [];
  const places = (name: string) => analysis.occurrences.filter((item) => item.name === name);
  const pending = analysis.names.filter(({ name }) => !own(document.bindings.byName, name) && !places(name).every((item) => own(byOccurrence, item.id)));
  const newKey = (name: string, taken: Record<string, unknown>, reserved: string[]) => {
    const ascii = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
    const joined = ascii.split(/[^A-Za-z0-9]+/).filter(Boolean).map((word) => (/^[A-Z0-9]{2,}$/.test(word) ? word.toLowerCase() : word)).map((word, index) => (index ? word.charAt(0).toUpperCase() + word.slice(1) : word)).join('');
    const stem = (/^[A-Za-z]/.test(joined) ? joined.charAt(0).toLowerCase() + joined.slice(1) : `bien${joined}`).slice(0, 48);
    let key = stem;
    for (let suffix = 2; own(taken, key) || key in {} || reserved.includes(key); suffix += 1) key = `${stem}_${suffix}`;
    return key;
  };
  const fieldKey = (name: string) => newKey(name, draft.fields, ['project', 'source', 'author', 'row']);
  const add = (field: Omit<FieldDef, 'id' | 'source'> & { source?: FieldDef['source'] }) => { draft.fields[field.key] = { id: randomUUID(), source: { kind: 'INPUT' }, group: document.title, ...field }; created.push(field.key); };
  const done = new Set<string>();

  // Hàng có {{STT}} là dòng mẫu của bảng nhiều dòng: mỗi biến khác trong hàng thành một cột.
  const rows = new Map<string, TemplateAnalysis['occurrences']>();
  analysis.occurrences.filter((item) => item.table).forEach((item) => { const key = `${item.part}|${item.table!.replace(/\/C\d+$/, '')}`; rows.set(key, [...(rows.get(key) || []), item]); });
  for (const row of rows.values()) {
    const cells = row.filter((item) => fold(item.name) !== 'stt');
    if (cells.length === row.length || !cells.length || row.some((item) => own(byOccurrence, item.id)) || !cells.every((item) => pending.some(({ name }) => name === item.name))) continue;
    const key = fieldKey('bangChiTiet');
    const columns: Record<string, FieldDef> = {};
    const columnOf = new Map<string, string>();
    for (const { name } of cells) {
      if (columnOf.has(name)) continue;
      const columnKey = newKey(name, columns, ['id', 'index']);
      columns[columnKey] = { id: randomUUID(), key: columnKey, label: own(analysis.labels, name) ?? humanize(name), type: guessType(name), source: { kind: 'INPUT' }, required: true, aliases: [name] };
      columnOf.set(name, columnKey);
    }
    add({ key, label: created.length ? `Bảng chi tiết ${created.length + 1}` : 'Bảng chi tiết', type: 'table', columns, columnOrder: Object.keys(columns), minRows: 1 });
    const id = newKey(`lap_${key}`, (document.repeats ??= {}), []);
    document.repeats[id] = { id, kind: 'tableRow', anchor: row[0].id, collection: key, onEmpty: 'error' };
    row.forEach((item) => { const column = columnOf.get(item.name); byOccurrence[item.id] = column ? { field: `row.${column}`, ...(columns[column].type === 'date' ? { format: 'viShortDate' as const } : {}) } : { field: 'row.index' }; });
  }

  // "ngày {{Ngay}} tháng {{Thang}} năm {{Nam}}" là một ngày, không phải ba ô.
  const parts = pending.filter(({ name }) => own(DATE_PARTS, fold(name)));
  if (new Set(parts.map(({ name }) => fold(name))).size === 3) {
    const key = document.dateField || fieldKey('ngayVanBan');
    if (!document.dateField) add({ key, label: 'Ngày văn bản', type: 'date' });
    parts.forEach(({ name }) => { document.bindings.byName[name] = { field: key, format: DATE_PARTS[fold(name)] }; done.add(name); });
  }

  // Biến "…BangChu" xét sau cùng để lấy được trường số tiền vừa tạo.
  const inWords = (name: string) => /bangchu$/.test(fold(name));
  for (const { name, ambiguous } of [...pending].sort((left, right) => Number(inWords(left.name)) - Number(inWords(right.name)))) {
    if (done.has(name) || places(name).every((item) => own(byOccurrence, item.id))) continue;
    // Tên có thể mang nhiều nghĩa: tạo sẵn ô để chọn, nhưng Admin phải xác nhận từng chỗ.
    if (ambiguous && Object.values(draft.fields).some((field) => matches(field, name))) continue;
    // {{HoVaTen}} và {{hoVaTen}} trong cùng một mẫu là một ô.
    const twin = created.map((item) => draft.fields[item]).find((field) => field.type !== 'table' && matches(field, name));
    if (twin && !ambiguous) { document.bindings.byName[name] = { field: twin.key, ...(twin.type === 'date' ? { format: dateFormat(places(name)) } : {}) }; continue; }
    const key = fieldKey(name);
    const base = inWords(name) ? Object.values(draft.fields).find((field) => field.type === 'money' && !field.retired && fold(field.key) === fold(name).replace(/bangchu$/, '')) : undefined;
    const type = guessType(name);
    add({ key, label: own(analysis.labels, name) ?? humanize(name), type, aliases: [name], ...(base ? { source: { kind: 'COMPUTED' as const, fn: 'moneyWords' as const, args: [base.key] } } : { required: true }) });
    if (!ambiguous) document.bindings.byName[name] = { field: key, ...(type === 'date' ? { format: dateFormat(places(name)) } : {}) };
    else if (step && !base) (step.fields ??= []).push({ key, required: true });
  }
  if (step) showBoundFields(draft, document, step);
  return created;
}
