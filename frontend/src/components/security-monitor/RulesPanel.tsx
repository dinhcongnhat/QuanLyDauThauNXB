'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Labeled, Loading, Modal } from '@/components/workflow/ui';
import { request } from '@/lib/api';
import { DATA_LEVEL, Rule } from './shared';

const LEVELS = [3, 2, 1];
/** Mẫu tạo từ cụm từ thì hiện lại đúng cụm từ, không hiện biểu thức. */
const readable = (regex = '') => { const words = regex.startsWith('(?i)') ? regex.slice(4).replace(/\\s\+/g, ' ') : null; return words !== null && !/(^|[^\\])[.*+?^${}()|[\]]|\\[a-zA-Z]/.test(words) ? `Cụm từ: ${words.replace(/\\(.)/g, '$1')}` : `Biểu thức: ${regex}`; };

/** Những loại dữ liệu cần dò. Đổi xong thì lượt dò sau dò lại toàn bộ kho. */
export function RulesPanel({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ label: string; kind: 'phrase' | 'regex'; text: string; level: number } | null>(null);
  useEffect(() => { request<Rule[]>('/security-monitor/rules').then(setRules).catch((failure) => setError(failure.message)); }, []);
  const run = async (work: () => Promise<Rule[]>, done: string) => { setBusy(true); try { setRules(await work()); toast.success(done); return true; } catch (failure: any) { toast.error(failure.message); return false; } finally { setBusy(false); } };
  const save = (body: object, done: string) => run(() => request<Rule[]>('/security-monitor/rules', { method: 'POST', body: JSON.stringify(body) }), done);
  return (
    <Modal wide title="Loại dữ liệu cần dò" onClose={onClose} footer={<button type="button" className="btn-neutral" onClick={onClose}>Đóng</button>}>
      <p className="text-sm text-[#667085]">Thay đổi có hiệu lực từ lượt dò sau. Lượt đó dò lại toàn bộ kho.</p>
      {error ? <p role="alert" className="text-sm text-[#B42318]">{error}</p> : !rules ? <Loading /> : (
        <table className="w-full text-sm"><thead><tr>{['Dò', 'Loại dữ liệu', 'Mức', ''].map((label, index) => <th key={index} className="px-3 py-2 text-left">{label}</th>)}</tr></thead>
          <tbody>{rules.map((rule) => <tr key={rule.code}>
            <td className="px-3 py-2"><input type="checkbox" className="h-4 w-4 accent-[#8b1e24]" aria-label={`Dò ${rule.label}`} checked={rule.enabled} disabled={busy} onChange={(event) => save({ code: rule.code, enabled: event.target.checked }, event.target.checked ? 'Đã bật' : 'Đã tắt')} /></td>
            <td className="px-3 py-2"><span className={rule.enabled ? '' : 'text-[#98A2B3]'}>{rule.label}</span>{rule.custom && <span className="block break-all text-xs text-[#667085]">{readable(rule.regex)}</span>}</td>
            <td className="px-3 py-2"><select className="input-field" aria-label={`Mức của ${rule.label}`} value={rule.level} disabled={busy} onChange={(event) => save({ code: rule.code, level: Number(event.target.value) }, 'Đã đổi mức')}>{LEVELS.map((level) => <option key={level} value={level}>{DATA_LEVEL[level][0]}</option>)}</select></td>
            <td className="px-3 py-2 text-right">{rule.custom && <button type="button" className="rounded-md p-1.5 text-[#B42318] hover:bg-[#FEF3F2]" aria-label={`Xóa ${rule.label}`} disabled={busy} onClick={() => { if (window.confirm(`Xóa "${rule.label}"?`)) run(() => request<Rule[]>(`/security-monitor/rules/${rule.code}`, { method: 'DELETE' }), 'Đã xóa'); }}><Trash2 className="h-4 w-4" /></button>}</td>
          </tr>)}</tbody></table>
      )}
      {rules && (draft ? (
        <form className="space-y-3 rounded-lg border border-[#E4E7EC] p-4" onSubmit={async (event) => { event.preventDefault(); if (await save({ label: draft.label, level: draft.level, [draft.kind]: draft.text }, 'Đã thêm')) setDraft(null); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label="Tên" required><input className="input-field" maxLength={120} required value={draft.label} placeholder="Ví dụ: Giá dự thầu nội bộ" onChange={(event) => setDraft({ ...draft, label: event.target.value })} /></Labeled>
            <Labeled label="Mức"><select className="input-field" value={draft.level} onChange={(event) => setDraft({ ...draft, level: Number(event.target.value) })}>{LEVELS.map((level) => <option key={level} value={level}>{DATA_LEVEL[level][0]}</option>)}</select></Labeled>
            <Labeled label="Cách dò"><select className="input-field" value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as 'phrase' | 'regex' })}><option value="phrase">Đúng cụm từ</option><option value="regex">Biểu thức (cho kỹ thuật)</option></select></Labeled>
            <Labeled label={draft.kind === 'phrase' ? 'Cụm từ' : 'Biểu thức'} required hint={draft.kind === 'phrase' ? 'Không phân biệt chữ hoa, chữ thường' : 'Cú pháp Perl'}><input className="input-field" required minLength={3} maxLength={draft.kind === 'phrase' ? 200 : 500} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} /></Labeled>
          </div>
          <div className="flex justify-end gap-2"><button type="button" className="btn-neutral" onClick={() => setDraft(null)}>Hủy</button><button type="submit" className="btn-primary" disabled={busy}>Lưu loại dữ liệu</button></div>
        </form>
      ) : <button type="button" className="btn-secondary" onClick={() => setDraft({ label: '', kind: 'phrase', text: '', level: 2 })}><Plus className="h-4 w-4" />Thêm loại dữ liệu</button>)}
    </Modal>
  );
}
