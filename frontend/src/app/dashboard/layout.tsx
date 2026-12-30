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
import { accessOf, canOpenRoute, FULL_HOME, FULL_ROOTS, firstRoute } from '@/lib/access';
import { warmOnlyOffice } from '@/lib/onlyoffice-loader';

const routeLabels: Record<string, string> = {
  dashboard: 'Tổng quan',
  'du-an': 'Quản lý dự án',
  'mua-sam': 'Mua sắm',
  sach: 'Thầu sách (dự án cũ)',
  'thiet-bi': 'Gói thầu trên 100 triệu',
  'duoi-100tr': 'Gói thầu dưới 100 triệu',
  'dat-sach': 'Đặt sách',
  'du-toan': 'Phê duyệt dự toán',
  khlcnt: 'Phê duyệt KHLCNT',
  'lua-chon-nha-thau': 'Lựa chọn nhà thầu',
  'thanh-toan': 'Thanh toán',
  'hop-dong': 'Quản lý hợp đồng',
  'nha-thau': 'Không gian nhà thầu',
  'tham-du-dau-thau': 'Tham dự đấu thầu',
  'kho-van-ban': 'Quản lý hồ sơ',
  'tren-100tr': 'Gói thầu trên 100 triệu',
  'phe-duyet': 'Phê duyệt',
  'quan-ly': 'Quản lý hệ thống',
  admin: 'Quản trị',
  'nguoi-dung': 'Người dùng',
  'nhat-ky-bao-mat': 'Nhật ký bảo mật',
  'bao-mat': 'Bảo mật tài khoản',
  'phan-quyen': 'Phân quyền',
  'vai-tro': 'Vai trò',
  roles: 'Vai trò',
  'thu-vien-van-ban': 'Thư viện văn bản',
  'quy-trinh': 'Mẫu và quy trình',
  'ho-so-quy-trinh': 'Theo dõi hồ sơ',
  'nhat-ky-van-hanh': 'Nhật ký vận hành',
  'giam-sat-an-ninh': 'Giám sát an ninh',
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
      label: routeLabels[segment] || (isDynamicId ? (segments[index - 1] === 'quy-trinh' ? 'Thiết kế quy trình' : 'Chi tiết hồ sơ') : segment),
    };
  });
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
  const access = useMemo(() => (user ? accessOf(user) : null), [user]);
  // Các màn hình của từng giai đoạn quay về đúng dự án đang làm.
  const [fullHome, setFullHome] = useState(FULL_HOME);
  useEffect(() => { const project = sessionStorage.getItem('du-an-tren-100tr'); setFullHome(project ? `${FULL_HOME}?project=${project}` : FULL_HOME); }, [pathname]);
  const routeAllowed = !!access && canOpenRoute(access, pathname);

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
    if (!profileReady || !access || routeAllowed) return;
    router.replace(firstRoute(access));
  }, [access, profileReady, routeAllowed, router]);

  // Bộ xem tài liệu nặng hơn 10 MB: nạp sẵn lúc rảnh để lần mở tệp đầu tiên không phải chờ.
  const opensFiles = !!access && (access.maker || access.approve || access.contractor || access.admin);
  useEffect(() => (profileReady && opensFiles ? warmOnlyOffice() : undefined), [profileReady, opensFiles]);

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

  if (!access?.any && !pathname.startsWith('/dashboard/bao-mat')) {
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

        <main className="min-w-0 flex-1 scroll-pb-28 overflow-y-auto bg-[#F7F7F8]">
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
            {access?.full && !access.admin && FULL_ROOTS.some((root) => pathname.startsWith(root)) && <Link href={fullHome} className="mb-3 inline-block text-sm font-semibold text-primary-800 hover:underline">← Gói thầu trên 100 triệu</Link>}
            {children}
          </div>
        </main>
      </div>

      <NotificationPanel isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
