'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { caseHref } from '@/components/MyWork';
import { displayDate } from '@/lib/display-date';
import { wf } from '@/lib/workflow-api';
import { CASE_TYPE_LABELS } from '@/lib/workflow-types';

/** Việc duyệt của hồ sơ theo quy trình cấu hình. Không có việc thì không chiếm chỗ. */
export function WorkflowTasks({ query }: { query: string }) {
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { wf.cases({ view: 'tasks' }).then((result) => setItems(result.items)).catch((failure) => setError(failure.message)); }, []);
  const keyword = query.trim().toLocaleLowerCase('vi');
  const shown = items.filter((item) => `${item.title} ${item.project?.tenDuAn || ''} ${item.authorName || ''}`.toLocaleLowerCase('vi').includes(keyword));
  if (error) return <p role="alert" className="surface-card p-4 text-sm text-[#B42318]">Không tải được hồ sơ chờ duyệt: {error}</p>;
  if (!shown.length) return null;
  return (
    <section className="surface-card overflow-x-auto" aria-label="Hồ sơ gói thầu chờ bạn duyệt">
      <h2 className="border-b px-4 py-3 text-base font-semibold">Hồ sơ gói thầu chờ bạn duyệt ({shown.length})</h2>
      <table className="w-full min-w-[640px] text-sm"><tbody>{shown.map((item) => <tr key={item.taskId}><td className="px-4 py-2.5"><Link className="font-semibold text-primary-800 hover:underline" href={caseHref(item)}>{item.title}</Link><span className="block text-xs text-[#667085]">{CASE_TYPE_LABELS[item.caseType] || 'Loại riêng'} · {item.authorName}</span></td><td className="px-4 py-2.5">{item.project?.tenDuAn || '—'}</td><td className="px-4 py-2.5"><span className="status-pending">{item.taskKind === 'REVIEW' ? 'Chờ thẩm định' : 'Chờ duyệt cuối'}</span></td><td className="whitespace-nowrap px-4 py-2.5">{displayDate(item.sentAt, 'dd/MM/yyyy HH:mm')}</td></tr>)}</tbody></table>
    </section>
  );
}
