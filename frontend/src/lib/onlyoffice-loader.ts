'use client';

type DocsApi = {
  DocEditor: (new (containerId: string, config: Record<string, unknown>) => {
    destroyEditor: () => void;
  }) & { warmUp?: (placeholderId: string) => void };
};

declare global {
  interface Window {
    DocsAPI?: DocsApi;
  }
}

const pendingLoads = new Map<string, Promise<DocsApi>>();
/** Nơi đặt OnlyOffice theo cấu hình triển khai; dùng để nạp trước khi biết sẽ mở tệp nào. */
const OFFICE_URL = process.env.NEXT_PUBLIC_ONLYOFFICE_URL || '/onlyoffice';
const WARMED = 'onlyoffice-da-nap';
let loadedFrom = '';

export async function loadOnlyOfficeApi(
  baseUrl: string,
  timeoutMs = 20_000,
): Promise<DocsApi> {
  const source = new URL(
    `${baseUrl.replace(/\/+$/, '')}/web-apps/apps/api/documents/api.js`,
    document.baseURI,
  ).href;
  if (loadedFrom === source && typeof window.DocsAPI?.DocEditor === 'function') return window.DocsAPI;
  const pending = pendingLoads.get(source);
  if (pending) return pending;

  const script = document.createElement('script');
  script.src = source;
  script.async = true;

  const load = new Promise<DocsApi>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
    };
    const fail = (message: string) => {
      cleanup();
      script.remove();
      reject(new Error(message));
    };
    const onLoad = () => {
      if (typeof window.DocsAPI?.DocEditor !== 'function') {
        fail('OnlyOffice không thể khởi động');
        return;
      }
      cleanup();
      loadedFrom = source;
      resolve(window.DocsAPI);
    };
    const onError = () => fail('Không thể kết nối máy chủ OnlyOffice');
    const timer = window.setTimeout(() => fail('OnlyOffice phản hồi quá chậm'), timeoutMs);

    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    document.head.appendChild(script);
  }).finally(() => pendingLoads.delete(source));

  pendingLoads.set(source, load);
  return load;
}

/** Bắt đầu tải OnlyOffice song song với việc hỏi cấu hình tệp. Lỗi ở đây bỏ qua vì lúc mở tệp sẽ báo rõ. */
export const prefetchOnlyOffice = () => { void loadOnlyOfficeApi(OFFICE_URL).catch(() => undefined); };

/**
 * Nạp sẵn bộ xem tài liệu vào bộ nhớ đệm của trình duyệt, mỗi phiên một lần, khi trang đã rảnh.
 * Không mở tài liệu nào và không gửi dữ liệu gì. Trả về hàm hủy.
 */
export function warmOnlyOffice(): () => void {
  let frame: HTMLElement | null = null;
  let stopped = false;
  const saver = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  try { if (saver || sessionStorage.getItem(WARMED)) return () => undefined; } catch { return () => undefined; }
  const timer = window.setTimeout(async () => {
    try {
      const { DocEditor } = await loadOnlyOfficeApi(OFFICE_URL);
      if (stopped || !DocEditor.warmUp) return;
      frame = document.createElement('div');
      frame.hidden = true;
      const placeholder = document.createElement('div');
      placeholder.id = 'onlyoffice-nap-san';
      frame.appendChild(placeholder);
      document.body.appendChild(frame);
      DocEditor.warmUp(placeholder.id);
      sessionStorage.setItem(WARMED, '1');
    } catch { /* Không nạp sẵn được thì tệp vẫn mở bình thường, chỉ chậm hơn. */ }
  }, 2_500);
  return () => { stopped = true; window.clearTimeout(timer); frame?.remove(); };
}
