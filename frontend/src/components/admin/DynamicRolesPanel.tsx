'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { DynamicRole, Permission } from '@/lib/types';
import { Check, Loader2, Plus, Power, Save, Shield, Trash2, Users } from 'lucide-react';

type DynamicRoleWithCounts = DynamicRole & {
  _count?: { permissions?: number; users?: number };
};

export function DynamicRolesPanel({
  onRolesChanged,
}: {
  onRolesChanged?: () => void;
}) {
  const [roles, setRoles] = useState<DynamicRoleWithCounts[]>([]);
  const [allPermissions, setAllPermissions] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRole, setSelectedRole] = useState<DynamicRoleWithCounts | null>(null);
  const [rolePermissionIds, setRolePermissionIds] = useState<string[]>([]);
  const [originalPermissionIds, setOriginalPermissionIds] = useState<string[]>([]);
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [saving, setSaving] = useState(false);

  // Edit role fields
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPriority, setEditPriority] = useState(0);

  // Create role modal
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newRole, setNewRole] = useState({
    name: '',
    displayName: '',
    description: '',
    priority: 10,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesData, permsData] = await Promise.all([
        api.getRoles(true),
        api.getAllPermissions(),
      ]);
      const list = Array.isArray(rolesData) ? rolesData : [];
      setRoles(list);
      setAllPermissions(Array.isArray(permsData) ? permsData : []);
      setSelectedRole((prev) => {
        if (!prev) return null;
        return list.find((r) => r.id === prev.id) || null;
      });
    } catch (err: any) {
      toast.error(err.message || 'Không thể tải danh sách vai trò động');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSelectRole = async (role: DynamicRoleWithCounts) => {
    setSelectedRole(role);
    setEditDisplayName(role.displayName || '');
    setEditDescription(role.description || '');
    setEditPriority(role.priority ?? 0);
    setLoadingPerms(true);
    try {
      const perms = await api.getRolePermissions(role.id);
      const ids = (Array.isArray(perms) ? perms : []).map((p) => p.id).sort();
      setRolePermissionIds(ids);
      setOriginalPermissionIds(ids);
    } catch (err: any) {
      toast.error(err.message || 'Không thể tải quyền của vai trò');
      setRolePermissionIds([]);
      setOriginalPermissionIds([]);
    } finally {
      setLoadingPerms(false);
    }
  };

  const permissionsByCategory = useMemo(() => {
    const groups: Record<string, Permission[]> = {};
    for (const p of allPermissions) {
      const cat = p.category || 'Khác';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(p);
    }
    return groups;
  }, [allPermissions]);

  const togglePermissionId = (permId: string) => {
    setRolePermissionIds((prev) =>
      prev.includes(permId) ? prev.filter((id) => id !== permId) : [...prev, permId],
    );
  };

  const hasChanges = Boolean(
    selectedRole &&
      (editDisplayName !== (selectedRole.displayName || '') ||
        editDescription !== (selectedRole.description || '') ||
        editPriority !== (selectedRole.priority ?? 0) ||
        JSON.stringify([...rolePermissionIds].sort()) !==
          JSON.stringify([...originalPermissionIds].sort())),
  );

  const handleCreateRole = async () => {
    if (!newRole.name.trim() || !newRole.displayName.trim()) {
      toast.error('Vui lòng nhập mã vai trò và tên hiển thị');
      return;
    }
    setCreating(true);
    try {
      const created = await api.createRole({
        name: newRole.name.trim(),
        displayName: newRole.displayName.trim(),
        description: newRole.description.trim() || undefined,
        priority: Number(newRole.priority) || 0,
      });
      toast.success(`Đã tạo vai trò "${created.displayName}"`);
      setShowCreate(false);
      setNewRole({ name: '', displayName: '', description: '', priority: 10 });
      await loadData();
      await handleSelectRole(created);
      onRolesChanged?.();
    } catch (err: any) {
      toast.error(err.message || 'Không thể tạo vai trò động');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveRole = async () => {
    if (!selectedRole || saving) return;
    setSaving(true);
    try {
      await api.updateRole(selectedRole.id, {
        displayName: editDisplayName.trim() || selectedRole.displayName,
        description: editDescription.trim(),
        priority: Number(editPriority) || 0,
      });
      await api.setRolePermissions(selectedRole.id, rolePermissionIds);
      toast.success('Đã lưu cấu hình vai trò động');
      setOriginalPermissionIds([...rolePermissionIds].sort());
      await loadData();
      onRolesChanged?.();
    } catch (err: any) {
      toast.error(err.message || 'Không thể lưu vai trò động');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (role: DynamicRoleWithCounts) => {
    setSaving(true);
    try {
      const nextActive = !role.isActive;
      await api.updateRole(role.id, { isActive: nextActive });
      toast.success(
        nextActive
          ? `Đã kích hoạt lại vai trò "${role.displayName}"`
          : `Đã vô hiệu hóa vai trò "${role.displayName}"`,
      );
      await loadData();
      onRolesChanged?.();
    } catch (err: any) {
      toast.error(err.message || 'Không thể cập nhật trạng thái vai trò');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivateRole = async (role: DynamicRoleWithCounts) => {
    if (!confirm(`Vô hiệu hóa vai trò "${role.displayName}" (${role.name})?`)) return;
    setSaving(true);
    try {
      await api.deleteRole(role.id);
      toast.success(`Đã vô hiệu hóa vai trò "${role.displayName}"`);
      await loadData();
      onRolesChanged?.();
    } catch (err: any) {
      toast.error(err.message || 'Không thể vô hiệu hóa vai trò');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">
            Quản trị Vai trò động (Dynamic Roles)
          </h2>
          <p className="text-sm text-gray-500">
            Tạo vai trò động, cấu hình quyền chi tiết và bật/tắt hiệu lực theo thời gian thực.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
        >
          <Plus className="h-4 w-4" />
          Tạo vai trò động
        </button>
      </div>

      {showCreate && (
        <div className="rounded-xl border border-primary-200 bg-primary-50/40 p-5">
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Tạo vai trò động mới</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Mã vai trò *
              </label>
              <input
                type="text"
                value={newRole.name}
                onChange={(e) => setNewRole({ ...newRole, name: e.target.value })}
                placeholder="VD: QA-READ-PROJECT"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Tên hiển thị *
              </label>
              <input
                type="text"
                value={newRole.displayName}
                onChange={(e) => setNewRole({ ...newRole, displayName: e.target.value })}
                placeholder="VD: Xem dự án (QA)"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Mô tả</label>
              <input
                type="text"
                value={newRole.description}
                onChange={(e) => setNewRole({ ...newRole, description: e.target.value })}
                placeholder="Mô tả phạm vi quyền của vai trò"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Độ ưu tiên</label>
              <input
                type="number"
                value={newRole.priority}
                onChange={(e) => setNewRole({ ...newRole, priority: Number(e.target.value) })}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateRole}
              className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              Tạo vai trò
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Role List */}
        <div className="min-w-0 lg:col-span-4">
          <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
            <div className="border-b bg-gray-50 px-4 py-3">
              <h3 className="font-semibold text-gray-900">
                Danh sách vai trò ({roles.length})
              </h3>
            </div>
            <div className="max-h-[600px] divide-y overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-primary-600" />
                </div>
              ) : roles.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-gray-500">
                  Chưa có vai trò động nào
                </div>
              ) : (
                roles.map((role) => (
                  <div
                    key={role.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleSelectRole(role)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        void handleSelectRole(role);
                      }
                    }}
                    className={`cursor-pointer px-4 py-3 transition-colors ${
                      selectedRole?.id === role.id ? 'bg-primary-50' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-gray-900 truncate">{role.displayName}</p>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                          role.isActive
                            ? 'bg-green-100 text-green-700'
                            : 'bg-gray-200 text-gray-600'
                        }`}
                      >
                        {role.isActive ? 'Đang bật' : 'Vô hiệu hóa'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-mono text-gray-500">{role.name}</p>
                    <div className="mt-1.5 flex items-center gap-3 text-xs text-gray-500">
                      <span>{role._count?.permissions ?? 0} quyền</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {role._count?.users ?? 0} người dùng
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Role Detail */}
        <div className="min-w-0 lg:col-span-8">
          {selectedRole ? (
            <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-gray-50 px-6 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-gray-900">
                      {selectedRole.displayName}
                    </h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                        selectedRole.isActive
                          ? 'bg-green-100 text-green-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {selectedRole.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-gray-500 mt-0.5">{selectedRole.name}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleToggleActive(selectedRole)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium ${
                      selectedRole.isActive
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-green-200 bg-green-50 text-green-800 hover:bg-green-100'
                    }`}
                  >
                    <Power className="h-4 w-4" />
                    {selectedRole.isActive ? 'Vô hiệu hóa' : 'Kích hoạt lại'}
                  </button>
                  {selectedRole.isActive && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDeactivateRole(selectedRole)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-4 w-4" />
                      Gỡ hiệu lực
                    </button>
                  )}
                  {hasChanges && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveRole()}
                      className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
                    >
                      {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Lưu vai trò
                    </button>
                  )}
                </div>
              </div>

              <div className="p-6 space-y-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">
                      Tên hiển thị
                    </label>
                    <input
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Mô tả</label>
                    <input
                      type="text"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Độ ưu tiên</label>
                    <input
                      type="number"
                      value={editPriority}
                      onChange={(e) => setEditPriority(Number(e.target.value))}
                      className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    />
                  </div>
                </div>

                <div>
                  <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-700">
                    <Shield className="h-4 w-4 text-primary-600" />
                    Quyền thuộc vai trò ({rolePermissionIds.length}/{allPermissions.length})
                  </h4>
                  {loadingPerms ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="h-6 w-6 animate-spin text-primary-600" />
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {Object.entries(permissionsByCategory).map(([category, perms]) => (
                        <div key={category} className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                            {category}
                          </p>
                          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            {perms.map((perm) => {
                              const checked = rolePermissionIds.includes(perm.id);
                              return (
                                <label
                                  key={perm.id}
                                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition-colors ${
                                    checked
                                      ? 'border-primary-500 bg-primary-50'
                                      : 'border-gray-200 hover:border-gray-300'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => togglePermissionId(perm.id)}
                                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-medium text-gray-900">
                                      {perm.displayName}
                                    </span>
                                    <code className="block text-xs text-gray-500">{perm.key}</code>
                                    {perm.description && (
                                      <span className="mt-0.5 block text-xs text-gray-500">
                                        {perm.description}
                                      </span>
                                    )}
                                  </span>
                                  {checked && <Check className="h-4 w-4 shrink-0 text-primary-600" />}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border bg-white p-12 text-center shadow-sm">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
                <Shield className="h-8 w-8 text-gray-400" />
              </div>
              <h3 className="text-base font-medium text-gray-900 mb-2">Chọn vai trò động</h3>
              <p className="text-sm text-gray-500">
                Chọn một vai trò bên trái để gán quyền hoặc bấm &quot;Tạo vai trò động&quot; để thêm mới.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
