import type { ReactNode } from 'react';

export interface WazuhOverview {
  installed: boolean; connected: boolean; healthy?: boolean; lastAt?: string | null; lastAppAt?: string | null;
  day?: { total: number; high: number; middle: number }; days?: Array<{ date: string; total: number; serious: number }>;
  users?: Array<{ email: string; count: number }>; rules?: Array<{ id: string; count: number; level: number }>; agents?: string[];
}
export interface Scan { status: 'RUNNING' | 'DONE' | 'FAILED'; trigger: string; total: number; scanned: number; skipped: number; flagged: number; failed: number; error: string | null; startedAt: string; finishedAt: string | null }
export interface DlpOverview { installed: boolean; engine: string | null; scanMinutes: number; scan: Scan | null; levels: Record<string, number>; open: number; unread: number }
export interface Overview { wazuh: WazuhOverview; dlp: DlpOverview }
export interface Alert { id: string; at: string; level: number; rule: string; description: string; repeated?: number; email: string | null; user: string | null; ip: string | null; path: string | null; files: string | null; sensitive: string | null; agent: string | null; groups: string[] }
export interface Finding { code: string; label: string; level: number; count: number; distinct: number; samples: string[] }
export interface Item { id: string; source: 'FILE' | 'FORM'; name: string; size: number; level: number; findings: Finding[]; note: string | null; status: 'NEW' | 'CONFIRMED' | 'FALSE_POSITIVE'; reviewer: string | null; reviewedAt: string | null; reviewNote: string | null; project: string | null; owner: string | null; scannedAt: string }
export interface Rule { code: string; label: string; level: number; enabled: boolean; custom: boolean; regex?: string }

/** Tên luật theo số, để người xem không phải tra tài liệu Wazuh. */
export const RULE_NAMES: Record<string, string> = {
  100201: 'Mở xem tệp', 100202: 'Tải tệp', 100203: 'Bị từ chối quyền', 100204: 'Bị từ chối quyền nhiều lần', 100205: 'Lấy hàng loạt hồ sơ', 100206: 'Đăng nhập sai', 100207: 'Đăng nhập sai nhiều lần',
  100208: 'Đổi phân quyền', 100209: 'Bị chặn vì vượt ngưỡng lấy tệp', 100210: 'Lấy tệp có dữ liệu nhạy cảm', 100211: 'Lấy nhiều tệp nhạy cảm', 100212: 'Tìm thấy dữ liệu nhạy cảm mới',
  31103: 'Thử chèn lệnh SQL', 31106: 'Tấn công web', 31151: 'Nhiều lỗi 400 từ một địa chỉ',
};
export const alertLevel = (level: number): [string, string] => (level >= 10 ? ['Cao', 'status-rejected'] : level >= 7 ? ['Vừa', 'status-pending'] : ['Thấp', 'status-neutral']);
export const DATA_LEVEL: Record<number, [string, string]> = { 3: ['Rất nhạy cảm', 'status-rejected'], 2: ['Nhạy cảm', 'status-pending'], 1: ['Ít nhạy cảm', 'status-neutral'], 0: ['Không có', 'status-neutral'] };
export const number = (value: number | undefined) => (value || 0).toLocaleString('vi-VN');

export function Notice({ title, children, tone = 'neutral' }: { title: string; children?: ReactNode; tone?: 'neutral' | 'warning' }) {
  return <div role="status" className={`rounded-lg border p-4 text-sm ${tone === 'warning' ? 'border-[#F5D48A] bg-[#FFF8E6] text-[#7A5200]' : 'border-[#E4E7EC] bg-white text-[#475467]'}`}><p className="font-semibold">{title}</p>{children && <div className="mt-1">{children}</div>}</div>;
}

export function Stat({ label, value, hint, alarm }: { label: string; value: ReactNode; hint?: ReactNode; alarm?: boolean }) {
  return <div className="surface-card p-4"><p className="text-sm text-[#667085]">{label}</p><p className="mt-1 flex items-center gap-2 text-2xl font-bold text-[#1F2328]">{alarm && <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#B42318]" />}{value}</p>{hint && <p className="mt-1 text-xs text-[#667085]">{hint}</p>}</div>;
}

export function Pager({ page, limit, total, unit, reach, onChange }: { page: number; limit: number; total: number; unit: string; reach?: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, reach ? Math.min(Math.ceil(total / limit), Math.floor(reach / limit)) : Math.ceil(total / limit));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm">
      <span>Trang {page}/{pages} · {number(total)} {unit}{reach && total > reach ? ' (chọn khoảng ngày để xem các dòng cũ hơn)' : ''}</span>
      <span className="flex gap-2"><button type="button" className="btn-neutral disabled:opacity-50" disabled={page <= 1} onClick={() => onChange(page - 1)}>Trước</button><button type="button" className="btn-neutral disabled:opacity-50" disabled={page >= pages} onClick={() => onChange(page + 1)}>Sau</button></span>
    </div>
  );
}
