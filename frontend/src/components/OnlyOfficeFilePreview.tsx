'use client';

import { useCallback, useState } from 'react';
import { api } from '@/lib/api';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { useOnlyOfficeEditor } from '@/lib/use-onlyoffice-editor';

interface Props {
  objectPath?: string;
  attachmentId?: string;
  isPayment?: boolean;
  isBid?: boolean;
  onClose: () => void;
}

export function OnlyOfficeFilePreview({ objectPath, attachmentId, isPayment, isBid, onClose }: Props) {
  const loadConfig = useCallback(() => {
    if (attachmentId) return api.getChatOnlyofficeConfig(attachmentId);
    if (isBid) return api.getBidOnlyofficeConfig(objectPath || '');
    if (isPayment) return api.getPaymentOnlyofficeConfig(objectPath || '');
    return api.getLCNTOnlyofficeConfig(objectPath || '');
  }, [attachmentId, isPayment, isBid, objectPath]);
  const { container, loading, slow, error, retry } = useOnlyOfficeEditor(loadConfig);
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      const getFileUrl = isBid ? api.getBidFileUrl : isPayment ? api.getPaymentFileUrl : api.getLCNTFileUrl;
      const { url, fileName } = attachmentId
        ? await api.getChatAttachmentUrl(attachmentId)
        : await getFileUrl(objectPath || '');
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName || objectPath?.split('/').at(-1) || '';
      link.click();
    } catch {
      toast.error('Không thể tải tệp xuống');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <motion.div role="dialog" aria-label="Xem trước tài liệu" aria-modal="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 flex items-center justify-center z-[60]">
      <div className="bg-white rounded-2xl shadow-xl w-[95vw] h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b shrink-0">
          <h3 className="text-base font-semibold">Xem trước tài liệu</h3>
          <button type="button" autoFocus aria-label="Đóng" onClick={onClose} className="text-gray-400 hover:text-gray-600 text-heading leading-none">&times;</button>
        </div>
        <div className="flex-1 relative">
          {loading && !error && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gray-50">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
              <p className="mt-4 text-sm font-medium text-slate-700" role="status">Đang mở tài liệu…</p>
              {slow && (
                <div className="mt-3 text-center">
                  <p className="mb-3 text-sm text-amber-700">OnlyOffice đang phản hồi chậm.</p>
                  <button type="button" className="btn-secondary" disabled={downloading} onClick={download}>Tải xuống</button>
                </div>
              )}
            </div>
          )}
          {error && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gray-50 p-4 text-center">
              <p className="text-red-600" role="alert">{error}</p>
              <div className="mt-4 flex gap-2">
                <button type="button" className="btn-primary" onClick={retry}>Thử lại</button>
                <button type="button" className="btn-secondary" disabled={downloading} onClick={download}>Tải xuống</button>
              </div>
            </div>
          )}
          <div ref={container} className="w-full h-full" />
        </div>
      </div>
    </motion.div>
  );
}
