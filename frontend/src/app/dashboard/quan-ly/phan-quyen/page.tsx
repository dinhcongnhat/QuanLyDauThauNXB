'use client';

import { displayDate } from '@/lib/display-date';

import { useEffect, useRef, useState } from 'react';
import { UserDirectoryControls, useUserDirectory } from '@/components/UserDirectoryControls';
import { DynamicRolesPanel } from '@/components/admin/DynamicRolesPanel';
import { api } from '@/lib/api';
import { accessOf, groupPermissions, menuOf } from '@/lib/access';
import { wf } from '@/lib/workflow-api';
import type { Capabilities } from '@/lib/workflow-types';
import { useAuthStore } from '@/lib/store';
import { DynamicRole, User, Permission } from '@/lib/types';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, User as UserIcon, Save, Loader2, Check, X } from 'lucide-react';

const roleLabels: Record<string, string> = {
  ADMIN: 'Quản trị viên',
  USER: 'Người dùng',
};

const roleColors: Record<string, string> = {
  ADMIN: 'bg-red-100 text-red-700',
  USER: 'bg-slate-100 text-slate-700',
};

export default function PermissionManagementPage() {
  const { user: currentUser } = useAuthStore();
  const isAdmin = currentUser?.role === 'ADMIN';
  const [activeTab, setActiveTab] = useState<'users' | 'roles'>('users');

  // Data states
  const directory = useUserDirectory();
  const { users, loading, refresh: fetchUsers } = directory;
  const permissionRequest = useRef(0);
  const [permissionsReady, setPermissionsReady] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [saving, setSaving] = useState(false);
  const [allDirectPermissions, setAllDirectPermissions] = useState<Permission[]>([]);
  const [directPermissionKeys, setDirectPermissionKeys] = useState<string[]>([]);
  const [originalDirectPermissionKeys, setOriginalDirectPermissionKeys] = useState<string[]>([]);
  const [allDynamicRoles, setAllDynamicRoles] = useState<DynamicRole[]>([]);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [originalRoleIds, setOriginalRoleIds] = useState<string[]>([]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'roles') setActiveTab('roles');
    }
  }, []);

  const refreshDynamicRoles = () => {
    api.getRoles(false)
      .then((list) => setAllDynamicRoles(Array.isArray(list) ? list : []))
      .catch(() => {});
  };

  /** Quyền của từng vai trò, để biết quyền nào đến từ vai trò và xem trước menu. */
  const [rights, setRights] = useState<Capabilities | null>(null);
  useEffect(() => { wf.capabilities().then(setRights).catch(() => undefined); }, []);
  const [rolePermissions, setRolePermissions] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let live = true;
    Promise.all(allDynamicRoles.map(async (role) => [role.id, (await api.getRolePermissions(role.id).catch(() => [])).map((item) => item.key)] as const))
      .then((entries) => { if (live) setRolePermissions(Object.fromEntries(entries)); });
    return () => { live = false; };
  }, [allDynamicRoles]);

  // Permission form state for selected user
  const [userPermissions, setUserPermissions] = useState({
    canApprove: false,
    isInvestor: false,
    isContractor: false,
    role: 'USER' as 'ADMIN' | 'USER',
    position: '',
  });
  const [originalPermissions, setOriginalPermissions] = useState({
    canApprove: false,
    isInvestor: false,
    isContractor: false,
    role: 'USER' as 'ADMIN' | 'USER',
    position: '',
  });
  const [editPosition, setEditPosition] = useState('');
  const [originalPosition, setOriginalPosition] = useState('');

  useEffect(() => {
    api.getAllPermissions()
      .then(setAllDirectPermissions)
      .catch(() => toast.error('Không thể tải danh mục quyền'));
    refreshDynamicRoles();
  }, []);

  // Handle select user
  const handleSelectUser = async (user: User) => {
    const request = ++permissionRequest.current;
    setPermissionsReady(false);
    setSelectedUser(user);
    setUserPermissions({
      canApprove: user.canApprove ?? false,
      isInvestor: user.isInvestor ?? false,
      isContractor: user.isContractor ?? false,
      role: user.role as 'ADMIN' | 'USER',
      position: user.position || '',
    });
    setOriginalPermissions({
      canApprove: user.canApprove ?? false,
      isInvestor: user.isInvestor ?? false,
      isContractor: user.isContractor ?? false,
      role: user.role as 'ADMIN' | 'USER',
      position: user.position || '',
    });
    setEditPosition(user.position || '');
    setOriginalPosition(user.position || '');
    setDirectPermissionKeys([]);
    setOriginalDirectPermissionKeys([]);
    setSelectedRoleIds([]);
    setOriginalRoleIds([]);
    try {
      const [direct, userRoles] = await Promise.all([
        api.getUserDirectPermissions(user.id),
        api.getUserRoles(user.id).catch(() => []),
      ]);
      if (request !== permissionRequest.current) return;
      setPermissionsReady(true);
      const keys = direct.map(permission => permission.key).sort();
      setDirectPermissionKeys(keys);
      setOriginalDirectPermissionKeys(keys);
      const roleIds = (Array.isArray(userRoles) ? userRoles : []).map((r: any) => r.roleId).filter(Boolean).sort();
      setSelectedRoleIds(roleIds);
      setOriginalRoleIds(roleIds);
      const canApprove =
        user.canApprove ?? false;
      setUserPermissions(prev => ({ ...prev, canApprove }));
      setOriginalPermissions(prev => ({ ...prev, canApprove }));
    } catch (err: any) {
      toast.error(err.message || 'Không thể tải quyền trực tiếp');
    }
  };

  // Toggle permission
  const togglePermission = (key: keyof typeof userPermissions) => {
    if (key === 'role' || key === 'position') return;
    setUserPermissions(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  // Change role
  const handleRoleChange = (role: 'ADMIN' | 'USER') => {
    setUserPermissions(prev => ({
      ...prev,
      role
    }));
  };

  // Check if there are changes
  const hasChanges =
    JSON.stringify(userPermissions) !== JSON.stringify(originalPermissions) ||
    editPosition !== originalPosition ||
    JSON.stringify([...directPermissionKeys].sort()) !==
      JSON.stringify([...originalDirectPermissionKeys].sort()) ||
    JSON.stringify([...selectedRoleIds].sort()) !==
      JSON.stringify([...originalRoleIds].sort());

  const openConfig = async () => {
    try { await wf.setFlag({ name: 'ADMIN_UI', workspace: 'INVESTOR', enabled: true, reason: 'Mở từ trang phân quyền' }); setRights(await wf.capabilities()); toast.success('Người có quyền đã vào được mục Mẫu và quy trình'); } catch (error: any) { toast.error(error.message); }
  };
  const fromRoles = new Map<string, string>();
  allDynamicRoles.filter((role) => selectedRoleIds.includes(role.id)).forEach((role) => (rolePermissions[role.id] || []).forEach((key) => { if (!fromRoles.has(key)) fromRoles.set(key, role.displayName); }));
  // Cùng một hàm dựng menu thật, nên phần xem trước không thể khác với thứ người dùng thấy.
  const preview = accessOf({ role: userPermissions.role, permissions: [...directPermissionKeys, ...Array.from(fromRoles.keys())], isInvestor: userPermissions.isInvestor, isContractor: userPermissions.isContractor, canApprove: directPermissionKeys.includes('approval:review') || directPermissionKeys.includes('approval:final') });
  const menu = [...(preview.maker || !preview.contractor ? menuOf(preview, { workflow: rights && { ...rights, admin: !!rights.adminUi } }) : []), ...(preview.contractor ? menuOf(preview, { contractorView: true, workflow: rights }) : [])].filter((item, index, all) => all.findIndex((other) => other.href === item.href) === index);

  const toggleDirectPermission = (key: string) => {
    setDirectPermissionKeys(prev =>
      prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key],
    );
  };

  const toggleDynamicRole = (roleId: string) => {
    setSelectedRoleIds(prev =>
      prev.includes(roleId) ? prev.filter(id => id !== roleId) : [...prev, roleId],
    );
  };

  // Save permissions
  const handleSavePermissions = async () => {
    if (!selectedUser || !permissionsReady || saving) return;
    setSaving(true);
    try {
      const updates: Record<string, any> = {};
      const canApprove =
        directPermissionKeys.includes('approval:review') ||
        directPermissionKeys.includes('approval:final');

      if (canApprove !== originalPermissions.canApprove) {
        updates.canApprove = canApprove;
      }
      if (userPermissions.isInvestor !== originalPermissions.isInvestor) {
        updates.isInvestor = userPermissions.isInvestor;
      }
      if (userPermissions.isContractor !== originalPermissions.isContractor) {
        updates.isContractor = userPermissions.isContractor;
      }
      if (editPosition !== originalPosition) {
        updates.position = editPosition || null;
      }

      const directPermissionIds = directPermissionKeys.map(key => {
        const permission = allDirectPermissions.find(item => item.key === key);
        if (!permission) throw new Error(`Quyền ${key} chưa tồn tại trong hệ thống`);
        return permission.id;
      });
      await api.saveUserAccess(selectedUser.id, {
        ...updates,
        ...(userPermissions.role !== originalPermissions.role ? { role: userPermissions.role } : {}),
        permissionIds: directPermissionIds,
      });

      if (
        JSON.stringify([...selectedRoleIds].sort()) !==
        JSON.stringify([...originalRoleIds].sort())
      ) {
        await api.setUserRoles(selectedUser.id, selectedRoleIds);
      }

      toast.success('Cập nhật quyền thành công');
      setUserPermissions(prev => ({ ...prev, canApprove }));
      setOriginalPermissions({ ...userPermissions, canApprove });
      setOriginalDirectPermissionKeys([...directPermissionKeys].sort());
      setOriginalRoleIds([...selectedRoleIds].sort());
      setOriginalPosition(editPosition);
      fetchUsers();
    } catch (err: any) {
      toast.error(err.message || 'Lỗi khi lưu quyền');
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <Shield className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">Bạn không có quyền truy cập trang này</p>
        </div>
      </div>
    );
  }



  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-heading font-bold text-gray-900">Quản lý phân quyền</h1>
          <p className="text-gray-500 mt-1">Chọn vai trò cho từng người và xem ngay họ sẽ thấy những mục nào.</p>
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'users'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Phân quyền người dùng
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('roles')}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === 'roles'
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Vai trò ({allDynamicRoles.length})
          </button>
        </div>
      </div>

      {activeTab === 'roles' ? (
        <DynamicRolesPanel onRolesChanged={refreshDynamicRoles} />
      ) : (
      /* Main Content - Two Columns */
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Panel - User List */}
        <div className="min-w-0 lg:col-span-4">
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
            <div className="px-4 py-3 border-b bg-gray-50">
              <h3 className="font-semibold text-gray-900">Danh sách người dùng</h3>

            </div>
            <UserDirectoryControls directory={directory} />
            <div className="divide-y max-h-[600px] overflow-y-auto">
              {loading ? <p className="p-3" role="status">Đang tải…</p> : users.length === 0 ? (
                <div className="px-4 py-8 text-center text-gray-500">
                  <UserIcon className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                  <p>Chưa có người dùng nào</p>
                </div>
              ) : (
                users.map(user => (
                  <div
                    key={user.id}
                    role="button" tabIndex={0}
                    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!saving) void handleSelectUser(user); } }}
                    onClick={() => { if (!saving) void handleSelectUser(user); }}
                    className={`px-4 py-3 cursor-pointer transition-colors ${
                      selectedUser?.id === user.id ? 'bg-primary-50' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold">
                        {user.name.charAt(0)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-gray-900 truncate">{user.name}</p>
                          {user.canApprove && (
                            <span className="px-1.5 py-0.5 text-sm bg-slate-100 text-slate-700 rounded">
                              Phê duyệt
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-gray-500 truncate">{user.email}</p>
                        <div className="flex items-center gap-2 mt-1">
                          <span className={`text-sm font-medium px-1.5 py-0.5 rounded ${roleColors[user.role] || 'bg-gray-100 text-gray-600'}`}>
                            {roleLabels[user.role] || user.role}
                          </span>
                          {user.position && (
                            <span className="text-sm text-gray-400">{user.position}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right Panel - Permission Checklist */}
        <div className="min-w-0 lg:col-span-8">
          {selectedUser ? (
            <motion.div
              key={selectedUser.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-white rounded-xl shadow-sm border overflow-hidden"
            >
              {/* Header */}
              <div className="px-6 py-4 border-b bg-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-primary-100 flex items-center justify-center text-primary-700 font-bold text-base">
                      {selectedUser.name.charAt(0)}
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-900 text-base">{selectedUser.name}</h3>
                      <p className="text-sm text-gray-500">{selectedUser.email}</p>
                    </div>
                  </div>
                  {hasChanges && (
                    <button
                      onClick={handleSavePermissions}
                      disabled={saving || !permissionsReady}
                      className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:opacity-50 text-sm font-medium"
                    >
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      Lưu thay đổi
                    </button>
                  )}
                </div>
              </div>

              {!permissionsReady ? <p role="status" className="p-10 text-center text-sm text-gray-500">Đang tải quyền…</p> : <div className="space-y-6 p-6">
                <section aria-label="Tài khoản này sẽ thấy" className="rounded-lg border border-primary-200 bg-primary-50 p-4">
                  <h4 className="text-sm font-semibold text-gray-900">Với các lựa chọn dưới đây, tài khoản này sẽ thấy</h4>
                  {menu.length ? <ul className="mt-2 flex flex-wrap gap-2">{menu.map((item) => <li key={item.key} className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-sm">{item.label}</li>)}</ul> : <p className="mt-2 text-sm text-gray-600">Chưa có mục nào. Chọn ít nhất một vai trò bên dưới.</p>}
                  <p className="mt-2 text-xs text-gray-600">Mục không có trong danh sách này sẽ không hiện trên menu và không mở được bằng đường dẫn.{hasChanges ? ' Bấm Lưu thay đổi để áp dụng; người dùng thấy sau khi tải lại trang.' : ''}</p>
                  {preview.configure && !preview.admin && rights?.adminUi === false && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-[#FFF8E6] p-3 text-sm"><p className="min-w-0 flex-1 basis-64">Đã chọn quyền sửa mẫu và quy trình, nhưng khu vực này đang chỉ mở cho Quản trị viên.</p><button type="button" className="btn-secondary" onClick={openConfig}>Mở cho người được phân quyền</button></div>}
                </section>

                <fieldset>
                  <legend className="mb-2 text-sm font-semibold text-gray-900">1. Loại tài khoản</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {([['USER', 'Người dùng', 'Chỉ thấy và làm được những gì được cấp bên dưới'], ['ADMIN', 'Quản trị viên', 'Toàn quyền: tài khoản, mẫu, quy trình, nhật ký và mọi hồ sơ']] as const).map(([value, label, hint]) => (
                      <label key={value} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${userPermissions.role === value ? 'border-primary-600 bg-primary-50' : 'border-gray-200 hover:border-gray-300'}`}>
                        <input type="radio" name="loai-tai-khoan" className="mt-1 shrink-0 accent-[#8b1e24]" checked={userPermissions.role === value} onChange={() => handleRoleChange(value)} />
                        <span><span className="block text-sm font-semibold text-gray-900">{label}</span><span className="text-sm text-gray-500">{hint}</span></span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {userPermissions.role === 'ADMIN' ? <p className="rounded-lg bg-gray-50 p-4 text-sm text-gray-700">Quản trị viên có mọi quyền nên không cần chọn vai trò. Các lựa chọn cũ vẫn được giữ, dùng lại khi chuyển về Người dùng.</p> : <>
                  <fieldset>
                    <legend className="text-sm font-semibold text-gray-900">2. Vai trò</legend>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-500">Chọn theo công việc. Mỗi vai trò đã gồm sẵn các quyền cần thiết.</p><button type="button" onClick={() => setActiveTab('roles')} className="text-sm font-semibold text-primary-700 hover:underline">Sửa quyền của vai trò</button></div>
                    <div className="grid gap-2 lg:grid-cols-2">
                      {allDynamicRoles.map((role) => (
                        <label key={role.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${selectedRoleIds.includes(role.id) ? 'border-primary-600 bg-primary-50' : 'border-gray-200 hover:border-gray-300'}`}>
                          <input type="checkbox" checked={selectedRoleIds.includes(role.id)} onChange={() => toggleDynamicRole(role.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b1e24]" />
                          <span className="min-w-0"><span className="block text-sm font-semibold text-gray-900">{role.displayName}</span>{role.description && <span className="block text-sm text-gray-500">{role.description}</span>}</span>
                        </label>
                      ))}
                      {!allDynamicRoles.length && <p className="text-sm text-gray-500">Chưa có vai trò nào đang hoạt động.</p>}
                    </div>
                  </fieldset>

                  <fieldset>
                    <legend className="text-sm font-semibold text-gray-900">3. Quyền cấp thêm cho riêng tài khoản này</legend>
                    <p className="mb-2 text-sm text-gray-500">Chỉ dùng khi vai trò chưa đủ. Quyền đã có từ vai trò được đánh dấu và không cần chọn lại.</p>
                    <div className="space-y-2">{groupPermissions(allDirectPermissions).map((group) => {
                      const direct = group.items.filter((item) => directPermissionKeys.includes(item.key)).length;
                      const inherited = group.items.filter((item) => fromRoles.has(item.key)).length;
                      return (
                        <details key={group.title} open={direct > 0} className="rounded-lg border border-gray-200">
                          <summary className="cursor-pointer px-4 py-3"><span className="text-sm font-semibold text-gray-900">{group.title}</span><span className="ml-2 text-sm text-gray-500">{[direct && `${direct} cấp riêng`, inherited && `${inherited} từ vai trò`].filter(Boolean).join(', ') || 'chưa có'}</span><span className="block text-sm text-gray-500">{group.hint}</span></summary>
                          <div className="grid gap-x-4 gap-y-2 border-t border-gray-100 p-4 lg:grid-cols-2">{group.items.map((item) => (
                            <label key={item.key} className="flex cursor-pointer items-start gap-2 text-sm">
                              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b1e24]" checked={directPermissionKeys.includes(item.key)} onChange={() => toggleDirectPermission(item.key)} />
                              <span><span className="font-medium text-gray-900">{item.displayName.replace(/^Hiển thị /, '')}</span>{fromRoles.has(item.key) && <span className="ml-2 rounded bg-green-50 px-1.5 text-xs text-green-700">đã có từ {fromRoles.get(item.key)}</span>}{item.description && <span className="block text-gray-500">{item.description}</span>}</span>
                            </label>
                          ))}</div>
                        </details>
                      );
                    })}</div>
                  </fieldset>

                  <fieldset>
                    <legend className="mb-2 text-sm font-semibold text-gray-900">4. Phía làm việc</legend>
                    <div className="space-y-2">
                      {([['isInvestor', 'Chủ đầu tư', 'Làm việc trong các dự án của Nhà xuất bản'], ['isContractor', 'Nhà thầu', 'Tham dự đấu thầu và xem hợp đồng của mình']] as const).map(([key, label, hint]) => (
                        <label key={key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b1e24]" checked={userPermissions[key]} onChange={() => togglePermission(key)} /><span><span className="block text-sm font-semibold text-gray-900">{label}</span><span className="text-sm text-gray-500">{hint}</span></span></label>
                      ))}
                    </div>
                  </fieldset>
                </>}

                <label className="block text-sm"><span className="mb-1 block font-semibold text-gray-900">Chức vụ in trên văn bản</span><input type="text" value={editPosition} onChange={(event) => setEditPosition(event.target.value)} placeholder="VD: Kế toán trưởng, Trưởng phòng" className="input-field max-w-md" /><span className="mt-1 block text-gray-500">Nhập tay. Chức vụ chỉ để in, không kéo theo quyền nào.</span></label>
                <p className="text-sm text-gray-500">Phòng ban: {selectedUser.department || 'chưa có'} · Tạo ngày {selectedUser.createdAt ? displayDate(selectedUser.createdAt, 'dd/MM/yyyy') : 'không rõ'}</p>
              </div>}
            </motion.div>
          ) : (
            <div className="bg-white rounded-xl shadow-sm border p-12 text-center">
              <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
                <UserIcon className="w-8 h-8 text-gray-400" />
              </div>
              <h3 className="text-base font-medium text-gray-900 mb-2">Chọn người dùng</h3>
              <p className="text-gray-500">Chọn một người ở danh sách bên trái để xem và phân quyền</p>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
