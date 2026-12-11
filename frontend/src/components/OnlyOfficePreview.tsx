'use client';

import { useCallback } from 'react';
import { api } from '@/lib/api';
import { motion } from 'framer-motion';
import { useOnlyOfficeEditor } from '@/lib/use-onlyoffice-editor';

export type PreviewType = 'document' | 'gdn' | 'pcdi' | 'qd';

interface Props {
  documentId: string;
  onClose: () => void;
  type?: PreviewType;
}

function getDownloadHandler(type: PreviewType, documentId: string) {
  switch (type) {
    case 'gdn': return () => api.downloadGDNDatSach(documentId);
    case 'pcdi': return () => api.downloadPCDIDatSach(documentId);
    case 'qd': return () => api.downloadQDQuyetDinhDatSach(documentId);
    case 'document': return () => api.downloadDocument(documentId);
    default: return () => Promise.reject(new Error('Không hỗ trợ loại tài liệu này'));
  }
}

function getDownloadFilename(type: PreviewType, documentId: string) {
  const id = documentId.slice(0, 8);
  switch (type) {
    case 'gdn': return `GiayDeNghiIn_${id}.docx`;
    case 'pcdi': return `PhieuChiDinhCoSoIn_${id}.docx`;
    case 'qd': return `QuyetDinhDatSach_${id}.docx`;
    case 'document': return `TaiLieu_${id}.docx`;
    default: return `document_${id}.docx`;
  }
}

export function OnlyOfficePreview({ documentId, onClose, type = 'document' }: Props) {
  const loadConfig = useCallback(() => {
    switch (type) {
      case 'gdn': return api.getOnlyofficeConfigForGdn(documentId);
      case 'pcdi': return api.getOnlyofficeConfigForPcdi(documentId);
      case 'qd': return api.getOnlyofficeConfigForQD(documentId);
      default: return api.getOnlyofficeConfig(documentId);
    }
  }, [documentId, type]);
  const { container, loading, slow, error, retry } = useOnlyOfficeEditor(loadConfig);

  const handleDownload = async () => {
    try {
      const downloadFn = getDownloadHandler(type, documentId);
      const res = await downloadFn();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = getDownloadFilename(type, documentId);
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('[OnlyOfficePreview] download error', err);
    }
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label="Xem trước tài liệu"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60]"
    >
      <div className="bg-white rounded-2xl shadow-xl w-[95vw] h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b shrink-0">
          <div className="flex items-center gap-3">
            <h3 className="text-base font-semibold">Xem trước tài liệu</h3>
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-heading leading-none">&times;</button>
        </div>
        <div className="flex-1 relative">
          {loading && !error && (
            <div className="absolute inset-0 flex items-center justify-center bg-white z-10">
              <div className="text-center">
                <div className="animate-spin h-8 w-8 border-4 border-green-500 border-t-transparent rounded-full mx-auto mb-3" />
                <p className="text-gray-600 text-sm" role="status">Đang mở tài liệu Word…</p>
                {slow && (
                  <>
                    <p className="mt-2 text-sm text-amber-700">
                      Máy chủ soạn thảo đang phản hồi chậm.
                    </p>
                    <button
                      onClick={handleDownload}
                      className="mt-3 rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
                    >
                      📥 Tải DOCX ngay
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-white z-10">
              <div className="text-center max-w-md px-4">
                <div className="text-red-500 mb-2 text-heading">⚠️</div>
                <p className="text-red-600 font-medium mb-2">Không thể mở tài liệu trong trình duyệt</p>
                <p className="text-gray-600 text-sm mb-4 whitespace-pre-wrap" role="alert">{error}</p>
                <div className="flex gap-2 justify-center">
                  <button
                    onClick={handleDownload}
                    className="px-4 py-2 bg-slate-700 text-white rounded-lg text-sm hover:bg-slate-700"
                  >
                    📥 Tải DOCX
                  </button>
                  <button
                    onClick={retry}
                    className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
                  >
                    🔄 Thử lại
                  </button>
                  <button
                    onClick={onClose}
                    className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          )}
          <div ref={container} className="w-full h-full" />
        </div>
      </div>
    </motion.div>
  );
}
