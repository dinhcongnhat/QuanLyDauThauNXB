'use client';

import { ReactNode, useCallback, useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';
import { api } from '@/lib/api';
import { wf } from '@/lib/workflow-api';
import type { Capabilities } from '@/lib/workflow-types';
import { accessOf, FULL_HOME, FULL_ROOTS, menuOf, type MenuItem, type MenuKey } from '@/lib/access';
import { Role } from '@/lib/types';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import NotificationBell from './NotificationBell';
import { useSocket } from '@/lib/socket';
import { useNotificationStore } from '@/lib/notifications';
import {
  BadgeCheck,
  Archive,
  ClipboardList,
  FileCheck2,
  FileSearch2,
  ShieldCheck,
  FolderKanban,
  Gavel,
  LayoutDashboard,
  LibraryBig,
  ListChecks,
  type LucideIcon,
  Monitor,
  Radar,
  ScrollText,
  Settings,
  UsersRound,
  WalletCards,
  Workflow,
  X,
} from 'lucide-react';

const MENU_ICONS: Record<MenuKey, LucideIcon> = {
  home: LayoutDashboard, approve: BadgeCheck, projects: FolderKanban, short: FileCheck2, full: Monitor,
  bids: Gavel, contracts: FileCheck2, 'contractor-cases': Workflow, monitor: ListChecks, records: Archive, flows: Workflow, library: LibraryBig, users: UsersRound, permissions: ShieldCheck,
  'security-log': FileSearch2, 'operation-log': ScrollText, 'security-monitor': Radar,
};

const roleLabels: Record<Role, string> = {
  ADMIN: 'Quản trị viên',
  USER: 'Người dùng',
};

/* ── SVG Icons ── */
const Icon = {
  gear: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.43l-1.003.828c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.43l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 0 1 0-.255c.007-.378-.138-.75-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </svg>
  ),
  switchRole: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
    </svg>
  ),
};

interface SidebarProps {
  onOpenNotifications: () => void;
  isOpen?: boolean;
  onClose?: () => void;
}

