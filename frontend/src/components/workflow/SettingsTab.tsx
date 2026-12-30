'use client';

import { PROCUREMENT } from '@/lib/procurement';
import { CASE_TYPE_LABELS, FieldDef, toKey, unique, WorkflowDraft } from '@/lib/workflow-types';
import { ConditionEditor } from './ConditionEditor';
import type { Edit } from './FieldsTab';
import { Check, Labeled } from './ui';

const virtual = (key: string, label: string, type: FieldDef['type'], options?: FieldDef['options']): [string, FieldDef] => [key, { id: key, key, label, type, source: { kind: 'INPUT' }, options }];
/** Dữ liệu của hồ sơ nguồn dùng làm điều kiện mở hồ sơ. */
const SOURCE_FIELDS: Record<string, FieldDef> = Object.fromEntries([
  virtual('source.row.hinhThuc', 'Hình thức lựa chọn của gói', 'select', [{ code: 'CHI_DINH_THAU', label: 'Chỉ định thầu' }, { code: 'CHAO_HANG_CANH_TRANH', label: 'Chào hàng cạnh tranh' }, { code: 'DAU_THAU_RONG_RAI', label: 'Đấu thầu rộng rãi' }]),
  virtual('source.row.giaDuToan', 'Giá dự toán của gói', 'money'),
  virtual('source.daKyHopDong', 'Hợp đồng nguồn đã ký', 'boolean'),
  virtual('source.loaiGoi', 'Loại gói của hợp đồng nguồn', 'select', [{ code: 'GOI_THAU_TU_VAN', label: 'Tư vấn' }, { code: 'GOI_THAU_PHI_TU_VAN', label: 'Phi tư vấn' }, { code: 'GOI_THAU_TRIEN_KHAI', label: 'Triển khai' }]),
  virtual('project.procurementType', 'Loại dự án', 'select', Object.entries(PROCUREMENT).map(([code, item]) => ({ code, label: item.label }))),
]);

