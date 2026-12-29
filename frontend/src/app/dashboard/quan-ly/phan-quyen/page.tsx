'use client';

import { displayDate } from '@/lib/display-date';

import { useEffect, useRef, useState } from 'react';
import { UserDirectoryControls, useUserDirectory } from '@/components/UserDirectoryControls';
import { DynamicRolesPanel } from '@/components/admin/DynamicRolesPanel';
import { api } from '@/lib/api';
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

const directPermissionDefinitions = [
  {
    key: 'feature:projects',
    label: 'Quản lý dự án',
    description: 'Hiển thị và cho phép truy cập chức năng quản lý dự án.',
  },
  {
    key: 'feature:book-procurement',
    label: 'Thầu sách',
    description: 'Hiển thị các nghiệp vụ Đặt sách, Dự toán và KHLCNT cho thầu sách.',
  },
  {
    key: 'feature:equipment-procurement',
    label: 'Thầu thiết bị',
    description: 'Hiển thị các nghiệp vụ Dự toán, KHLCNT và LCNT thiết bị.',
  },
  {
    key: 'approval:review',
    label: 'Duyệt và chuyển tiếp',
    description: 'Được xem, sửa, trả lại và chuyển tiếp bộ hồ sơ được giao.',
  },
  {
    key: 'approval:final',
    label: 'Phê duyệt cuối',
    description: 'Được chốt phê duyệt cuối cùng cho toàn bộ bộ hồ sơ.',
  },
] as const;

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
      const roleIds = (Array.isArray(userRoles) ? userRoles : []).map((r: any) => r.id).sort();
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
          <h1 className="text-heading font-bold text-gray-900">Quản lý Phân quyền</h1>
          <p className="text-gray-500 mt-1">Phân quyền trực tiếp cho người dùng và quản trị Vai trò động (Dynamic Roles)</p>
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
            Vai trò động ({allDynamicRoles.length})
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

              {/* Permission Content */}
              <div className="p-6 space-y-6">
                {/* Chức vụ */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                    <UserIcon className="w-4 h-4 text-primary-600" />
                    Thông tin cá nhân
                  </h4>
                  <div className="bg-gray-50 rounded-lg p-4">
                    <label className="block text-sm font-medium text-gray-700 mb-2">Chức vụ</label>
                    <input
                      type="text"
                      value={editPosition}
                      onChange={e => setEditPosition(e.target.value)}
                      placeholder="VD: Kế toán trưởng, Trưởng phòng..."
                      className="w-full border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                </div>

                {/* Vai trò hệ thống */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary-600" />
                    Vai trò hệ thống
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => handleRoleChange('USER')}
                      className={`p-4 rounded-lg border-2 transition-all text-left ${
                        userPermissions.role === 'USER'
                          ? 'border-slate-500 bg-slate-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          userPermissions.role === 'USER' ? 'border-slate-500 bg-primary-500' : 'border-gray-300'
                        }`}>
                          {userPermissions.role === 'USER' && (
                            <Check className="w-3 h-3 text-white" />
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">Người dùng</p>
                          <p className="text-sm text-gray-500">Quyền hạn cơ bản</p>
                        </div>
                      </div>
                    </button>
                    <button
                      onClick={() => handleRoleChange('ADMIN')}
                      className={`p-4 rounded-lg border-2 transition-all text-left ${
                        userPermissions.role === 'ADMIN'
                          ? 'border-red-500 bg-red-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          userPermissions.role === 'ADMIN' ? 'border-red-500 bg-red-500' : 'border-gray-300'
                        }`}>
                          {userPermissions.role === 'ADMIN' && (
                            <Check className="w-3 h-3 text-white" />
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">Quản trị viên</p>
                          <p className="text-sm text-gray-500">Toàn quyền quản lý</p>
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary-600" />
                    Chức năng hiển thị và phê duyệt
                  </h4>
                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {directPermissionDefinitions.map(permission => {
                      const checked = directPermissionKeys.includes(permission.key);
                      return (
                        <label
                          key={permission.key}
                          className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 p-4 transition-all ${
                            checked
                              ? 'border-primary-600 bg-primary-50 shadow-sm'
                              : 'border-gray-200 hover:border-gray-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDirectPermission(permission.key)}
                            className="mt-0.5 h-5 w-5 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-semibold text-gray-900">
                              {permission.label}
                            </span>
                            <span className="mt-1 block text-sm leading-5 text-gray-500">
                              {permission.description}
                            </span>
                            <code className="mt-2 block text-sm text-gray-400">
                              {permission.key}
                            </code>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Vai trò động được gán */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                      <Shield className="w-4 h-4 text-primary-600" />
                      Vai trò động được gán (Dynamic Roles)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setActiveTab('roles')}
                      className="text-xs font-medium text-primary-700 hover:underline"
                    >
                      Quản trị vai trò động →
                    </button>
                  </div>
                  {allDynamicRoles.length === 0 ? (
                    <p className="text-sm text-gray-400 italic">Chưa có vai trò động nào đang hoạt động.</p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                      {allDynamicRoles.map((dynRole) => {
                        const checked = selectedRoleIds.includes(dynRole.id);
                        return (
                          <label
                            key={dynRole.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 p-3 transition-all ${
                              checked
                                ? 'border-primary-600 bg-primary-50 shadow-sm'
                                : 'border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDynamicRole(dynRole.id)}
                              className="mt-0.5 h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-gray-900">
                                {dynRole.displayName}
                              </span>
                              <code className="block text-xs text-gray-500">{dynRole.name}</code>
                              {dynRole.description && (
                                <span className="mt-0.5 block text-xs text-gray-500">
                                  {dynRole.description}
                                </span>
                              )}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Quyền hạn đặc biệt */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary-600" />
                    Quyền hạn đặc biệt
                  </h4>
                  <div className="space-y-3">
                    {/* Chủ đầu tư */}
                    <label
                      className={`flex items-start gap-4 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                        userPermissions.isInvestor
                          ? 'border-emerald-500 bg-emerald-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={userPermissions.isInvestor}
                        onChange={() => togglePermission('isInvestor')}
                        className="mt-0.5 w-5 h-5 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-gray-900">Chủ đầu tư</p>
                          <span className="px-2 py-0.5 text-sm bg-emerald-100 text-emerald-700 rounded">CĐT</span>
                        </div>
                        <p className="text-sm text-gray-500 mt-1">
                          Xem và quản lý các dự án với vai trò Chủ đầu tư
                        </p>
                      </div>
                    </label>

                    {/* Nhà thầu */}
                    <label
                      className={`flex items-start gap-4 p-4 rounded-lg border-2 cursor-pointer transition-all ${
                        userPermissions.isContractor
                          ? 'border-slate-500 bg-slate-50'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={userPermissions.isContractor}
                        onChange={() => togglePermission('isContractor')}
                        className="mt-0.5 w-5 h-5 text-slate-600 rounded border-gray-300 focus:ring-primary-700"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-gray-900">Nhà thầu</p>
                          <span className="px-2 py-0.5 text-sm bg-slate-100 text-slate-700 rounded">NT</span>
                        </div>
                        <p className="text-sm text-gray-500 mt-1">
                          Xem và tham gia đấu thầu với vai trò Nhà thầu
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Info */}
                <div className="bg-slate-50 rounded-lg p-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0">
                      <UserIcon className="w-4 h-4 text-slate-600" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-900">Thông tin người dùng</p>
                      <div className="mt-2 space-y-1 text-sm text-slate-700">
                        <p>Phòng ban: {selectedUser.department || '-'}</p>
                        <p>Ngày tạo: {selectedUser.createdAt ? displayDate(selectedUser.createdAt, 'dd/MM/yyyy HH:mm') : '-'}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          ) : (
            <div className="bg-white rounded-xl shadow-sm border p-12 text-center">
              <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
                <UserIcon className="w-8 h-8 text-gray-400" />
              </div>
              <h3 className="text-base font-medium text-gray-900 mb-2">Chọn người dùng</h3>
              <p className="text-gray-500">Click vào người dùng bên trái để xem và phân quyền</p>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
