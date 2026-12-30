'use client';

import { displayDate } from '@/lib/display-date';

import { useEffect, useState, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { useSearchParams } from 'next/navigation';
import { getCompletedPaymentContracts } from '@/lib/workflow-template-api';
import { WorkflowArrowStepper } from '@/components/WorkflowDocumentUI';

const PACKAGE_TYPE_LABELS: Record<string, string> = {
  GOI_THAU_TU_VAN: 'Gói thầu tư vấn',
  GOI_THAU_PHI_TU_VAN: 'Gói thầu phi tư vấn',
  GOI_THAU_TRIEN_KHAI: 'Gói thầu triển khai',
};

const PACKAGE_TYPE_COLORS: Record<string, string> = {
  GOI_THAU_TU_VAN: 'bg-slate-100 text-slate-700',
  GOI_THAU_PHI_TU_VAN: 'bg-slate-100 text-slate-700',
  GOI_THAU_TRIEN_KHAI: 'bg-slate-100 text-slate-700',
};

const STEP_STATUS_COLORS: Record<string, string> = {
  NOT_STARTED: 'bg-gray-100 text-gray-600',
  IN_PROGRESS: 'bg-yellow-100 text-yellow-700',
  COMPLETED: 'bg-green-100 text-green-700',
};

function getContractSummary(contract: any) {
  const contractStep =
    contract.steps?.find((step: any) => step.stepKey === 'hop_dong') ||
    contract.steps?.[0];
  const data = contractStep?.data || {};

  return {
    soHopDong:
      data.SoHopDong ||
      data.MaSoHD ||
      data.MaSoHopDong ||
      contract.soHopDong ||
      contract.maSoHD ||
      '',
    tenGoiThau: data.TenGoiThau || contract.tenGoiThau || '',
    tenNhaThau:
      data.TenNhaThau ||
      data.NhaThau ||
      contract.tenNhaThau ||
      contract.contractor?.name ||
      '',
    tenDuAn:
      data.TenDuAn ||
      contract.project?.tenDuAn ||
      contract.qdKhlcnt?.data?.tenDuAn ||
      contract.qdKhlcnt?.data?.TenDuAn ||
      '',
  };
}

function ThanhToanPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>(searchParams.get('project') || '');
  const [payments, setPayments] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [contractSearch, setContractSearch] = useState('');
  const [contractsLoading, setContractsLoading] = useState(false);

  const loadPayments = async () => {
    setLoading(true);
    try {
      const data = await api.getAllPayments(selectedProject || undefined);
      setPayments(data);
      const projectList = await api.getProjects();
      setProjects(projectList.projects || []);
    } catch (err: any) { toast.error(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    loadPayments();
  }, [selectedProject]);

  const handleSearch = async () => {
    if (!search.trim()) { loadPayments(); return; }
    try {
      const data = await api.searchPayments(search, selectedProject || undefined);
      setPayments(data);
    } catch (err: any) { toast.error(err.message); }
  };

  useEffect(() => {
    if (!showCreate) return;

    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setContractsLoading(true);
      try {
        const data = await getCompletedPaymentContracts(
          contractSearch,
          selectedProject || undefined,
        );
        if (!cancelled) setContracts(data);
      } catch (err: any) {
        if (!cancelled) {
          setContracts([]);
          toast.error(err.message);
        }
      } finally {
        if (!cancelled) setContractsLoading(false);
      }
    }, contractSearch ? 300 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [contractSearch, selectedProject, showCreate]);

  const openCreateDialog = () => {
    setContractSearch('');
    setContracts([]);
    setShowCreate(true);
  };

  const handleCreate = async (contractorSelectionId: string) => {
    setCreating(true);
    try {
      const payment = await api.createPayment(contractorSelectionId, selectedProject || undefined);
      toast.success('Đã tạo hồ sơ thanh toán');
      setShowCreate(false);
      router.push(`/dashboard/thanh-toan/${payment.id}`);
    } catch (err: any) { toast.error(err.message); }
    finally { setCreating(false); }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-heading font-bold text-gray-900">Thanh toán</h1>
          <p className="text-sm text-gray-500 mt-1">Quản lý quy trình thanh toán hợp đồng</p>
        </div>
        <button onClick={openCreateDialog}
          className="px-4 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-medium text-sm">
          + Tạo hồ sơ thanh toán
        </button>
      </div>

      {/* Project Selector */}
      <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
        <label className="block text-sm font-medium text-slate-900 mb-2">Chọn dự án</label>
        <select
          className="w-full max-w-xl bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-primary-700 outline-none"
          value={selectedProject}
          onChange={e => setSelectedProject(e.target.value)}
        >
          <option value="">— Tất cả dự án —</option>
          {projects.map((p: any) => (
            <option key={p.id} value={p.id}>{p.tenDuAn}</option>
          ))}
        </select>
      </div>

      {/* Search */}
      <div className="flex gap-3">
        <input
          type="text"
          className="flex-1 border border-gray-300 rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
          placeholder="Tìm theo số hợp đồng..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && handleSearch()}
        />
        <button onClick={handleSearch}
          className="px-4 py-2.5 bg-gray-600 text-white rounded-lg hover:bg-gray-700 text-sm">
          🔍 Tìm
        </button>
      </div>

      {/* Payment list */}
      {payments.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border">
          <p className="text-gray-400 text-base mb-2">Chưa có hồ sơ thanh toán nào</p>
          <p className="text-sm text-gray-400">Hoàn thành hợp đồng trong LCNT để tạo hồ sơ thanh toán.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {payments.map(payment => {
            const completedSteps = payment.steps.filter((s: any) => s.status === 'COMPLETED').length;
            const totalSteps = payment.steps.length;
            const progress = totalSteps > 0 ? (completedSteps / totalSteps) * 100 : 0;
            const tenGoiThau = payment.contractorSelection?.tenGoiThau || 'N/A';

            return (
              <Link key={payment.id} href={`/dashboard/thanh-toan/${payment.id}`}>
                <motion.div
                  whileHover={{ scale: 1.005 }}
                  className="bg-white rounded-xl border shadow-sm p-5 hover:shadow-md transition-shadow cursor-pointer"
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <h3 className="text-base font-semibold text-gray-900 truncate">{tenGoiThau}</h3>
                        <span className={'inline-flex items-center px-2 py-0.5 rounded text-sm font-medium ' + (PACKAGE_TYPE_COLORS[payment.contractPackageType] || '')}>
                          {PACKAGE_TYPE_LABELS[payment.contractPackageType] || payment.contractPackageType}
                        </span>
                      </div>
                      {(payment.soHopDong || payment.maSoHD) && (
                        <p className="text-sm text-gray-500">
                          Số HĐ: {payment.soHopDong || payment.maSoHD}
                        </p>
                      )}
                      <div className="flex items-center gap-4 mt-2 text-sm text-gray-400">
                        <span>Tạo: {displayDate(payment.createdAt, 'dd/MM/yyyy')}</span>
                        {payment.creator && <span>Bởi: {payment.creator.name}</span>}
                        <span>{completedSteps}/{totalSteps} bước</span>
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-4">
                      <span className="text-heading font-bold text-primary-600">{Math.round(progress)}%</span>
                      <p className="text-sm text-gray-400">Tiến độ</p>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-3 w-full bg-gray-200 rounded-full h-2">
                    <div className="bg-slate-700 h-2 rounded-full transition-all" style={{ width: progress + '%' }} />
                  </div>

                  <div className="mt-3">
                    <WorkflowArrowStepper
                      title=""
                      stages={payment.steps.map((step: any) => ({
                        label: step.title,
                        number: step.stepOrder,
                        status: step.status === 'COMPLETED' ? 'completed' : step.status === 'IN_PROGRESS' ? 'active' : 'pending',
                        meta: step.status === 'COMPLETED' ? 'Hoàn thành' : step.status === 'IN_PROGRESS' ? 'Đang thực hiện' : 'Chưa bắt đầu',
                      }))}
                    />
                  </div>
                </motion.div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Create dialog */}
      <AnimatePresence>
        {showCreate && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-lg mx-4 p-6"
            >
              <h3 className="text-base font-semibold mb-2">Tạo hồ sơ thanh toán</h3>
              <p className="text-sm text-gray-500 mb-4">
                Tìm theo số hợp đồng và chọn hợp đồng đã hoàn thành.
              </p>

              <div className="relative mb-4">
                <span className="pointer-events-none absolute left-3 top-2.5 text-gray-400">
                  🔍
                </span>
                <input
                  type="search"
                  className="w-full rounded-lg border border-gray-300 py-2.5 pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="Nhập số hợp đồng, ví dụ: 12/2026/HĐ..."
                  value={contractSearch}
                  onChange={(event) => setContractSearch(event.target.value)}
                  autoFocus
                />
              </div>

              {contractsLoading ? (
                <div className="flex items-center justify-center py-8">
                  <div className="h-7 w-7 animate-spin rounded-full border-b-2 border-primary-600" />
                </div>
              ) : contracts.length === 0 ? (
                <div className="text-center py-8">
                  <p className="text-gray-400">
                    {contractSearch
                      ? 'Không tìm thấy hợp đồng phù hợp.'
                      : 'Chưa có hợp đồng nào đã hoàn thành.'}
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    Hãy hoàn thành bước hợp đồng và chọn loại gói thầu trong LCNT.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {contracts.map((contract: any) => {
                    const hasPayment = contract.payments && contract.payments.length > 0;
                    const summary = getContractSummary(contract);

                    return (
                      <button key={contract.id} type="button"
                        disabled={hasPayment || creating}
                        aria-label={`${hasPayment ? 'Đã tạo thanh toán cho' : 'Chọn'} hợp đồng ${summary.soHopDong || 'chưa có số'}, ${summary.tenGoiThau || 'chưa có tên gói thầu'}`}
                        className={'block w-full border rounded-lg p-3 text-left ' + (hasPayment ? 'bg-gray-50 border-gray-200' : 'hover:bg-slate-50 border-gray-200 hover:border-slate-300')}
                        onClick={() => handleCreate(contract.id)}
                      >
                        <div className="flex items-center justify-between">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-sm text-gray-900">
                              {summary.soHopDong || 'Chưa có số hợp đồng'}
                            </p>
                            <p className="mt-0.5 truncate text-sm text-gray-700">
                              {summary.tenGoiThau || 'Chưa có tên gói thầu'}
                            </p>
                            <p className="mt-0.5 truncate text-sm text-gray-500">
                              Nhà thầu: {summary.tenNhaThau || 'Chưa cập nhật'}
                            </p>
                            <p className="mt-0.5 truncate text-sm text-gray-500">
                              Dự án: {summary.tenDuAn || 'Chưa cập nhật'}
                            </p>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <span className={'inline-flex items-center px-1.5 py-0.5 rounded text-sm font-medium ' + (PACKAGE_TYPE_COLORS[contract.contractPackageType] || '')}>
                                {PACKAGE_TYPE_LABELS[contract.contractPackageType] || ''}
                              </span>
                            </div>
                          </div>
                          {hasPayment ? (
                            <span className="text-sm text-gray-400 shrink-0 ml-2">Đã tạo TT</span>
                          ) : (
                            <span className="text-sm text-primary-600 font-medium shrink-0 ml-2">
                              {creating ? '⏳...' : '➕ Chọn'}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-end mt-4">
                <button onClick={() => setShowCreate(false)}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200">
                  Đóng
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function ThanhToanPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-green-500 border-t-transparent rounded-full" /></div>}>
      <ThanhToanPageInner />
    </Suspense>
  );
}
