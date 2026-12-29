'use client';

import { useCallback, useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useAuthStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Role } from '@/lib/types';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import NotificationBell from './NotificationBell';
import { useSocket } from '@/lib/socket';
import { useNotificationStore } from '@/lib/notifications';
import {
  BadgeCheck,
  Archive,
  BookOpen,
  ClipboardList,
  FileCheck2,
  FileSearch2,
  ShieldCheck,
  FolderKanban,
  Gavel,
  LayoutDashboard,
  LibraryBig,
  Monitor,
  Settings,
  ShoppingCart,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react';

const roleLabels: Record<Role, string> = {
  ADMIN: 'Quản trị viên',
  USER: 'Người dùng',
};

/* ── SVG Icons ── */
const Icon = {
  dashboard: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
    </svg>
  ),
  project: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 13.5h3.86a2.25 2.25 0 0 1 2.008 1.24l.885 1.77a2.25 2.25 0 0 0 2.007 1.24h1.98a2.25 2.25 0 0 0 2.007-1.24l.885-1.77a2.25 2.25 0 0 1 2.007-1.24h3.86m-18 0h18m-18 0v-7.5A2.25 2.25 0 0 1 4.5 4.5h3.182a2.25 2.25 0 0 1 1.737.822L11.4 7.758a2.25 2.25 0 0 0 1.737.822H19.5A2.25 2.25 0 0 1 21.75 11v2.5m-18 0v4.5A2.25 2.25 0 0 0 6 20.25h12a2.25 2.25 0 0 0 2.25-2.25v-4.5" />
    </svg>
  ),
  device: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 0 1-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0 1 15 18.257V17.25m6-12V15a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 15V5.25M12 3h.008v.008H12V3Zm3.75 0h.008v.008H15.75V3Zm-7.5 0h.008v.008H8.25V3Z" />
    </svg>
  ),
  book: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0 1 12 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 0 1 3 12c0-.778.099-1.533.284-2.253" />
    </svg>
  ),
  clipboard: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
    </svg>
  ),
  users: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 0 0-3.741-.479 3 3 0 0 0-4.518 0 9.094 9.094 0 0 0-3.741.479M15 7.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM19.5 12a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0ZM6.75 12a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0M19.5 17.25c-.015-.03-.032-.058-.05-.087a8.977 8.977 0 0 0-3.412-2.72m3.462 2.807V19.5A1.5 1.5 0 0 1 18 21h-2.25M6.75 14.443a8.977 8.977 0 0 0-3.412 2.72 1.499 1.499 0 0 0-.05.087M1.5 19.5v-2.25A1.5 1.5 0 0 1 3 16h2.25" />
    </svg>
  ),
  shield: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z" />
    </svg>
  ),
  docApproval: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M10.125 2.25h-4.5c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125v-9M10.125 2.25h.375a9 9 0 0 1 9 9v.375M10.125 2.25A3.375 3.375 0 0 1 13.5 5.625v1.5c0 .621.504 1.125 1.125 1.125h1.5a3.375 3.375 0 0 1 3.375 3.375M9 15l2.25 2.25L15 12" />
    </svg>
  ),
  docText: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  ),
  building: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M12.75 21h7.5V10.75M2.25 21h1.5m18 0h-18M2.25 9l4.5-1.636M18.75 3l-1.5.545m0 0-1.5.546M12 7.5l3-1.091M17.25 21v-4.5m0 0v-4.5m0 4.5h3m-3-4.5h3m-6 9h3" />
    </svg>
  ),
  wallet: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75-3h15a2.25 2.25 0 0 0 2.25-2.25V6.75A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25v10.5A2.25 2.25 0 0 0 4.5 19.5Z" />
    </svg>
  ),
  stamp: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.75 3.75 0 0 1 21 12Z" />
    </svg>
  ),
  contract: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
    </svg>
  ),
  bidding: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M14.25 9.75 16.5 12l-7.5 7.5H6.75v-2.25l7.5-7.5Zm0 0 2.25-2.25M14.25 9.75 12 7.5M16.5 12l2.25-2.25M12 7.5l-3-3M6.75 19.5H3" />
    </svg>
  ),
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
  cart: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007ZM8.625 10.5a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm7.5 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
    </svg>
  ),
  library: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.75} stroke="currentColor" className="w-5 h-5">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-16.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-16.25v14.25" />
    </svg>
  ),
};;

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
  const [muaSamOpen, setMuaSamOpen] = useState(
    pathname.startsWith('/dashboard/mua-sam/sach'),
  );
  const [thietBiOpen, setThietBiOpen] = useState(
    pathname.startsWith('/dashboard/mua-sam/thiet-bi'),
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showChangePw, setShowChangePw] = useState(false);
  const [pwForm, setPwForm] = useState({ old: '', new: '', confirm: '' });
  const [pwLoading, setPwLoading] = useState(false);
  const [approvalCount, setApprovalCount] = useState(0);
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

  useEffect(() => {
    const canUseApproval =
      user?.role === 'ADMIN' ||
      user?.canApprove ||
      user?.permissions?.includes('approval:review') ||
      user?.permissions?.includes('approval:final');
    if (!canUseApproval) {
      setApprovalCount(0);
      return;
    }
    api
      .getApprovalPendingCount()
      .then((result) => setApprovalCount(result.count || 0))
      .catch(() => setApprovalCount(0));
  }, [user?.id, user?.role, user?.canApprove, user?.permissions]);

  useEffect(() => {
    if (!user || user.role === 'ADMIN') return;
    const permSet = new Set(user.permissions || []);
    const hasFeat = (key: string) =>
      permSet.has(key) ||
      ((user.permissions?.length || 0) === 0 && !!user.isInvestor);
    const canCDT =
      hasFeat('feature:projects') ||
      hasFeat('feature:book-procurement') ||
      hasFeat('feature:equipment-procurement');
    const canNT = !!user.isContractor;
    if (activeView === 'chu-dau-tu' && !canCDT && canNT) {
      setActiveView('nha-thau');
    } else if (activeView === 'nha-thau' && !canNT && canCDT) {
      setActiveView('chu-dau-tu');
    }
  }, [user, activeView, setActiveView]);

  if (!user) return null;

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

  const isAdmin = user.role === 'ADMIN';
  const permissionSet = new Set(user.permissions || []);
  const hasFeature = (key: string) =>
    isAdmin ||
    permissionSet.has(key) ||
    ((user.permissions?.length || 0) === 0 && !!user.isInvestor);
  const canProjects = hasFeature('feature:projects');
  const canBookProcurement = hasFeature('feature:book-procurement');
  const canEquipmentProcurement = hasFeature('feature:equipment-procurement');
  const canUseApproval =
    isAdmin ||
    !!user.canApprove ||
    permissionSet.has('approval:review') ||
    permissionSet.has('approval:final');
  const canOpenAssignedDossiers =
    canUseApproval ||
    canProjects ||
    canBookProcurement ||
    canEquipmentProcurement;
  const canCDT =
    canProjects ||
    canBookProcurement ||
    canEquipmentProcurement ||
    !!user.isContractor;
  const canNT = !!user.isContractor;
  const canSwitch = !isAdmin && canCDT && canNT;
  const isCDT = isAdmin || (!isAdmin && canCDT && activeView === 'chu-dau-tu');
  const isNT = !isAdmin && canNT && (activeView === 'nha-thau' || (!canCDT && canNT));

  const isActive = (href: string) =>
    pathname === href || (href !== '/dashboard' && pathname.startsWith(href));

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
        {/* Tổng quan */}
        {(canCDT || canNT) && (
          <Link href="/dashboard" className={linkCls('/dashboard')}>
            <LayoutDashboard className="h-[18px] w-[18px]" /><span>Tổng quan</span>
          </Link>
        )}

        {/* Phê duyệt */}
        {canOpenAssignedDossiers && (
          <Link href="/dashboard/phe-duyet" className={linkCls('/dashboard/phe-duyet')}>
            <BadgeCheck className="h-[18px] w-[18px]" />
            <span>Phê duyệt</span>
            {approvalCount > 0 && (
              <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-primary-700 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {approvalCount > 99 ? '99+' : approvalCount}
              </span>
            )}
          </Link>
        )}

        {/* ===== ADMIN NAV ===== */}
        {isAdmin && (
          <>
            {/* Quản lý hệ thống */}
            <div>
              <button
                onClick={() => setQuanLyOpen(!quanLyOpen)}
                className={dropdownCls(quanLyOpen)}
              >
                <span className="flex items-center gap-3">
                  {Icon.gear}<span>Quản lý hệ thống</span>
                </span>
                <span className={`text-[10px] transition-transform ${quanLyOpen ? 'rotate-90' : ''}`}>▶</span>
              </button>
              {quanLyOpen && (
                <div className="ml-6 mt-1 space-y-1 border-l border-[#E4E7EC] pl-3">
                  <Link href="/dashboard/admin/thu-vien-van-ban" className={linkCls('/dashboard/admin/thu-vien-van-ban')}>
                    <LibraryBig className="h-[18px] w-[18px]" /><span>Thư viện văn bản</span>
                  </Link>
                  <Link href="/dashboard/quan-ly/nguoi-dung" className={linkCls('/dashboard/quan-ly/nguoi-dung')}>
                    <UsersRound className="h-[18px] w-[18px]" /><span>Quản lý người dùng</span>
                  </Link>
                  <Link href="/dashboard/quan-ly/phan-quyen" className={linkCls('/dashboard/quan-ly/phan-quyen')}>
                    {Icon.shield}<span>Quản lý phân quyền</span>
                  </Link>
                  <Link href="/dashboard/quan-ly/nhat-ky-bao-mat" className={linkCls('/dashboard/quan-ly/nhat-ky-bao-mat')}>
                    <FileSearch2 className="h-[18px] w-[18px]" /><span>Nhật ký bảo mật</span>
                  </Link>
                </div>
              )}
            </div>
          </>
        )}

        {/* ===== CHỦ ĐẦU TƯ NAV ===== */}
        {isCDT && (
          <>
            {/* Quản lý Dự án */}
            {canProjects && (
              <Link href="/dashboard/du-an" className={linkCls('/dashboard/du-an')}>
                <FolderKanban className="h-[18px] w-[18px]" /><span>Quản lý dự án</span>
              </Link>
            )}

            {/* Thầu Sách - expandable */}
            {canBookProcurement && <div>
              <button
                onClick={() => setMuaSamOpen(prev => {
                  const next = !prev;
                  if (next) { setQuanLyOpen(false); setThietBiOpen(false); }
                  return next;
                })}
                className={dropdownCls(muaSamOpen)}
              >
                <span className="flex items-center gap-3">
                  <BookOpen className="h-[18px] w-[18px]" /><span>Thầu sách</span>
                </span>
                <span className={`text-[10px] transition-transform ${muaSamOpen ? 'rotate-90' : ''}`}>▶</span>
              </button>
              {muaSamOpen && (
                <div className="ml-6 mt-1 space-y-1 border-l border-[#E4E7EC] pl-3">
                  <Link href="/dashboard/mua-sam/sach/dat-sach" className={subLinkCls('/dashboard/mua-sam/sach/dat-sach')}>
                    <ShoppingCart className="h-4 w-4" /><span>Đặt sách</span>
                  </Link>
                  <Link href="/dashboard/mua-sam/sach/du-toan" className={subLinkCls('/dashboard/mua-sam/sach/du-toan')}>
                    <FileCheck2 className="h-4 w-4" /><span>Phê duyệt dự toán</span>
                  </Link>
                  <Link href="/dashboard/mua-sam/sach/khlcnt" className={subLinkCls('/dashboard/mua-sam/sach/khlcnt')}>
                    <ClipboardList className="h-4 w-4" /><span>Phê duyệt KHLCNT</span>
                  </Link>
                  <Link href="/dashboard/lua-chon-nha-thau" className={subLinkCls('/dashboard/lua-chon-nha-thau')}>
                    <Gavel className="h-4 w-4" /><span>Lựa chọn nhà thầu</span>
                  </Link>
                  <Link href="/dashboard/thanh-toan" className={subLinkCls('/dashboard/thanh-toan')}>
                    <WalletCards className="h-4 w-4" /><span>Thanh toán</span>
                  </Link>
                </div>
              )}
            </div>}

            {/* Thầu Thiết Bị - expandable */}
            {canEquipmentProcurement && <div>
              <button
                onClick={() => setThietBiOpen(prev => {
                  const next = !prev;
                  if (next) { setQuanLyOpen(false); setMuaSamOpen(false); }
                  return next;
                })}
                className={dropdownCls(thietBiOpen)}
              >
                <span className="flex items-center gap-3">
                  <Monitor className="h-[18px] w-[18px]" /><span>Thầu thiết bị</span>
                </span>
                <span className={`text-[10px] transition-transform ${thietBiOpen ? 'rotate-90' : ''}`}>▶</span>
              </button>
              {thietBiOpen && (
                <div className="ml-6 mt-1 space-y-1 border-l border-[#E4E7EC] pl-3">
                  <Link href="/dashboard/mua-sam/thiet-bi/du-toan" className={subLinkCls('/dashboard/mua-sam/thiet-bi/du-toan')}>
                    <FileCheck2 className="h-4 w-4" /><span>Phê duyệt dự toán</span>
                  </Link>
                  <Link href="/dashboard/mua-sam/thiet-bi/khlcnt" className={subLinkCls('/dashboard/mua-sam/thiet-bi/khlcnt')}>
                    <ClipboardList className="h-4 w-4" /><span>Phê duyệt KHLCNT</span>
                  </Link>
                  <Link href="/dashboard/lua-chon-nha-thau" className={subLinkCls('/dashboard/lua-chon-nha-thau')}>
                    <Gavel className="h-4 w-4" /><span>Lựa chọn nhà thầu</span>
                  </Link>
                  <Link href="/dashboard/thanh-toan" className={subLinkCls('/dashboard/thanh-toan')}>
                    <WalletCards className="h-4 w-4" /><span>Thanh toán</span>
                  </Link>
                </div>
              )}
            </div>}
          </>
        )}

        {/* ===== NHÀ THẦU NAV ===== */}
        {isNT && (
          <>
            <Link href="/dashboard/nha-thau/tham-du-dau-thau" className={linkCls('/dashboard/nha-thau/tham-du-dau-thau')}>
              {Icon.bidding}<span>Tham dự đấu thầu</span>
            </Link>
            <Link href="/dashboard/hop-dong" className={linkCls('/dashboard/hop-dong')}>
              <FileCheck2 className="h-[18px] w-[18px]" /><span>Quản lý hợp đồng</span>
            </Link>
          </>
        )}

        {(isAdmin || isCDT) && (
          <div
            className="border-t border-[#E4E7EC] pt-3"
            style={{ marginTop: 'auto' }}
          >
            <Link href="/dashboard/kho-van-ban" className={linkCls('/dashboard/kho-van-ban')}>
              <Archive className="h-[18px] w-[18px]" /><span>Kho văn bản</span>
            </Link>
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