export function SettingsTab({ draft, edit, readOnly, canDecide, published }: { draft: WorkflowDraft; edit: Edit; readOnly: boolean; canDecide: boolean; published: boolean }) {
  const { source, policy } = draft;
  const outputs = Object.entries(draft.exports);
  return (
    <div className="space-y-5">
      <fieldset disabled={readOnly} className="space-y-5">
        <section className="surface-card grid gap-4 p-5 sm:grid-cols-2"><h3 className="font-semibold sm:col-span-2">Thông tin chung</h3>
          <Labeled label="Tên quy trình" required><input className="input-field" value={draft.title} onChange={(event) => edit((next) => { next.title = event.target.value; })} /></Labeled>
          <Labeled label="Loại hồ sơ" hint={published ? 'Quy trình đã phát hành nên không đổi loại hồ sơ.' : 'Quy trình cùng loại thay thế nhau khi kích hoạt.'}>{CASE_TYPE_LABELS[draft.caseType] ? <select disabled={published} className="input-field" value={draft.caseType} onChange={(event) => edit((next) => { next.caseType = event.target.value; })}>{Object.entries(CASE_TYPE_LABELS).filter(([key]) => !key.startsWith('LEGACY_')).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select> : <input disabled className="input-field" value="Loại riêng của quy trình này" />}</Labeled>
          <Labeled label="Mô tả" className="sm:col-span-2"><textarea className="input-field" rows={2} value={draft.description || ''} onChange={(event) => edit((next) => { next.description = event.target.value || undefined; })} /></Labeled>
        </section>
        <section className="surface-card space-y-4 p-5"><h3 className="font-semibold">Mở hồ sơ từ đâu</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Labeled label="Nguồn"><select className="input-field" value={source.kind} onChange={(event) => edit((next) => { next.source = { kind: event.target.value as 'PROJECT' }; })}><option value="PROJECT">Mở trực tiếp trong dự án</option><option value="CASE">Mở từ hồ sơ đã duyệt</option><option value="BID">Mở từ hồ sơ dự thầu</option><option value="NONE">Không cần nguồn</option></select></Labeled>
            <Labeled label="Chống mở trùng"><select className="input-field" value={draft.uniqueness} onChange={(event) => edit((next) => { next.uniqueness = event.target.value as 'NONE'; })}><option value="NONE">Cho mở nhiều hồ sơ</option><option value="PER_SOURCE">Mỗi nguồn hoặc gói chỉ một hồ sơ đang chạy</option><option value="PER_CYCLE">Mỗi đợt một hồ sơ</option></select></Labeled>
          </div>
          {source.kind === 'CASE' && <>
            <fieldset><legend className="mb-2 text-sm font-medium">Loại hồ sơ nguồn được nhận</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{Object.entries(CASE_TYPE_LABELS).map(([key, name]) => <Check key={key} label={name} checked={!!source.from?.includes(key)} onChange={(on) => edit((next) => { next.source.from = on ? [...(next.source.from || []), key] : next.source.from!.filter((item) => item !== key); })} />)}</div></fieldset>
            <Check label="Mở riêng cho từng gói thầu của nguồn" checked={source.perRow === 'packages'} onChange={(on) => edit((next) => { if (on) next.source.perRow = 'packages'; else delete next.source.perRow; })} />
          </>}
          {source.kind !== 'NONE' && <ConditionEditor label="Chỉ mở khi" empty="Mọi nguồn đã duyệt" value={source.when} fields={SOURCE_FIELDS} onChange={(when) => edit((next) => { if (when) next.source.when = when; else delete next.source.when; })} />}
        </section>
        <section className="surface-card space-y-3 p-5"><h3 className="font-semibold">Chính sách duyệt</h3>
          <Check label="Người lập không được tự duyệt hồ sơ của mình" checked={policy.denySelfApproval} onChange={(on) => edit((next) => { next.policy.denySelfApproval = on; })} /><br />
          <Check label="Người lập được thu hồi hồ sơ đang chờ" checked={policy.recall === 'AUTHOR'} onChange={(on) => edit((next) => { next.policy.recall = on ? 'AUTHOR' : 'DISABLED'; })} /><br />
          <Check label="Bị từ chối ở vòng cuối thì thẩm định phải trả người lập" checked={policy.returnAfterReject} onChange={(on) => edit((next) => { next.policy.returnAfterReject = on; })} />
        </section>
        <section className="surface-card space-y-3 p-5"><h3 className="font-semibold">Dữ liệu giao cho hồ sơ sau</h3>
          {outputs.map(([key, field]) => <div key={key} className="grid items-center gap-3 sm:grid-cols-[200px_1fr_auto]"><span className="text-sm font-medium">{key}</span><select aria-label={`Trường cho đầu ra ${key}`} className="input-field" value={field} onChange={(event) => edit((next) => { next.exports[key] = event.target.value; })}>{!draft.fields[field] && <option value={field}>{field} (không còn)</option>}{Object.values(draft.fields).map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select><button type="button" className="text-sm text-[#B42318]" onClick={() => edit((next) => { delete next.exports[key]; })}>Bỏ</button></div>)}
          <select aria-label="Thêm đầu ra" className="input-field" value="" onChange={(event) => { const field = draft.fields[event.target.value]; if (field) edit((next) => { next.exports[unique(toKey(field.key) ? field.key : 'dauRa', next.exports)] = field.key; }); }}><option value="">Thêm trường vào đầu ra…</option>{Object.values(draft.fields).filter((field) => !Object.values(draft.exports).includes(field.key)).map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select>
          <p className="text-sm font-medium">Khi hoàn tất thành công</p>
          {[['ESTIMATE_APPROVED', 'Ghi tờ trình và quyết định dự toán để các mục hiện hành dùng tiếp'], ['PLAN_APPROVED', 'Ghi tờ trình và quyết định KHLCNT để các mục hiện hành dùng tiếp']].map(([key, name]) => <div key={key}><Check label={name} checked={!!draft.onCompleted?.includes(key)} onChange={(on) => edit((next) => { next.onCompleted = on ? [...(next.onCompleted || []), key] : next.onCompleted!.filter((item) => item !== key); })} /></div>)}
        </section>
      </fieldset>
      {Object.keys(draft.blockers).length > 0 && <section className="surface-card space-y-4 p-5"><h3 className="font-semibold">Quyết định nghiệp vụ còn chờ</h3><p className="text-sm text-[#667085]">Chưa phát hành được khi còn câu chưa có quyết định. {canDecide ? 'Ghi đúng nội dung và người quyết định.' : 'Chỉ người có quyền phát hành được ghi.'}</p>
        {Object.values(draft.blockers).map((blocker) => { const value = blocker.resolution || { decision: '', owner: '', decidedOn: '' }; const set = (patch: object) => edit((next) => { next.blockers[blocker.id].resolution = { ...value, ...patch }; }); return (
          <fieldset key={blocker.id} disabled={!canDecide} className="rounded-md border p-4"><legend className="px-1 text-sm font-semibold">{blocker.id}</legend><p className="mb-3 text-sm">{blocker.question}</p><div className="grid gap-3 sm:grid-cols-[2fr_1fr_170px]"><Labeled label="Quyết định"><input className="input-field" value={value.decision} onChange={(event) => set({ decision: event.target.value })} /></Labeled><Labeled label="Người quyết định"><input className="input-field" value={value.owner} onChange={(event) => set({ owner: event.target.value })} /></Labeled><Labeled label="Ngày"><input type="date" className="input-field" value={value.decidedOn} onChange={(event) => set({ decidedOn: event.target.value })} /></Labeled></div></fieldset>); })}</section>}
    </div>
  );
}
