'use client';

import { AlertCircle, Eye, FileText, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { LiveDocument, LivePreview } from './LivePreview';
import { PdfCanvasViewer } from './PdfCanvasViewer';

export interface WorkflowDocxPreviewDocument {
  id: string;
  label: string;
  type?: string;
  data?: Record<string, any>;
  loadPreview?: () => Promise<Blob>;
  /** Bản xem nhanh có tô chỗ đang nhập. Có `type` thì không cần khai. */
  loadLive?: () => Promise<LiveDocument>;
  /** Nhắc phần chỉ thấy ở bản in, ví dụ phụ lục được ghép. */
  note?: string;
  /** Dữ liệu dùng để tạo preview; đồng thời là khóa làm mới sau debounce. */
  previewData?: Record<string, any>;
}

export function WorkflowDocxPreview({
  documents,
  debounceMs = 550,
  activeDocumentId,
  labelOf,
}: {
  documents: WorkflowDocxPreviewDocument[];
  debounceMs?: number;
  activeDocumentId?: string;
  labelOf?: (key: string) => string | undefined;
}) {
  const [mode, setMode] = useState<'live' | 'print'>('live');
  const [selectedId, setSelectedId] = useState(documents[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const lastActiveDocumentId = useRef<string | undefined>(undefined);
  const selectedRef = useRef<WorkflowDocxPreviewDocument | undefined>(undefined);

  useEffect(() => {
    if (!documents.some((document) => document.id === selectedId)) {
      setSelectedId(documents[0]?.id || '');
    }
  }, [documents, selectedId]);

  useEffect(() => {
    if (activeDocumentId === lastActiveDocumentId.current) return;
    lastActiveDocumentId.current = activeDocumentId;
    if (
      activeDocumentId
      && documents.some((document) => document.id === activeDocumentId)
    ) {
      setSelectedId(activeDocumentId);
    }
  }, [activeDocumentId, documents]);

  const selected = useMemo(
    () =>
      documents.find((document) => document.id === selectedId) ||
      documents[0],
    [documents, selectedId],
  );
  selectedRef.current = selected;
  const previewDataKey = useMemo(
    () => JSON.stringify(selected?.previewData ?? selected?.data ?? null),
    [selected?.previewData, selected?.data],
  );

  const loadLive = selected?.loadLive ?? (selected?.type ? () => api.previewDocumentLive(selected.type!, selected.data || {}) : undefined);
  const live = mode === 'live' && !!loadLive;

  useEffect(() => {
    if (live || !selectedRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const current = selectedRef.current;
      if (!current) return;
      setLoading(true);
      setError('');
      try {
        const blob = current.loadPreview
          ? await current.loadPreview()
          : await api.previewDocumentPdf(
              current.type || '',
              current.data || {},
            );
        const nextUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        setPreviewUrl(nextUrl);
      } catch (reason) {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'Không thể tạo bản xem trước từ file Word',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, debounceMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selected?.id, previewDataKey, debounceMs, reloadKey, live]);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  if (!selected) return null;

  return (
    <aside className="self-start xl:sticky xl:top-3 xl:h-[calc(100dvh-1.5rem)]">
      <div className="flex h-[min(76vh,760px)] min-h-[560px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm xl:h-full xl:min-h-0">
        <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-primary-600" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Xem trước văn bản
                </h3>
              </div>
            </div>
            {loadLive && (
              <div role="group" aria-label="Cách xem" className="ml-auto flex rounded-lg bg-slate-100 p-0.5 text-sm font-semibold">
                {([['live', 'Xem khi gõ'], ['print', 'Bản in']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={`rounded-md px-3 py-1 ${mode === value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{label}</button>
                ))}
              </div>
            )}
            {!live && <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800"
              title="Tạo lại bản xem trước"
            >
              <RefreshCw className="h-4 w-4" />
            </button>}
          </div>

          {documents.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {documents.map((document) => (
                <button
                  key={document.id}
                  type="button"
                  onClick={() => setSelectedId(document.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${
                    document.id === selected.id
                      ? 'bg-primary-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {document.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {live ? (
          <div className="min-h-0 flex-1"><LivePreview key={selected.id} load={loadLive!} dataKey={previewDataKey} labelOf={labelOf} note={selected.note} /></div>
        ) : <div className="relative min-h-0 flex-1 overflow-hidden">
          {previewUrl && (
            <PdfCanvasViewer
              key={previewUrl}
              url={previewUrl}
              title={`Xem trước ${selected.label}`}
              className="min-h-[480px] xl:min-h-0"
            />
          )}

          {loading && (
            <div className="absolute inset-x-0 top-0 flex items-center justify-center gap-2 border-b border-slate-100 bg-slate-50/95 px-4 py-2 text-sm font-medium text-slate-700">
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang điền dữ liệu vào file Word…
            </div>
          )}

          {error && (
            <div className="m-4 rounded-xl border border-red-200 bg-white p-4 text-sm text-red-700 shadow-sm">
              <div className="flex gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Chưa thể xem trước DOCX</p>
                  <p className="mt-1 text-sm leading-5">{error}</p>
                </div>
              </div>
            </div>
          )}

          {!loading && !error && !previewUrl && (
            <div className="flex h-full min-h-[480px] flex-col items-center justify-center text-slate-400 xl:min-h-0">
              <FileText className="h-8 w-8" />
              <p className="mt-2 text-sm">Đang chuẩn bị mẫu Word…</p>
            </div>
          )}
        </div>}
      </div>
    </aside>
  );
}
