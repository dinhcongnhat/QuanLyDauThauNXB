import { useEffect, useMemo, useRef } from 'react';

const QUESTION = 'Bạn có thông tin vừa nhập chưa lưu. Rời đi và bỏ các thông tin này?';

/**
 * Theo dõi việc người dùng gõ vào các ô của biểu mẫu (phần tử có `data-fill`) để
 * không mất chữ đã nhập: hỏi lại khi rời trang, và cho trang biết lúc nào cần tự lưu.
 */
export function useUnsavedInput() {
  const dirty = useRef(false);
  useEffect(() => {
    const mark = (event: Event) => {
      if ((event.target as HTMLElement).closest?.('[data-fill]')) dirty.current = true;
    };
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    const guard = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!dirty.current || !link || link.target === '_blank' || link.hasAttribute('download')) return;
      if (window.confirm(QUESTION)) dirty.current = false;
      else { event.preventDefault(); event.stopPropagation(); }
    };
    document.addEventListener('input', mark, true);
    document.addEventListener('click', guard, true);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('input', mark, true);
      document.removeEventListener('click', guard, true);
      window.removeEventListener('beforeunload', warn);
    };
  }, []);
  return useMemo(() => ({
    get dirty() { return dirty.current; },
    clear: () => { dirty.current = false; },
    /** Trả về true nếu được rời đi. */
    leave: () => {
      if (dirty.current && !window.confirm(QUESTION)) return false;
      dirty.current = false;
      return true;
    },
  }), []);
}
