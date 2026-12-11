'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { OnlyOfficeFilePreview } from './OnlyOfficeFilePreview';

type Source = 'lcnt' | 'payment' | 'bid';

const types: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const fileUrl = {
  lcnt: api.getLCNTFileUrl,
  payment: api.getPaymentFileUrl,
  bid: api.getBidFileUrl,
};

export function AttachmentPreview({ path, source, onClose }: {
  path: string;
  source: Source;
  onClose: () => void;
}) {
  const extension = path.split('.').at(-1)?.toLowerCase() || '';
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(extension)) {
    return <OnlyOfficeFilePreview objectPath={path} isPayment={source === 'payment'} isBid={source === 'bid'} onClose={onClose} />;
  }
  return <InlineAttachment key={path} path={path} source={source} mime={types[extension]} onClose={onClose} />;
}

function InlineAttachment({ path, source, mime, onClose }: {
  path: string;
  source: Source;
  mime?: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loadingDownload, setLoadingDownload] = useState(false);
  const title = path.split('/').at(-1) || 'Tài liệu';

  useEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  useEffect(() => {
    if (!mime) return;
    const controller = new AbortController();
    let objectUrl = '';
    async function load() {
      try {
        const signed = await fileUrl[source](path);
        if (controller.signal.aborted) return;
        const response = await fetch(signed.url, { signal: controller.signal });
        if (!response.ok) throw new Error('Không thể đọc tệp');
        const bytes = await response.arrayBuffer();
        if (controller.signal.aborted) return;
        if (!bytes.byteLength || /json|text\/html/.test(response.headers.get('content-type') || '')) {
          throw new Error('Nội dung tệp không hợp lệ');
        }
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setUrl(objectUrl);
      } catch {
        if (!controller.signal.aborted) setError('Không thể mở tệp. Tệp có thể đã bị xóa hoặc bạn không có quyền xem.');
      }
    }
    void load();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mime, path, source]);

  async function download() {
    setLoadingDownload(true);
    try {
      const signed = url || (await fileUrl[source](path)).url;
      const link = document.createElement('a');
      link.href = signed;
      link.download = title;
      link.click();
    } catch {
      setError('Không thể tải tệp.');
    } finally {
      setLoadingDownload(false);
    }
  }

  return (
    <dialog ref={dialog} aria-label="Xem trước tài liệu" onCancel={onClose} className="m-auto h-[90dvh] w-[96vw] max-w-screen-xl rounded-lg bg-white p-0 backdrop:bg-black/50">
      <div className="flex h-full flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
          <h2 className="min-w-0 break-all">{title}</h2>
          <div className="flex gap-2">
            <button className="btn-secondary" type="button" disabled={loadingDownload} onClick={download}>Tải xuống</button>
            <button className="btn-secondary" type="button" onClick={onClose}>Đóng</button>
          </div>
        </header>
        {error ? <p className="p-4" role="alert">{error}</p>
          : !mime ? <p className="p-4">Định dạng này chưa hỗ trợ xem trước.</p>
          : !url ? <p className="p-4" role="status">Đang mở tài liệu…</p>
          : mime === 'application/pdf' ? <iframe className="w-full flex-1" src={url} title={title} />
          : <img className="min-h-0 flex-1 object-contain" src={url} alt={title} />}
      </div>
    </dialog>
  );
}
