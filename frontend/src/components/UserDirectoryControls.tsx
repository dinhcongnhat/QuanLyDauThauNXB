'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { User } from '@/lib/types';

export function useUserDirectory() {
  const [users, setUsers] = useState<User[]>([]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.getUsers(page, 25, query);
        if (cancelled) return;
        const lastPage = Math.max(1, result.pagination.totalPages);
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setUsers(result.users);
        setTotal(result.pagination.total);
      } catch {
        if (!cancelled) setError('Không thể tải danh sách người dùng.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query ? 230 : 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [page, query, revision]);

  return { users, page, total, loading, error, query, setPage, refresh, search(value: string) {
    setQuery(value);
    setPage(1);
  } };
}

export function UserDirectoryControls({ directory }: { directory: ReturnType<typeof useUserDirectory> }) {
  const { page, total, loading, error, query, setPage, refresh, search } = directory;
  const pages = Math.max(1, Math.ceil(total / 25));
  return (
    <div className="space-y-2 border-b p-3">
      <input type="search" className="w-full rounded-md border px-3 py-2" aria-label="Tìm người dùng"
        placeholder="Tìm theo tên, email, phòng ban, chức vụ" value={query} onChange={e => search(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <span role="status">{loading ? 'Đang tải…' : `${total} người dùng · Trang ${page}/${pages}`}</span>
        <button type="button" className="btn-secondary" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
        <button type="button" className="btn-secondary" disabled={loading || page >= pages} onClick={() => setPage(page + 1)}>Sau</button>
      </div>
      {error && <p role="alert">{error} <button type="button" onClick={refresh} className="underline">Thử lại</button></p>}
    </div>
  );
}
