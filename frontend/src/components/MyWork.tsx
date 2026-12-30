'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { displayDate } from '@/lib/display-date';
import { SHORT_HOME } from '@/lib/procurement';
import { wf } from '@/lib/workflow-api';

interface Work { key: string; title: string; where: string; href: string; at: string }
export const caseHref = (item: { id: string; caseType: string }) => `${item.caseType === 'SHORT' ? SHORT_HOME : '/dashboard/ho-so-quy-trinh'}/${item.id}`;

/** Việc của người lập: hồ sơ bị trả lại phải sửa và hồ sơ đã gửi còn thu hồi được. Gộp cả hai hệ hồ sơ. */
export function MyWork() {
  const [rework, setRework] = useState<Work[] | null>(null);
  const [sent, setSent] = useState<Work[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const missed = () => { setFailed(true); return []; };
    const cases = (status: string) => wf.cases({ view: 'mine', status }).then((result) => result.items.map((item): Work => ({ key: item.id, title: item.title, where: item.project?.tenDuAn || '', href: caseHref(item), at: item.updatedAt }))).catch(missed);
    Promise.all([
      api.getAssignedApprovalDossiers().then((items) => items.filter((item) => item.status === 'REWORK').map((item): Work => ({ key: item.id, title: item.title, where: item.project?.tenDuAn || '', href: `/dashboard/phe-duyet?dossier=${item.id}`, at: item.updatedAt }))).catch(missed),
      cases('REWORK'),
      api.getOutgoingApprovals().then((items) => items.map((item): Work => ({ key: item.id, title: item.title || item.label, where: item.approver?.name ? `đang chờ ${item.approver.name}` : '', href: `/dashboard/phe-duyet?request=${item.id}`, at: item.submittedAt }))).catch(missed),
      cases('IN_REVIEW'),
    ]).then(([oldRework, newRework, oldSent, newSent]) => {
      if (!live) return;
      const order = (left: Work, right: Work) => String(right.at).localeCompare(String(left.at));
      setRework([...oldRework, ...newRework].sort(order)); setSent([...oldSent, ...newSent].sort(order));
    });
    return () => { live = false; };
  }, []);
  if (!rework || (!rework.length && !sent.length && !failed)) return null;
  const list = (title: string, hint: string, items: Work[], action: string, urgent?: boolean) => items.length > 0 && (
    <section aria-label={title} className={`overflow-hidden rounded-lg border bg-white ${urgent ? 'border-[#E4B4B7]' : 'border-[#E4E7EC]'}`}>
      <header className={`border-b px-5 py-3 ${urgent ? 'bg-[#FEF3F2]' : ''}`}><h2 className="text-base font-semibold">{title} ({items.length})</h2><p className="text-sm text-[#667085]">{hint}</p></header>
      <ul className="divide-y">{items.slice(0, 6).map((item) => (
        <li key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
          <div className="min-w-0 flex-1 basis-56"><Link href={item.href} className="font-semibold text-primary-800 hover:underline">{item.title}</Link><p className="text-sm text-[#667085]">{[item.where, displayDate(item.at, 'dd/MM/yyyy HH:mm')].filter(Boolean).join(' · ')}</p></div>
          <Link href={item.href} className="btn-neutral" aria-label={`${action}: ${item.title}`}>{action}<ArrowRight className="h-4 w-4" /></Link>
        </li>
      ))}</ul>
    </section>
  );
  return (
    <div className="space-y-4">
      {failed && <p role="alert" className="rounded-md bg-[#FEF3F2] p-3 text-sm text-[#B42318]">Chưa tải được hết việc của bạn. Tải lại trang để thử lại.</p>}
      {list('Cần bạn sửa lại', 'Hồ sơ bị trả lại hoặc bạn đã thu hồi. Sửa xong bấm trình lại, không phải lập từ đầu.', rework, 'Sửa', true)}
      {list('Đang chờ duyệt', 'Mở hồ sơ để thu hồi nếu cần sửa.', sent, 'Mở')}
    </div>
  );
}
