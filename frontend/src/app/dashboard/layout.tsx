'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, ChevronRight, Landmark, Menu } from 'lucide-react';
import { useAuthStore } from '@/lib/store';
import { api } from '@/lib/api';
import { Sidebar } from '@/components/Sidebar';
import NotificationPanel from '@/components/NotificationPanel';
import { ProjectChat } from '@/components/ProjectChat';
import { User } from '@/lib/types';

const routeLabels: Record<string, string> = {
  dashboard: 'Tổng quan',
  'du-an': 'Quản lý dự án',
  'mua-sam': 'Mua sắm',
  sach: 'Thầu sách',
  'thiet-bi': 'Thầu thiết bị',
  'dat-sach': 'Đặt sách',
  'du-toan': 'Phê duyệt dự toán',
  khlcnt: 'Phê duyệt KHLCNT',
  'lua-chon-nha-thau': 'Lựa chọn nhà thầu',
  'thanh-toan': 'Thanh toán',
  'hop-dong': 'Quản lý hợp đồng',
  'nha-thau': 'Không gian nhà thầu',
  'tham-du-dau-thau': 'Tham dự đấu thầu',
  'kho-van-ban': 'Kho văn bản',
  'phe-duyet': 'Phê duyệt',
  'quan-ly': 'Quản lý hệ thống',
  admin: 'Quản trị',
  'nguoi-dung': 'Người dùng',
  'nhat-ky-bao-mat': 'Nhật ký bảo mật',
  'bao-mat': 'Bảo mật tài khoản',
  'phan-quyen': 'Phân quyền',
  'vai-tro': 'Vai trò động',
  roles: 'Vai trò động',
  'thu-vien-van-ban': 'Thư viện văn bản',
  approvals: 'Phê duyệt',
  documents: 'Văn bản',
  step: 'Bước nghiệp vụ',
};

function getBreadcrumbs(pathname: string) {
  const segments = pathname.split('/').filter(Boolean);
  return segments.map((segment, index) => {
    const isDynamicId = !routeLabels[segment] && index > 0;
    return {
      key: `${segment}-${index}`,
      label: routeLabels[segment] || (isDynamicId ? 'Chi tiết hồ sơ' : segment),
    };
  });
}

function hasPermission(user: User, permission: string) {
  return !!user.permissions?.includes(permission);
}

function hasAnyBusinessAccess(user: User) {
  if (user.role === 'ADMIN') return true;
  if (
    hasPermission(user, 'approval:review') ||
    hasPermission(user, 'approval:final') ||
    user.canApprove
  ) {
    return true;
  }
  if (
    hasPermission(user, 'feature:projects') ||
    hasPermission(user, 'feature:book-procurement') ||
    hasPermission(user, 'feature:equipment-procurement') ||
    user.isInvestor ||
    user.isContractor
  ) {
    return true;
  }
  return false;
}

function firstAllowedRoute(user: User) {
  if (user.role === 'ADMIN') return '/dashboard';
  if (
    hasPermission(user, 'approval:review') ||
    hasPermission(user, 'approval:final') ||
    user.canApprove
  ) {
    return '/dashboard/phe-duyet';
  }
  if (hasPermission(user, 'feature:projects') || user.isInvestor) {
    return '/dashboard/du-an';
  }
  if (hasPermission(user, 'feature:book-procurement')) {
    return '/dashboard/mua-sam/sach/dat-sach';
  }
  if (hasPermission(user, 'feature:equipment-procurement')) {
    return '/dashboard/mua-sam/thiet-bi/du-toan';
  }
  if (user.isContractor) return '/dashboard/nha-thau/tham-du-dau-thau';
  return '/dashboard';
}

