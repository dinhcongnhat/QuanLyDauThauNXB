'use client';

import Link from 'next/link';
import { useAuthStore } from '@/lib/store';

const sections = [
  { title: 'Thầu sách', href: '/dashboard/mua-sam/sach/khlcnt', permission: 'feature:book-procurement' },
  { title: 'Thầu thiết bị', href: '/dashboard/mua-sam/thiet-bi/khlcnt', permission: 'feature:equipment-procurement' },
] as const;

export default function KHLCNTListPage() {
  const { user } = useAuthStore();
  const available = sections.filter(section => user?.role === 'ADMIN'
    || user?.permissions?.includes(section.permission)
    || (!user?.permissions?.length && user?.isInvestor));

  return (
    <div className="space-y-4">
      <h1 className="text-heading font-semibold">Kế hoạch lựa chọn nhà thầu</h1>
      <div className="flex flex-wrap gap-3">
        {available.map(section => <Link key={section.href} href={section.href} className="btn-secondary">{section.title}</Link>)}
      </div>
    </div>
  );
}
