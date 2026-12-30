'use client';

import { displayDate } from '@/lib/display-date';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Document as Doc } from '@/lib/types';
import Link from 'next/link';
import toast from 'react-hot-toast';

export default function DatSachListPage() {
  const [approvedDuToan, setApprovedDuToan] = useState<Doc[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const all = await api.getDocumentsByType(
          ['QD_DUTOAN'],
          undefined,
          1,
          100,
          'THAU_SACH',
        );
        const docsList = Array.isArray(all) ? all : ((all as any)?.documents || []);
        setApprovedDuToan(docsList.filter((d: any) => d.status === 'APPROVED'));
      } catch (err: any) { toast.error(err.message); }
      finally { setLoading(false); }
    })();
  }, []);

  const filteredDocs = approvedDuToan.filter(doc => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return [doc.data?.soQuyetDinh, doc.data?.tenChuDauTu, doc.data?.tenDuAn, doc.creator?.name]
      .filter(Boolean).some(f => String(f).toLowerCase().includes(q));
  });

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="animate-spin h-8 w-8 border-4 border-primary-500 border-t-transparent rounded-full" />
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-heading font-bold text-gray-900">Thầu sách (dự án cũ)</h1>
        <p className="text-gray-500 mt-1">Luồng này đã ngừng nhận dự án mới. Các quyết định dự toán cũ vẫn tra cứu được ở đây.</p>
      </div>

      {approvedDuToan.length === 0 ? (
        <div className="bg-white rounded-xl p-8 text-center text-gray-400 border">
          Chưa có Quyết định dự toán nào được phê duyệt.
          <br />Vui lòng phê duyệt dự toán trước.
        </div>
      ) : (
        <>
          <div className="relative">
            <input type="text" placeholder="Tìm kiếm..."
              className="w-full px-4 py-2.5 pl-10 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-200"
              value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
            <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>

          <div className="grid gap-4">
            {filteredDocs.length === 0 ? (
              <div className="bg-white rounded-xl p-8 text-center text-gray-400 border">Không tìm thấy kết quả</div>
            ) : filteredDocs.map(doc => (
              <div key={doc.id} className="bg-white rounded-xl p-5 shadow-sm border hover:border-primary-300 transition-all">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium px-2 py-1 rounded bg-slate-50 text-slate-700">
                      QĐ Dự toán
                    </span>
                    <span className="text-sm text-gray-400 ml-2">{doc.data?.soQuyetDinh}</span>
                    <h3 className="text-base font-semibold text-gray-900 mt-2">
                      {doc.data?.tenChuDauTu || doc.data?.tenDuAn || 'Tài liệu đặt sách'}
                    </h3>
                    <p className="text-sm text-gray-500 mt-1">
                      Giá trị: {doc.data?.giaTriDuToanDuyet?.toLocaleString('vi-VN')} đồng
                    </p>
                    <p className="text-sm text-gray-400 mt-1">
                      Người tạo: {doc.creator?.name} • {displayDate(doc.createdAt, 'dd/MM/yyyy')}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
