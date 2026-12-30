'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AlertsTab } from '@/components/security-monitor/AlertsTab';
import { DataTab } from '@/components/security-monitor/DataTab';
import type { Overview } from '@/components/security-monitor/shared';
import { Loading, Tabs } from '@/components/workflow/ui';
import { request } from '@/lib/api';

type Tab = 'alerts' | 'data';

export default function SecurityMonitorPage() {
  const [tab, setTab] = useState<Tab>('alerts');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setOverview(await request<Overview>('/security-monitor/overview')); setError(''); } catch (failure: any) { setError(failure.message); } finally { setLoading(false); }
  }, []);
  const running = overview?.dlp.scan?.status === 'RUNNING';
  useEffect(() => { load(); }, [load, refresh]);
  // Tự làm mới khi trang đang được nhìn thấy: 2 giây lúc đang dò, 30 giây lúc thường.
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState !== 'visible') return; if (running) load(); else setRefresh((value) => value + 1); }, running ? 2000 : 30_000);
    return () => clearInterval(timer);
  }, [running, load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-heading font-bold">Giám sát an ninh</h1><p className="mt-1 text-sm text-[#667085]">Cảnh báo từ Wazuh và dữ liệu nhạy cảm do OpenDLP tìm thấy trong hồ sơ. Tự làm mới mỗi 30 giây.</p></div>
        <button type="button" className="btn-neutral" onClick={() => setRefresh(refresh + 1)}><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Tải lại</button>
      </div>
      <Tabs<Tab> value={tab} onChange={setTab} items={[['alerts', 'Cảnh báo', overview?.wazuh.day?.high], ['data', 'Dữ liệu nhạy cảm', overview?.dlp.open]]} />
      {error && <div role="alert" className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] p-3 text-sm text-[#B42318]">{error}</div>}
      {!overview ? !error && <Loading /> : tab === 'alerts' ? <AlertsTab overview={overview.wazuh} refresh={refresh} /> : <DataTab overview={overview.dlp} refresh={refresh} reload={load} />}
    </div>
  );
}