function canOpenRoute(user: User, pathname: string) {
  if (pathname === '/dashboard/bao-mat' || pathname.startsWith('/dashboard/bao-mat/')) return true;
  const isManagementRoute = /^\/dashboard\/(admin|quan-ly)(\/|$)/.test(pathname);
  if (user.role === 'ADMIN') return pathname === '/dashboard' || isManagementRoute;
  if (isManagementRoute) return false;
  if (!hasAnyBusinessAccess(user)) return pathname === '/dashboard';
  const canApprove =
    !!user.canApprove ||
    hasPermission(user, 'approval:review') ||
    hasPermission(user, 'approval:final');
  const canProjects =
    hasPermission(user, 'feature:projects') ||
    ((user.permissions?.length || 0) === 0 && !!user.isInvestor);
  const canBook =
    hasPermission(user, 'feature:book-procurement') ||
    ((user.permissions?.length || 0) === 0 && !!user.isInvestor);
  const canEquipment =
    hasPermission(user, 'feature:equipment-procurement') ||
    ((user.permissions?.length || 0) === 0 && !!user.isInvestor);

  if (
    pathname.startsWith('/dashboard/phe-duyet') ||
    pathname.startsWith('/dashboard/approvals')
  ) {
    // Người tạo không cần quyền duyệt nhưng vẫn phải vào được hồ sơ đang bị
    // trả lại để sửa, gửi lại hoặc trả tiếp về người gửi trước đó.
    return canApprove || canProjects || canBook || canEquipment;
  }
  if (pathname.startsWith('/dashboard/du-an')) return canProjects;
  if (pathname.startsWith('/dashboard/mua-sam/sach')) return canBook;
  if (pathname.startsWith('/dashboard/mua-sam/dat-sach')) return canBook;
  if (pathname.startsWith('/dashboard/mua-sam/thiet-bi')) return canEquipment;
  if (pathname.startsWith('/dashboard/mua-sam/du-toan')) return canEquipment;
  if (
    pathname.startsWith('/dashboard/mua-sam/khlcnt') ||
    pathname.startsWith('/dashboard/lua-chon-nha-thau') ||
    pathname.startsWith('/dashboard/thanh-toan')
  ) {
    return canBook || canEquipment;
  }
  if (pathname.startsWith('/dashboard/nha-thau') || pathname.startsWith('/dashboard/hop-dong')) {
    return !!user.isContractor;
  }
  if (pathname === '/dashboard') {
    return canProjects || canBook || canEquipment || !!user.isContractor;
  }
  return canProjects || canBook || canEquipment;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isLoading, hydrate, setUser, logout } = useAuthStore();
  const [notifOpen, setNotifOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [profileError, setProfileError] = useState(false);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const breadcrumbs = useMemo(() => getBreadcrumbs(pathname), [pathname]);
  const routeAllowed = !!user && canOpenRoute(user, pathname);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  useEffect(() => {
    if (isLoading || !user) return;

    let cancelled = false;
    setProfileError(false);
    api
      .getProfile()
      .then((profile) => {
        if (!cancelled) {
          setUser(profile);
          setProfileReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          if (localStorage.getItem('token')) setProfileError(true);
          else { logout(); router.replace('/login'); }
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isLoading, user?.id, logout, router, setUser, profileAttempt]);

  useEffect(() => {
    if (!profileReady || !user) return;
    const target = firstAllowedRoute(user);
    if (pathname === '/dashboard' && target === '/dashboard/phe-duyet') {
      router.replace(target);
      return;
    }
    if (!routeAllowed) {
      router.replace(target);
    }
  }, [pathname, profileReady, routeAllowed, router, user]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  // TCVN 14423:2026 4.5.2.2a & 4.12.2.4d: Auto-logout on inactivity (5m ADMIN / 15m USER)
  const lastActivityRef = useRef<number>(Date.now());
  useEffect(() => {
    if (!user) return;
    const timeoutMs = (user.idleTimeoutSeconds || (user.role === 'ADMIN' ? 300 : 900)) * 1000;
    lastActivityRef.current = Date.now();
    let lastTouch = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch > 1000) {
        lastActivityRef.current = now;
        lastTouch = now;
      }
    };
    const events: Array<keyof WindowEventMap> = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        window.clearInterval(timer);
        api.logout().catch(() => {});
        logout();
        router.replace('/login?reason=idle');
      }
    }, 10_000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onActivity));
      window.clearInterval(timer);
    };
  }, [user?.id, user?.role, user?.idleTimeoutSeconds, logout, router]);

  if (profileError) return <main className="mx-auto mt-12 max-w-lg rounded-lg border bg-white p-6" role="alert">
    <h1>Không thể tải thông tin tài khoản</h1>
    <button type="button" className="btn-primary mt-4" onClick={() => setProfileAttempt(value => value + 1)}>Thử lại</button>
  </main>;

  if (isLoading || (user && (!profileReady || !routeAllowed))) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F7F8]" role="status" aria-label="Đang tải hệ thống">
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-primary-100 border-t-primary-700" />
      </div>
    );
  }

  if (!user) return null;

  if (!hasAnyBusinessAccess(user) && !pathname.startsWith('/dashboard/bao-mat')) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F7F8] p-4">
        <div className="w-full max-w-md rounded-2xl border border-[#E4E7EC] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Landmark className="h-7 w-7" />
          </div>
          <h1 className="text-lg font-bold text-[#1F2328]">
            Tài khoản chưa được cấp quyền nghiệp vụ
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#667085]">
            Xin chào <strong className="text-[#344054]">{user.name}</strong> ({user.email}).
            Tài khoản của bạn hiện chưa được phân quyền chức năng nào. Vui lòng liên hệ Quản trị viên để được cấp quyền truy cập.
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => setProfileAttempt((v) => v + 1)}
              className="btn-secondary"
            >
              Kiểm tra lại quyền
            </button>
            <button
              type="button"
              onClick={() => {
                api.logout().catch(() => {});
                logout();
                router.replace('/login');
              }}
              className="btn-primary"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F7F7F8]">
      {sidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 cursor-default bg-slate-950/30 lg:hidden"
          aria-label="Đóng menu điều hướng"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <Sidebar
        onOpenNotifications={() => setNotifOpen(true)}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="z-20 flex h-16 shrink-0 items-center justify-between border-b border-[#E4E7EC] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#D0D5DD] text-[#475467] hover:bg-[#F7F7F8] lg:hidden"
              aria-label="Mở menu điều hướng"
              aria-expanded={sidebarOpen}
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Đường dẫn trang" className="min-w-0">
              <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                {breadcrumbs.map((item, index) => {
                  const isLast = index === breadcrumbs.length - 1;
                  return (
                    <li key={item.key} className="flex min-w-0 items-center gap-1.5">
                      {index > 0 && <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#98A2B3]" />}
                      <span
                        className={`truncate ${
                          isLast ? 'font-semibold text-[#344054]' : 'hidden text-[#667085] sm:inline'
                        }`}
                        aria-current={isLast ? 'page' : undefined}
                      >
                        {item.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3 text-sm font-medium text-[#475467]">
            <Landmark className="hidden h-4 w-4 text-primary-700 md:block" />
            <span className="hidden md:block">Môi trường nghiệp vụ nội bộ</span>
            {user.role !== 'ADMIN' && <ProjectChat />}
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-y-auto bg-[#F7F7F8]">
          {(user.mustChangePassword || user.passwordExpired) && !pathname.startsWith('/dashboard/bao-mat') && (
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 sm:px-6">
              <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  {user.mustChangePassword
                    ? 'Tài khoản cần đổi mật khẩu mới theo chính sách bảo mật.'
                    : 'Mật khẩu quản trị đã quá 60 ngày theo quy định TCVN 14423:2026. Vui lòng cập nhật mật khẩu mới.'}
                </span>
                <Link
                  href="/dashboard/bao-mat"
                  className="rounded-md bg-amber-700 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  Đổi mật khẩu ngay
                </Link>
              </div>
            </div>
          )}
          <div className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6 xl:px-7 xl:py-7 pb-24 sm:pb-24 xl:pb-24">
            {children}
          </div>
        </main>
      </div>

      <NotificationPanel isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
