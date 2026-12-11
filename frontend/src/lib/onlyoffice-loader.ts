'use client';

type DocsApi = {
  DocEditor: new (containerId: string, config: Record<string, unknown>) => {
    destroyEditor: () => void;
  };
};

declare global {
  interface Window {
    DocsAPI?: DocsApi;
  }
}

const pendingLoads = new Map<string, Promise<DocsApi>>();

export async function loadOnlyOfficeApi(
  baseUrl: string,
  timeoutMs = 20_000,
): Promise<DocsApi> {
  if (typeof window.DocsAPI?.DocEditor === 'function') return window.DocsAPI;

  const source = new URL(
    `${baseUrl.replace(/\/+$/, '')}/web-apps/apps/api/documents/api.js`,
    document.baseURI,
  ).href;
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
