'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { loadOnlyOfficeApi, prefetchOnlyOffice } from './onlyoffice-loader';

type OfficeConfig = {
  onlyofficeUrl: string;
  editorConfig: Record<string, unknown>;
};

export function useOnlyOfficeEditor(loadConfig: () => Promise<OfficeConfig>) {
  const container = useRef<HTMLDivElement>(null);
  const containerId = useId();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const host = container.current;
    if (!host) return;

    let active = true;
    let editor: { destroyEditor: () => void } | undefined;
    const destroy = () => {
      try {
        editor?.destroyEditor();
      } catch {
        // The frame may already have been removed by OnlyOffice.
      }
      editor = undefined;
      host.replaceChildren();
    };
    const clearTimers = () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(deadline);
    };
    const ready = () => {
      if (!active) return;
      clearTimers();
      setLoading(false);
      setSlow(false);
    };
    const fail = (message: string) => {
      if (!active) return;
      active = false;
      clearTimers();
      destroy();
      setLoading(false);
      setSlow(false);
      setError(message);
    };

    setLoading(true);
    setSlow(false);
    setError('');
    const slowTimer = window.setTimeout(() => setSlow(true), 8_000);
    const deadline = window.setTimeout(() => fail('OnlyOffice mất quá nhiều thời gian để mở tài liệu'), 40_000);

    const initialize = async () => {
      try {
        prefetchOnlyOffice();
        const { onlyofficeUrl, editorConfig } = await loadConfig();
        if (!active) return;
        const { DocEditor } = await loadOnlyOfficeApi(onlyofficeUrl);
        if (!active) return;

        // OnlyOffice replaces this placeholder with its iframe. React owns the outer div.
        const placeholder = document.createElement('div');
        placeholder.id = containerId;
        host.appendChild(placeholder);
        editor = new DocEditor(containerId, {
          ...editorConfig,
          height: '100%',
          width: '100%',
          events: {
            onDocumentReady: ready,
            onUserActionRequired: ready,
            onError: (event: { data?: { errorDescription?: string; message?: string } }) =>
              fail(event?.data?.errorDescription || event?.data?.message || 'OnlyOffice gặp lỗi khi mở tài liệu'),
          },
        });
        if (!active) destroy();
      } catch (cause) {
        fail(cause instanceof Error ? cause.message : 'Không thể mở OnlyOffice');
      }
    };
    void initialize();

    return () => {
      active = false;
      clearTimers();
      destroy();
    };
  }, [attempt, containerId, loadConfig]);

  return { container, loading, slow, error, retry: () => setAttempt(value => value + 1) };
}