export function Sidebar({ onOpenNotifications, isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, activeView, setActiveView } = useAuthStore();
  const [quanLyOpen, setQuanLyOpen] = useState(
    pathname.startsWith('/dashboard/quan-ly') || pathname.startsWith('/dashboard/admin'),
  );
  const access = useMemo(() => (user ? accessOf(user) : null), [user]);
  const [showSettings, setShowSettings] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [pwForm, setPwForm] = useState({ old: '', new: '', confirm: '' });
  const [pwLoading, setPwLoading] = useState(false);
  const [approvalCount, setApprovalCount] = useState(0);
  const [workflow, setWorkflow] = useState<Capabilities | null>(null);
  const addNotification = useNotificationStore(
    (state) => state.addNotification,
  );
  const setUnreadCount = useNotificationStore(
    (state) => state.setUnreadCount,
  );

  const handleApprovalCount = useCallback((count: number) => {
    setApprovalCount(Math.max(0, count));
  }, []);
  const handleNotification = useCallback(
    (notification: Parameters<typeof addNotification>[0]) => {
      addNotification(notification);
    },
    [addNotification],
  );
  const handleUnreadCount = useCallback(
    (count: number) => setUnreadCount(Math.max(0, count)),
    [setUnreadCount],
  );
  useSocket(
    handleNotification,
    handleUnreadCount,
    handleApprovalCount,
  );

  // Mục mới chỉ hiện khi máy chủ báo đã mở; lỗi thì giữ menu như cũ.
  useEffect(() => {
    if (!user?.id) return;
    let live = true;
    wf.capabilities().then((value) => { if (live) setWorkflow(value); }).catch(() => { if (live) setWorkflow(null); });
    return () => { live = false; };
  }, [user?.id]);

  useEffect(() => {
    if (!access?.approve) {
      setApprovalCount(0);
      return;
    }
    api
      .getApprovalPendingCount()
      .then((result) => setApprovalCount(result.count || 0))
      .catch(() => setApprovalCount(0));
  }, [user?.id, access?.approve]);

  useEffect(() => {
    if (!access || access.admin) return;
    if (activeView === 'chu-dau-tu' && !access.maker && access.contractor) {
      setActiveView('nha-thau');
    } else if (activeView === 'nha-thau' && !access.contractor && access.maker) {
      setActiveView('chu-dau-tu');
    }
  }, [access, activeView, setActiveView]);

  if (!user || !access) return null;

  const handleChangePw = async () => {
    if (!pwForm.old || !pwForm.new) { toast.error('Vui lòng điền đầy đủ'); return; }
    if (pwForm.new !== pwForm.confirm) { toast.error('Mật khẩu mới không khớp'); return; }
    if (pwForm.new.length < 12) { toast.error('Mật khẩu tối thiểu 14 ký tự (hoặc 12 ký tự khi bật MFA), gồm chữ hoa, chữ thường, số và ký tự đặc biệt'); return; }
    setPwLoading(true);
    try {
      await api.changePassword(pwForm.old, pwForm.new);
      toast.success('Đổi mật khẩu thành công');
      setShowChangePw(false);
      setPwForm({ old: '', new: '', confirm: '' });
    } catch (err: any) { toast.error(err.message); }
    finally { setPwLoading(false); }
  };

  const handleSwitchRole = () => {
    if (activeView === 'chu-dau-tu') {
      setActiveView('nha-thau');
      router.push('/dashboard/nha-thau/tham-du-dau-thau');
    } else {
      setActiveView('chu-dau-tu');
      router.push('/dashboard');
    }
  };

  const isAdmin = access.admin;
  const canSwitch = !isAdmin && access.maker && access.contractor;
  const isNT = access.contractor && (activeView === 'nha-thau' || !access.maker);
  const isCDT = !isNT && access.maker;
  const items = menuOf(access, { contractorView: isNT, workflow });

  const isActive = (href: string) =>
    pathname === href || (href !== '/dashboard' && pathname.startsWith(href)) || (href === FULL_HOME && FULL_ROOTS.some((root) => pathname.startsWith(root)));

  const linkCls = (href: string) =>
    `flex min-h-10 items-center gap-3 rounded-md border-l-[3px] px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#AEB8C4] ${isActive(href)
      ? 'border-primary-700 bg-primary-100 text-primary-800 font-semibold'
      : 'border-transparent text-[#475467] hover:bg-[#F3F7F9] hover:text-[#2F4858] font-medium'
    }`;

  const roleDisplay = isNT ? 'Nhà thầu' : 'Chủ đầu tư';

  const dropdownCls = (isOpen: boolean) =>
    `flex min-h-10 w-full items-center justify-between rounded-md border-l-[3px] px-3 py-2 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#AEB8C4] ${isOpen
      ? 'border-[#3F5F73] bg-[#F3F7F9] text-[#2F4858] font-semibold'
      : 'border-transparent text-[#475467] hover:bg-[#F3F7F9] hover:text-[#2F4858] font-medium'
    }`;

  const subLinkCls = (href: string) =>
    `grid min-h-10 w-full grid-cols-[18px_minmax(0,1fr)] items-center gap-2.5 whitespace-nowrap rounded-md border-l-[3px] px-3 py-2 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#AEB8C4] ${isActive(href)
      ? 'border-primary-700 bg-primary-100 text-primary-800 font-semibold'
      : 'border-transparent text-[#667085] hover:bg-[#F3F7F9] hover:text-[#2F4858] font-medium'
    }`;

  const link = (item: MenuItem) => {
    const Glyph = MENU_ICONS[item.key];
    return (
      <Link key={item.key} href={item.href} aria-current={isActive(item.href) ? 'page' : undefined} className={item.group ? subLinkCls(item.href) : linkCls(item.href)}>
        <Glyph className={item.group ? 'h-4 w-4' : 'h-[18px] w-[18px]'} /><span>{item.label}</span>
        {item.key === 'approve' && approvalCount > 0 && (
          <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-primary-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
            {approvalCount > 99 ? '99+' : approvalCount}
          </span>
        )}
      </Link>
    );
  };
  const groupOf = (group: MenuItem['group'], label: string, icon: ReactNode, open: boolean, setOpen: (value: boolean) => void) => {
    const children = items.filter((item) => item.group === group);
    return children.length > 0 && (
      <div>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={dropdownCls(open)}>
          <span className="flex items-center gap-3">{icon}<span>{label}</span></span>
          <span aria-hidden className={`text-[10px] transition-transform ${open ? 'rotate-90' : ''}`}>▶</span>
        </button>
        {open && <div className="ml-6 mt-1 space-y-1 border-l border-[#E4E7EC] pl-3">{children.map(link)}</div>}
      </div>
    );
  };

  return (
    <aside
      aria-label="Điều hướng chính"
      className={`fixed inset-y-0 left-0 z-40 flex h-screen w-64 shrink-0 flex-col border-r border-[#E4E7EC] bg-white shadow-[4px_0_18px_rgba(16,24,40,0.06)] transition-transform duration-200 lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 lg:shadow-none ${isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
    >
      {/* ── Header / Logo ── */}
      <div className="border-b border-[#E4E7EC] px-4 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E4E7EC] bg-white p-1">
            <Image src="/logo.png" alt="Biểu trưng Nhà xuất bản" width={38} height={38} className="object-contain" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-bold uppercase leading-tight tracking-[0.04em] text-primary-900">Hệ thống QLĐT</p>
            <p className="mt-1 truncate text-[10px] font-medium text-[#667085]">NXB Chính trị quốc gia Sự thật</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#667085] hover:bg-[#F2F4F7] lg:hidden"
            aria-label="Đóng menu điều hướng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* ── Role indicator ── */}
      {!isAdmin && (isCDT || isNT) && (
        <div className="mx-3 mb-1 mt-3 rounded-md border border-[#E4E7EC] bg-[#FAFAFA] px-3 py-2.5">
          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[#667085]">Không gian làm việc</p>
          <p className="mt-1 text-sm font-semibold text-[#344054]">{roleDisplay}</p>
        </div>
      )}

      {/* ── Navigation ── */}
      <nav className="flex flex-1 flex-col space-y-1 overflow-y-auto px-3 py-3">
        {items.filter((item) => !item.group && !item.bottom).map(link)}
        {access.admin
          ? groupOf('system', 'Quản lý hệ thống', Icon.gear, quanLyOpen, setQuanLyOpen)
          : items.filter((item) => item.group === 'system').map(link)}
        {items.some((item) => item.bottom) && (
          <div className="border-t border-[#E4E7EC] pt-3" style={{ marginTop: 'auto' }}>
            {items.filter((item) => item.bottom).map(link)}
          </div>
        )}
      </nav>

      {/* ── Bottom: User + Role Switch + Settings ── */}
      <div className="border-t border-[#E4E7EC]">
        {canSwitch && (
          <button
            onClick={handleSwitchRole}
            className="group flex w-full items-center gap-3 px-5 py-3 text-sm text-[#475467] hover:bg-primary-50 hover:text-primary-800"
          >
            <span className="text-[#667085] transition-colors group-hover:text-primary-700">{Icon.switchRole}</span>
            <span>Đổi sang <strong>{activeView === 'chu-dau-tu' ? 'Nhà thầu' : 'Chủ đầu tư'}</strong></span>
          </button>
        )}

        <div className="flex items-center gap-3 px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-100 text-sm font-semibold text-primary-800">
            {user.name?.charAt(0) ?? '?'}
          </div>
          <div className="flex-1 min-w-0">
            <p className="truncate text-sm font-medium text-[#1F2328]">{user.name}</p>
            <p className="text-xs text-[#667085]">{roleLabels[user.role]}</p>
          </div>
          <NotificationBell onOpenNotifications={onOpenNotifications} />
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="rounded-md p-1.5 text-[#667085] hover:bg-[#F2F4F7] hover:text-[#344054]"
            title="Cài đặt"
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>
        </div>

        <AnimatePresence>
          {showSettings && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t border-[#E4E7EC]"
            >
              <div className="px-4 py-2 space-y-1">
                <Link
                  href="/dashboard/bao-mat"
                  onClick={() => setShowSettings(false)}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-[#475467] hover:bg-[#F7F7F8]"
                >
                  <ShieldCheck className="w-4 h-4 text-primary-700" />
                  Bảo mật &amp; MFA
                </Link>
                <button
                  onClick={() => { setShowChangePw(true); setPwForm({ old: '', new: '', confirm: '' }); setShowSettings(false); }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-[#475467] hover:bg-[#F7F7F8]"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                    <path fillRule="evenodd" d="M10 1a4.5 4.5 0 0 0-4.5 4.5V9H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-.5V5.5A4.5 4.5 0 0 0 10 1Zm3 8V5.5a3 3 0 1 0-6 0V9h6Z" clipRule="evenodd" />
                  </svg>
                  Đổi mật khẩu
                </button>
                <button
                  onClick={() => { api.logout().catch(() => {}); logout(); router.push('/login'); }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-[#B42318] hover:bg-[#FEF3F2]"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                    <path fillRule="evenodd" d="M3 4.25A2.25 2.25 0 0 1 5.25 2h5.5A2.25 2.25 0 0 1 13 4.25v2a.75.75 0 0 1-1.5 0v-2a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75v11.5c0 .414.336.75.75.75h5.5a.75.75 0 0 0 .75-.75v-2a.75.75 0 0 1 1.5 0v2A2.25 2.25 0 0 1 10.75 18h-5.5A2.25 2.25 0 0 1 3 15.75V4.25Z" clipRule="evenodd" />
                    <path fillRule="evenodd" d="M19 10a.75.75 0 0 0-.75-.75H8.704l1.048-.943a.75.75 0 1 0-1.004-1.114l-2.5 2.25a.75.75 0 0 0 0 1.114l2.5 2.25a.75.75 0 1 0 1.004-1.114l-1.048-.943h9.546A.75.75 0 0 0 19 10Z" clipRule="evenodd" />
                  </svg>
                  Đăng xuất
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Change Password Modal */}
      <AnimatePresence>
        {showChangePw && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={() => setShowChangePw(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="mx-4 w-full max-w-sm rounded-lg border border-[#E4E7EC] bg-white p-6 shadow-xl" onClick={e => e.stopPropagation()}>
              <h3 className="mb-4 text-lg font-semibold">Đổi mật khẩu</h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Mật khẩu hiện tại</label>
                  <input type="password" className="w-full border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    value={pwForm.old} onChange={e => setPwForm({ ...pwForm, old: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Mật khẩu mới</label>
                  <input type="password" className="w-full border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="Tối thiểu 14 ký tự (12 ký tự nếu bật MFA)" value={pwForm.new} onChange={e => setPwForm({ ...pwForm, new: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Xác nhận mật khẩu mới</label>
                  <input type="password" className="w-full border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                    value={pwForm.confirm} onChange={e => setPwForm({ ...pwForm, confirm: e.target.value })} />
                </div>
              </div>
              <div className="flex gap-2 mt-5 justify-end">
                <button onClick={() => setShowChangePw(false)} className="btn-neutral">Hủy</button>
                <button onClick={handleChangePw} disabled={pwLoading}
                  className="btn-primary disabled:opacity-50">
                  {pwLoading ? 'Đang xử lý...' : 'Đổi mật khẩu'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
