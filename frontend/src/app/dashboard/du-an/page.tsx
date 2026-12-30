'use client';

import { RowActions } from '@/components/RowActions';

import { displayDate } from '@/lib/display-date';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import toast from 'react-hot-toast';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { useAuthStore } from '@/lib/store';
import { newKey, wf } from '@/lib/workflow-api';
import { FULL_HOME } from '@/lib/access';
import { OPEN_TYPES, PROCUREMENT, procurementLabel, SHORT_HOME, type ProcurementType } from '@/lib/procurement';
import type { Capabilities } from '@/lib/workflow-types';

export default function DuAnPage() {
  const router = useRouter();
  const { user: currentUser } = useAuthStore();
  const [projects, setProjects] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<string>('');
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ tenDuAn: '', procurementType: '' });
  const [creating, setCreating] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [summaryData, setSummaryData] = useState<any>({});
  const [loadingSummary, setLoadingSummary] = useState(false);
  // Member picker state
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<any[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [showMemberPicker, setShowMemberPicker] = useState(false);
  const [editingProject, setEditingProject] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ tenDuAn: '', status: 'IN_PROGRESS' });
  const [savingEdit, setSavingEdit] = useState(false);

  const loadProjects = async () => {
    setLoading(true);
    try {
      const [data, statsData] = await Promise.all([
        api.getProjects(),
        api.getProjectStats(),
      ]);
      setProjects(data.projects || []);
      setStats(statsData);
    } catch (err: any) { toast.error(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { loadProjects(); }, []);
  const [rights, setRights] = useState<Capabilities | null>(null);
  const [enabling, setEnabling] = useState(false);
  useEffect(() => { wf.capabilities().then(setRights).catch(() => setRights(null)); }, []);
  const allowed = (type: ProcurementType) => currentUser?.role === 'ADMIN' || Boolean(currentUser?.permissions?.includes(PROCUREMENT[type].feature));
  /** Lý do chưa chọn được một luồng, rỗng khi dùng được. */
  const closedReason = (type: ProcurementType) => (!allowed(type) ? 'Tài khoản của bạn chưa được mở luồng này.' : type === 'DUOI_100TR' && !rights?.short.ready ? 'Quản trị viên chưa bật luồng này.' : '');
  const enableShort = async () => {
    setEnabling(true);
    try { setRights(await wf.enableShortFlow()); toast.success('Đã bật luồng Gói thầu dưới 100 triệu'); } catch (err: any) { toast.error(err.message); } finally { setEnabling(false); }
  };

  // Load users when create dialog opens
  useEffect(() => {
    if ((showCreate || editingProject) && allUsers.length === 0) {
      api.getUsers().then((data: any) => setAllUsers(Array.isArray(data) ? data : (data?.users || []))).catch(() => {});
    }
  }, [showCreate, editingProject]);

  const filteredUsers = allUsers.filter(u => {
    if (!memberSearch.trim()) return true;
    const q = memberSearch.toLowerCase();
    return u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
  }).filter(u => !selectedMembers.some(m => m.id === u.id));

  const toggleMember = (user: any) => {
    if (editingProject && user.projectRole === 'OWNER') {
      toast.error('Không thể xóa chủ dự án');
      return;
    }
    setSelectedMembers(prev =>
      prev.some(m => m.id === user.id)
        ? prev.filter(m => m.id !== user.id)
        : [...prev, user],
    );
  };

  const handleCreate = async () => {
    if (!createForm.tenDuAn.trim()) { toast.error('Vui lòng nhập tên dự án'); return; }
    if (!createForm.procurementType) { toast.error('Vui lòng chọn mức giá gói thầu'); return; }
    setCreating(true);
    try {
      const memberIds = selectedMembers.map(m => m.id);
      const project = await api.createProject(createForm.tenDuAn.trim(), createForm.procurementType, memberIds.length > 0 ? memberIds : undefined);
      toast.success('Đã tạo dự án');
      setShowCreate(false);
      // Vào thẳng bước đầu của luồng đã chọn.
      if (createForm.procurementType === 'DUOI_100TR') {
        const caseId = rights?.short.create ? await wf.openShort(project.id, createForm.tenDuAn.trim(), newKey()).catch((err: any) => { toast.error(err.message); return ''; }) : '';
        router.push(caseId ? `${SHORT_HOME}/${caseId}` : `${SHORT_HOME}?project=${project.id}`);
      } else if (rights?.full.types.includes('ESTIMATE')) {
        const created = await wf.createCase({ workspace: 'INVESTOR', caseType: 'ESTIMATE', projectId: project.id }, newKey()).catch((err: any) => { toast.error(err.message); return null; });
        router.push(created ? `/dashboard/ho-so-quy-trinh/${created.id}` : `${FULL_HOME}?project=${project.id}`);
      } else router.push(`${FULL_HOME}?project=${project.id}`);
    } catch (err: any) { toast.error(err.message); }
    finally { setCreating(false); }
  };

  const openCreateProject = () => {
    setEditingProject(null);
    setCreateForm({ tenDuAn: '', procurementType: '' });
    setSelectedMembers([]);
    setMemberSearch('');
    setShowCreate(true);
  };

  const canManageProject = (project: any) =>
    currentUser?.role === 'ADMIN' ||
    project.members?.some(
      (member: any) =>
        member.userId === currentUser?.id && member.role === 'OWNER',
    );

  const openEditProject = (project: any) => {
    setEditingProject(project);
    setEditForm({ tenDuAn: project.tenDuAn, status: project.status });
    setSelectedMembers(
      (project.members || []).map((member: any) => ({
        ...member.user,
        projectRole: member.role,
      })),
    );
    setMemberSearch('');
  };

  const handleSaveEdit = async () => {
    if (!editingProject || !editForm.tenDuAn.trim()) {
      toast.error('Vui lòng nhập tên dự án');
      return;
    }
    setSavingEdit(true);
    try {
      await api.updateProject(editingProject.id, {
        tenDuAn: editForm.tenDuAn.trim(),
        status: editForm.status,
        memberIds: selectedMembers.map(member => member.id),
      });
      toast.success('Cập nhật dự án thành công');
      setEditingProject(null);
      setSelectedMembers([]);
      await loadProjects();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Bạn có chắc muốn xóa dự án này?')) return;
    try {
      await api.deleteProject(id);
      toast.success('Xóa dự án thành công');
      loadProjects();
    } catch (err: any) { toast.error(err.message); }
  };

  const toggleExpand = async (id: string) => {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id);
    setLoadingSummary(true);
    try {
      const data = await api.getProjectSummary(id);
      setSummaryData((prev: any) => ({ ...prev, [id]: data }));
    } catch (err: any) { toast.error(err.message); }
    finally { setLoadingSummary(false); }
  };

  const filtered = filterType
    ? projects.filter((p: any) => p.procurementType === filterType)
    : projects;

  const stepLabels: Record<string, string> = {
    dat_sach: 'Đặt sách',
    du_toan: 'Phê duyệt Dự toán',
    khlcnt: 'Phê duyệt KHLCNT',
    lcnt: 'Lựa chọn Nhà thầu',
    thanh_toan: 'Thanh toán',
  };

  const stepStatusColor = (status: string) =>
    status === 'COMPLETED' ? 'bg-slate-700' :
    status === 'IN_PROGRESS' ? 'bg-primary-500' : 'bg-gray-300';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-heading font-bold text-gray-900">Quản lý Dự án</h1>
          <p className="text-gray-500 mt-1">
            {stats && (
              <span>{stats.total} dự án · {stats.inProgress} đang thực hiện · {stats.completed} hoàn thành</span>
            )}
          </p>
        </div>
        <button
          onClick={openCreateProject}
          className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 text-sm font-medium flex items-center gap-2"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
            <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
          </svg>
          Tạo dự án
        </button>
      </div>

      {/* Filter */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilterType('')}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            !filterType ? 'bg-primary-100 text-primary-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >Tất cả</button>
        {(['DUOI_100TR', 'THAU_THIET_BI', 'THAU_SACH'] as ProcurementType[]).filter((type) => type !== 'THAU_SACH' || projects.some((p: any) => p.procurementType === type)).map((type) => (
          <button key={type} onClick={() => setFilterType(type)} className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${filterType === type ? 'bg-primary-100 text-primary-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>{PROCUREMENT[type].label}</button>
        ))}
      </div>

      {/* Project List */}
      {loading ? (
        <div className="flex items-center justify-center h-48">
          <div className="animate-spin h-8 w-8 border-4 border-primary-500 border-t-transparent rounded-full" />
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p: any) => {
            const isExpanded = expandedId === p.id;
            const summary = summaryData[p.id];
            return (
              <div key={p.id} className="bg-white rounded-xl shadow-sm border overflow-hidden">
                {/* Project Header */}
                <div className="flex items-center justify-between px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className={`w-3 h-3 rounded-full shrink-0 ${
                      p.procurementType === 'THAU_SACH' ? 'bg-slate-700' : 'bg-primary-500'
                    }`} />
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{p.tenDuAn}</p>
                      <p className="text-sm text-gray-400 mt-0.5">
                        {procurementLabel(p.procurementType)}
                        {' · '}Tạo bởi {p.creator?.name}
                        {' · '}{displayDate(p.createdAt, 'dd/MM/yyyy')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-sm px-2 py-1 rounded font-medium ${
                      p.status === 'IN_PROGRESS' ? 'bg-slate-50 text-slate-700' :
                      p.status === 'COMPLETED' ? 'bg-green-50 text-green-700' :
                      'bg-red-50 text-red-700'
                    }`}>
                      {p.status === 'IN_PROGRESS' ? 'Đang thực hiện' :
                       p.status === 'COMPLETED' ? 'Hoàn thành' : 'Đã hủy'}
                    </span>
                    {canManageProject(p) && (
                      <RowActions label={p.tenDuAn} items={[
                        { label: 'Chỉnh sửa', run: () => openEditProject(p) },
                        { label: 'Xóa', destructive: true, run: () => handleDelete(p.id) },
                      ]} />
                    )}
                    <button
                      onClick={() => toggleExpand(p.id)}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Thu gọn dự án' : 'Mở chi tiết dự án'}
                      className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"
                        className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
                        <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Project Summary (expanded) */}
                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: 'auto' }}
                      exit={{ height: 0 }}
                      className="overflow-hidden border-t"
                    >
                      <div className="px-5 py-4 bg-gray-50">
                        {loadingSummary ? (
                          <div className="flex items-center justify-center py-4">
                            <div className="animate-spin h-6 w-6 border-2 border-primary-500 border-t-transparent rounded-full" />
                          </div>
                        ) : summary ? (
                          <>
                            {/* Overall Progress */}
                            <div className="mb-4">
                              <div className="flex items-center justify-between text-sm mb-1.5">
                                <span className="font-medium text-gray-700">Tiến độ tổng thể</span>
                                <span className="text-primary-600 font-semibold">{summary.overallProgress}%</span>
                              </div>
                              <div className="w-full bg-gray-200 rounded-full h-2">
                                <div
                                  className="bg-primary-600 h-2 rounded-full transition-all duration-300"
                                  style={{ width: `${summary.overallProgress}%` }}
                                />
                              </div>
                            </div>

                            {/* Steps Timeline */}
                            <div className="space-y-2">
                              {summary.steps.map((step: any, idx: number) => (
                                <div key={step.key} className="flex items-center gap-3">
                                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${stepStatusColor(step.status)}`}>
                                    {step.status === 'COMPLETED' ? (
                                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="w-4 h-4 text-white">
                                        <path d="M12.736 3.97a.733.733 0 011.047 0c.286.289.29.756.01 1.05L7.88 12.01a.733.733 0 01-1.065-.02l-2.244-2.245a.757.757 0 01-.021-1.055.733.733 0 011.04.01l1.505 1.518a.733.733 0 01.01 1.05l-1.505 1.518a.757.757 0 01-1.055.01l-1.505-1.518a.757.757 0 01-.01-1.055.733.733 0 011.04-.01l1.505 1.518a.757.757 0 01.01 1.055l-1.505 1.518a.757.757 0 01-1.055.01l1.505-1.518a.757.757 0 01.01-1.055.733.733 0 011.04-.01l1.505 1.518a.757.757 0 01.01 1.055l-.01 1.055a.733.733 0 01-.01 1.05z" />
                                      </svg>
                                    ) : (
                                      <span className="text-white text-sm font-bold">{idx + 1}</span>
                                    )}
                                  </div>
                                  <div className="flex-1">
                                    <div className="flex items-center justify-between">
                                      <span className="text-sm font-medium text-gray-700">{step.label}</span>
                                      <span className={`text-sm font-medium ${
                                        step.status === 'COMPLETED' ? 'text-green-600' :
                                        step.status === 'IN_PROGRESS' ? 'text-slate-600' : 'text-gray-400'
                                      }`}>
                                        {step.total > 0 ? `${step.count}/${step.total}` :
                                         step.status === 'COMPLETED' ? 'Hoàn thành' :
                                         step.status === 'IN_PROGRESS' ? 'Đang thực hiện' : 'Chưa bắt đầu'}
                                      </span>
                                    </div>
                                    {step.total > 0 && (
                                      <div className="w-full bg-gray-200 rounded-full h-1 mt-1">
                                        <div
                                          className={`h-1 rounded-full ${stepStatusColor(step.status)}`}
                                          style={{ width: `${step.progress}%` }}
                                        />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Stats */}
                            <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(96px,1fr))] gap-3">
                              <div className="bg-white rounded-lg p-3 text-center">
                                <p className="text-base font-bold text-gray-700">{summary.stats.totalDocuments}</p>
                                <p className="text-sm text-gray-400">Tài liệu</p>
                              </div>
                              <div className="bg-white rounded-lg p-3 text-center">
                                <p className="text-base font-bold text-gray-700">{summary.stats.totalGoiThau}</p>
                                <p className="text-sm text-gray-400">Gói thầu</p>
                              </div>
                              <div className="bg-white rounded-lg p-3 text-center">
                                <p className="text-base font-bold text-gray-700">{summary.stats.totalPayments}</p>
                                <p className="text-sm text-gray-400">Thanh toán</p>
                              </div>
                              {p.procurementType === 'THAU_SACH' && <div className="bg-white rounded-lg p-3 text-center">
                                <p className="text-base font-bold text-gray-700">{summary.stats.datSachProjects}</p>
                                <p className="text-sm text-gray-400">Đặt sách</p>
                              </div>}
                            </div>
                          </>
                        ) : null}
                      </div>

                      {/* Action buttons */}
                      <div className="flex flex-wrap gap-2 px-5 py-3 bg-white border-t">
                        {p.procurementType === 'THAU_SACH' && (
                          <button
                            onClick={() => router.push(`/dashboard/mua-sam/sach/dat-sach?project=${p.id}`)}
                            className="px-3 py-1.5 bg-green-50 text-green-700 rounded-lg text-sm font-medium hover:bg-green-100"
                          >
                            Đặt sách
                          </button>
                        )}
                        {p.procurementType === 'DUOI_100TR' ? (
                          <button onClick={() => router.push(`${SHORT_HOME}?project=${p.id}`)} className="px-3 py-1.5 bg-slate-50 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100">Các gói thầu</button>
                        ) : p.procurementType === 'THAU_THIET_BI' && rights?.full.open ? (
                          <button onClick={() => router.push(`${FULL_HOME}?project=${p.id}`)} className="px-3 py-1.5 bg-slate-50 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100">Các bước của gói thầu</button>
                        ) : <>
                        <button
                          onClick={() => router.push(`/dashboard/mua-sam/${p.procurementType === 'THAU_SACH' ? 'sach' : 'thiet-bi'}/du-toan?project=${p.id}`)}
                          className="px-3 py-1.5 bg-slate-50 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100"
                        >
                          Dự toán
                        </button>
                        <button
                          onClick={() => router.push(`/dashboard/mua-sam/${p.procurementType === 'THAU_SACH' ? 'sach' : 'thiet-bi'}/khlcnt?project=${p.id}`)}
                          className="px-3 py-1.5 bg-slate-50 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100"
                        >
                          KH LCNT
                        </button>
                        </>}
                        <button
                          onClick={() => router.push(`/dashboard/kho-van-ban?project=${p.id}`)}
                          className="px-3 py-1.5 bg-slate-50 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-100"
                        >
                          Bộ hồ sơ
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="bg-white rounded-xl p-12 text-center shadow-sm border">
              <p className="text-gray-400">Chưa có dự án nào</p>
              <button
                onClick={openCreateProject}
                className="mt-3 px-4 py-2 bg-primary-600 text-white rounded-lg text-sm hover:bg-primary-700"
              >
                Tạo dự án đầu tiên
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create Modal */}
      <AnimatePresence>
        {showCreate && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="!mt-0 fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 py-6 sm:items-center"
            onClick={() => setShowCreate(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="mx-4 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl"
              onClick={e => e.stopPropagation()}
            >
              <h3 className="text-base font-semibold text-gray-900">Tạo dự án mới</h3>
              <p className="mb-5 mt-1 text-sm text-gray-500">Tạo xong, hệ thống mở ngay bước đầu tiên của luồng bạn chọn.</p>
              <div className="space-y-5">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Tên dự án</label>
                  <input
                    type="text"
                    className="w-full border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="VD: Mua sắm thiết bị văn phòng 2026"
                    value={createForm.tenDuAn}
                    onChange={e => setCreateForm({ ...createForm, tenDuAn: e.target.value })}
                  />
                </div>
                <div>
                  <p className="block text-sm font-medium text-gray-700 mb-1">Mức giá gói thầu</p>
                  <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Mức giá gói thầu">
                    {OPEN_TYPES.map((type) => {
                      const on = createForm.procurementType === type;
                      const closed = closedReason(type);
                      return (
                        <div key={type}>
                          <button type="button" role="radio" aria-checked={on} disabled={Boolean(closed)} onClick={() => setCreateForm({ ...createForm, procurementType: type })}
                            className={`h-full w-full rounded-xl border-2 px-4 py-4 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400 ${on ? 'border-primary-700 bg-primary-50 text-slate-900' : 'border-gray-200 text-gray-700 hover:border-slate-300'}`}>
                            <span className="flex items-center gap-2 font-semibold">{PROCUREMENT[type].label}{on && <Check className="ml-auto h-5 w-5 text-primary-700" />}</span>
                            <span className="mt-1 block">{PROCUREMENT[type].range}</span>
                            <span className="mt-2 block text-gray-500">{closed || PROCUREMENT[type].steps.join(' → ')}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {rights?.short.enable && !rights.short.create && <button type="button" disabled={enabling} onClick={enableShort} className="mt-2 text-sm font-semibold text-primary-700 underline disabled:opacity-50">{enabling ? 'Đang bật…' : 'Bật luồng Gói thầu dưới 100 triệu'}</button>}
                  <p className="mt-2 text-sm text-gray-500">Mức giá quyết định luồng hồ sơ và không đổi được sau khi tạo.</p>
                </div>

                {/* Member Picker */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Thành viên dự án</label>
                  {/* Selected members tags */}
                  {selectedMembers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2 max-h-24 overflow-y-auto p-1.5 bg-gray-50 rounded-lg">
                      {selectedMembers.map(m => (
                        <span key={m.id} className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 text-slate-700 rounded-full text-sm font-medium">
                          {m.name}
                          <button type="button" onClick={() => toggleMember(m)} className="hover:text-red-500 font-bold ml-0.5 transition-colors">×</button>
                        </span>
                      ))}
                    </div>
                  )}
                  {/* Dialog Trigger Button */}
                  <button
                    type="button"
                    onClick={() => { setShowMemberPicker(true); setMemberSearch(''); }}
                    className="w-full flex items-center justify-between border rounded-lg px-3 py-2 text-sm text-gray-700 bg-white hover:bg-gray-50 focus:ring-2 focus:ring-primary-500 outline-none transition-all"
                  >
                    <span className="text-gray-500 font-normal">
                      {selectedMembers.length === 0 ? 'Chọn thành viên...' : `Đã chọn ${selectedMembers.length} người`}
                    </span>
                    <svg className="w-5 h-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  <p className="text-sm text-gray-400 mt-1.5">Chỉ thành viên mới có thể thấy dự án này.</p>
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowCreate(false)}
                  className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg text-sm hover:bg-gray-200"
                >
                  Hủy
                </button>
                <button
                  onClick={handleCreate}
                  disabled={creating || !createForm.procurementType}
                  className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg text-sm hover:bg-primary-700 disabled:opacity-50"
                >
                  {creating ? 'Đang tạo...' : 'Tạo dự án và bắt đầu'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editingProject && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/40"
            onClick={() => setEditingProject(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="mx-4 w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl"
              onClick={event => event.stopPropagation()}
            >
              <div className="mb-5">
                <h3 className="text-base font-semibold text-gray-900">Chỉnh sửa dự án</h3>
                <p className="mt-1 text-sm text-gray-500">
                  Có thể đổi tên, trạng thái và thành viên. Mức giá gói thầu được khóa sau khi tạo.
                </p>
              </div>
              <div className="space-y-5">
                <div>
                  <label className="mb-1 block text-sm font-medium text-gray-700">Tên dự án</label>
                  <input
                    value={editForm.tenDuAn}
                    onChange={event => setEditForm({ ...editForm, tenDuAn: event.target.value })}
                    className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Trạng thái</label>
                    <select
                      value={editForm.status}
                      onChange={event => setEditForm({ ...editForm, status: event.target.value })}
                      className="w-full rounded-lg border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    >
                      <option value="IN_PROGRESS">Đang thực hiện</option>
                      <option value="COMPLETED">Hoàn thành</option>
                      <option value="CANCELLED">Đã hủy</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-medium text-gray-700">Loại gói thầu</label>
                    <div className="rounded-lg border bg-gray-50 px-3 py-2 text-sm font-medium text-gray-600">
                      {procurementLabel(editingProject.procurementType)}
                    </div>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label className="text-sm font-medium text-gray-700">Thành viên dự án</label>
                    <button
                      type="button"
                      onClick={() => {
                        setMemberSearch('');
                        setShowMemberPicker(true);
                      }}
                      className="text-sm font-semibold text-primary-700 hover:text-primary-800"
                    >
                      + Thêm người
                    </button>
                  </div>
                  <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border p-2">
                    {selectedMembers.map(member => (
                      <div key={member.id} className="flex items-center gap-3 rounded-lg bg-gray-50 px-3 py-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 text-sm font-bold text-primary-700">
                          {member.name?.charAt(0)?.toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-gray-800">{member.name}</p>
                          <p className="truncate text-sm text-gray-400">{member.email}</p>
                        </div>
                        {member.projectRole === 'OWNER' ? (
                          <span className="rounded bg-amber-100 px-2 py-1 text-sm font-semibold text-amber-700">OWNER</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleMember(member)}
                            className="rounded px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3 border-t pt-4">
                <button
                  type="button"
                  onClick={() => setEditingProject(null)}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Member Selection Popup Dialog */}
      {showMemberPicker && (
        <div className="!mt-0 fixed inset-0 bg-black/40 flex items-center justify-center z-[60]" onClick={() => setShowMemberPicker(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm mx-4 p-5 flex flex-col max-h-[70vh]" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4 shrink-0">
              <h4 className="font-semibold text-gray-900 text-base">Thành viên hệ thống</h4>
              <button onClick={() => setShowMemberPicker(false)} className="text-gray-400 hover:text-gray-600 transition-colors p-1 rounded-lg">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Search input in dialog */}
            <div className="relative mb-3 shrink-0">
              <input
                type="text"
                placeholder="Tìm tên hoặc email..."
                className="w-full border rounded-lg pl-8 pr-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                value={memberSearch}
                onChange={e => setMemberSearch(e.target.value)}
              />
              <svg className="absolute left-2.5 top-2.5 w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>

            {/* Checkbox User List */}
            <div className="flex-1 overflow-y-auto space-y-1 pr-1 min-h-[150px]">
              {allUsers.filter(u => {
                if (!memberSearch.trim()) return true;
                const q = memberSearch.toLowerCase();
                return u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
              }).length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-4">Không tìm thấy người dùng</p>
              ) : (
                allUsers.filter(u => {
                  if (!memberSearch.trim()) return true;
                  const q = memberSearch.toLowerCase();
                  return u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
                }).map(u => {
                  const selectedMember = selectedMembers.find(m => m.id === u.id);
                  const isSelected = !!selectedMember;
                  const isOwner = selectedMember?.projectRole === 'OWNER';
                  return (
                    <label
                      key={u.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg hover:bg-gray-50 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary-500 to-primary-600 flex items-center justify-center text-white text-sm font-bold shrink-0">
                          {u.name?.charAt(0)?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-800 truncate">{u.name}</p>
                          <p className="text-sm text-gray-400 truncate">{u.email}</p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={isOwner}
                        onChange={() => toggleMember(selectedMember || u)}
                        className="w-4 h-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500 cursor-pointer shrink-0"
                      />
                    </label>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="mt-4 pt-3 border-t flex justify-between items-center shrink-0">
              <span className="text-sm text-gray-500">Đã chọn {selectedMembers.length} người</span>
              <button
                type="button"
                onClick={() => setShowMemberPicker(false)}
                className="px-4 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-sm font-medium transition-colors"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
