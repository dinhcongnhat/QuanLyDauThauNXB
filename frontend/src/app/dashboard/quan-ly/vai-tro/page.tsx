'use client';

import { DynamicRolesPanel } from '@/components/admin/DynamicRolesPanel';
import { useAuthStore } from '@/lib/store';
import { Shield } from 'lucide-react';
import Link from 'next/link';

export default function DynamicRolesPage() {
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');

  if (!isAdmin) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-center">
          <Shield className="mx-auto mb-3 h-12 w-12 text-gray-300" />
          <p className="text-gray-500">Bạn không có quyền truy cập trang này</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-heading font-bold text-gray-900">Quản trị Vai trò động</h1>
          <p className="mt-1 text-gray-500">Tạo, chỉnh sửa quyền và bật/tắt hiệu lực các vai trò động</p>
        </div>
        <Link
          href="/dashboard/quan-ly/phan-quyen"
          className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          ← Phân quyền người dùng
        </Link>
      </div>
      <DynamicRolesPanel />
    </div>
  );
}
