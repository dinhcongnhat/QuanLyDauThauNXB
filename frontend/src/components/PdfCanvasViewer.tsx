'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface PdfCanvasViewerProps {
  url: string;
  title?: string;
  className?: string;
}

export function PdfCanvasViewer({
  url,
  title = 'Xem trước PDF',
  className = '',
}: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rendering, setRendering] = useState(true);
  const [fallbackToIframe, setFallbackToIframe] = useState(false);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let pdfDoc: any = null;
    setRendering(true);
    setFallbackToIframe(false);

    async function render() {
      try {
        const [resp, pdfjs] = await Promise.all([
          fetch(url),
          import('pdfjs-dist/legacy/build/pdf.mjs'),
        ]);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        if (cancelled) return;

        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
          import.meta.url,
        ).toString();

        const task = pdfjs.getDocument({ data: bytes });
        pdfDoc = await task.promise;
        if (cancelled) {
          await pdfDoc.destroy();
          return;
        }

        const container = containerRef.current;
        if (!container) return;
        container.innerHTML = '';

        const containerWidth = Math.max(320, container.clientWidth - 24);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) break;
          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) break;

          const baseViewport = page.getViewport({ scale: 1 });
          const displayScale = Math.min(2, containerWidth / baseViewport.width);
          const renderViewport = page.getViewport({ scale: displayScale * dpr });

          const pageWrapper = document.createElement('div');
          pageWrapper.className = 'mx-auto mb-3 overflow-hidden rounded border border-slate-200 bg-white shadow-sm';
          pageWrapper.style.width = `${Math.round(baseViewport.width * displayScale)}px`;

          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          canvas.style.width = `${Math.round(baseViewport.width * displayScale)}px`;
          canvas.style.height = `${Math.round(baseViewport.height * displayScale)}px`;
          canvas.style.display = 'block';

          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          pageWrapper.appendChild(canvas);
          container.appendChild(pageWrapper);

          await page.render({
            canvas,
            canvasContext: ctx,
            viewport: renderViewport,
          }).promise;
        }
      } catch {
        if (!cancelled) {
          setFallbackToIframe(true);
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void render();

    return () => {
      cancelled = true;
      if (pdfDoc) {
        void pdfDoc.destroy().catch(() => {});
      }
    };
  }, [url]);

  if (fallbackToIframe) {
    return (
      <iframe
        src={url}
        title={title}
        style={{ colorScheme: 'light' }}
        className={`h-full w-full border-0 bg-white ${className}`}
      />
    );
  }

  return (
    <div
      className={`relative h-full w-full overflow-y-auto bg-slate-100 p-3 ${className}`}
      aria-label={title}
    >
      {rendering && (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          Đang kết xuất trang xem trước…
        </div>
      )}
      <div ref={containerRef} />
    </div>
  );
}
