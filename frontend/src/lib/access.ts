import type { Capabilities } from './workflow-types';
import type { User } from './types';
import { SHORT_HOME } from './procurement';

/** Những gì cần biết về một tài khoản để suy ra quyền; trang phân quyền dùng cùng kiểu này để xem trước. */
export type Account = Pick<User, 'role'> & Partial<Pick<User, 'permissions' | 'canApprove' | 'isInvestor' | 'isContractor'>>;

export interface Access {
  admin: boolean; projects: boolean; short: boolean; full: boolean; approve: boolean;
  /** Người lập hồ sơ phía chủ đầu tư: có ít nhất một luồng để làm việc. */
  maker: boolean; contractor: boolean; monitor: boolean; configure: boolean; logs: boolean; security: boolean; any: boolean;
}

export const FULL_HOME = '/dashboard/mua-sam/tren-100tr';
/** Biểu mẫu của từng giai đoạn, mở từ trang luồng gói thầu trên 100 triệu. */
export const FULL_ROOTS = ['/dashboard/mua-sam/thiet-bi', '/dashboard/mua-sam/khlcnt', '/dashboard/lua-chon-nha-thau', '/dashboard/thanh-toan'];
export const RECORDS_HOME = '/dashboard/kho-van-ban';
export const LOGS_HOME = '/dashboard/quan-ly/nhat-ky-van-hanh';
export const SECURITY_HOME = '/dashboard/quan-ly/giam-sat-an-ninh';
const CONFIG_PERMISSIONS = ['template:manage', 'workflow:design', 'workflow:design-project', 'workflow:publish'];

/** Nơi duy nhất đổi quyền thành thứ người dùng thấy. Máy chủ vẫn kiểm tra lại từng yêu cầu. */
export function accessOf(account: Account): Access {
  const admin = account.role === 'ADMIN';
  const granted = account.permissions || [];
  const has = (key: string) => admin || granted.includes(key);
  // Tài khoản Chủ đầu tư cũ chưa được cấp quyền chi tiết thì giữ đủ các luồng như trước.
  const legacy = granted.length === 0 && !!account.isInvestor;
  const projects = has('feature:projects') || legacy;
  const short = has('feature:book-procurement') || legacy;
  const full = has('feature:equipment-procurement') || legacy;
  const approve = admin || !!account.canApprove || has('approval:review') || has('approval:final');
  const contractor = !admin && !!account.isContractor;
  const monitor = has('dossier:monitor');
  const configure = CONFIG_PERMISSIONS.some(has);
  const logs = has('log:read');
  const security = has('security:monitor');
  const maker = projects || short || full;
  return { admin, projects, short, full, approve, maker, contractor, monitor, configure, logs, security, any: maker || approve || contractor || monitor || configure || logs || security };
}

export type MenuKey = 'home' | 'approve' | 'projects' | 'short' | 'full' | 'bids' | 'contracts' | 'contractor-cases' | 'monitor' | 'records' | 'flows' | 'library' | 'users' | 'permissions' | 'security-log' | 'operation-log' | 'security-monitor';
export interface MenuItem { key: MenuKey; label: string; href: string; group?: 'system'; bottom?: boolean }

/** Các mục menu một tài khoản nhìn thấy, theo đúng thứ tự hiện ra. */
export function menuOf(access: Access, options: { contractorView?: boolean; workflow?: Pick<Capabilities, 'admin' | 'contractor'> | null } = {}): MenuItem[] {
  const { contractorView = false, workflow } = options;
  const items: MenuItem[] = [];
  const add = (when: boolean | undefined, item: MenuItem) => { if (when) items.push(item); };
  const work = access.maker && !contractorView;
  add(access.maker || access.contractor, { key: 'home', label: 'Tổng quan', href: '/dashboard' });
  if (contractorView) {
    add(access.contractor, { key: 'bids', label: 'Tham dự đấu thầu', href: '/dashboard/nha-thau/tham-du-dau-thau' });
    add(access.contractor, { key: 'contracts', label: 'Quản lý hợp đồng', href: '/dashboard/hop-dong' });
    add(access.contractor && workflow?.contractor, { key: 'contractor-cases', label: 'Hồ sơ dự thầu', href: '/dashboard/ho-so-quy-trinh' });
  }
  add(access.approve, { key: 'approve', label: 'Phê duyệt', href: '/dashboard/phe-duyet' });
  add(work && access.projects, { key: 'projects', label: 'Quản lý dự án', href: '/dashboard/du-an' });
  // Quản trị viên sửa quy trình ở "Mẫu và quy trình"; lập hồ sơ là việc của người được giao luồng.
  add(work && access.short && !access.admin, { key: 'short', label: 'Gói thầu dưới 100 triệu', href: SHORT_HOME });
  add(work && access.full && !access.admin, { key: 'full', label: 'Gói thầu trên 100 triệu', href: FULL_HOME });
  add(access.monitor && !contractorView, { key: 'monitor', label: 'Theo dõi hồ sơ', href: '/dashboard/ho-so-quy-trinh' });
  add(access.admin || (access.configure && (workflow === undefined || workflow?.admin)), { key: 'flows', label: 'Mẫu và quy trình', href: '/dashboard/quan-ly/quy-trinh', group: 'system' });
  add(access.admin, { key: 'users', label: 'Quản lý người dùng', href: '/dashboard/quan-ly/nguoi-dung', group: 'system' });
  add(access.admin, { key: 'permissions', label: 'Quản lý phân quyền', href: '/dashboard/quan-ly/phan-quyen', group: 'system' });
  add(access.admin, { key: 'library', label: 'Thư viện văn bản', href: '/dashboard/admin/thu-vien-van-ban', group: 'system' });
  add(access.security, { key: 'security-monitor', label: 'Giám sát an ninh', href: SECURITY_HOME, group: 'system' });
  add(access.logs, { key: 'operation-log', label: 'Nhật ký vận hành', href: LOGS_HOME, group: 'system' });
  add(access.admin, { key: 'security-log', label: 'Nhật ký bảo mật', href: '/dashboard/quan-ly/nhat-ky-bao-mat', group: 'system' });
  add(work, { key: 'records', label: 'Quản lý hồ sơ', href: RECORDS_HOME, bottom: true });
  return items;
}

const under = (pathname: string, ...roots: string[]) => roots.some((root) => pathname === root || pathname.startsWith(`${root}/`));

/** Đường dẫn nào được mở. Đi cùng menuOf: mục nào hiện trên menu thì đường dẫn đó phải mở được. */
export function canOpenRoute(access: Access, pathname: string): boolean {
  if (under(pathname, '/dashboard/bao-mat')) return true;
  if (!access.any) return pathname === '/dashboard';
  if (under(pathname, '/dashboard/quan-ly/quy-trinh')) return access.configure;
  if (under(pathname, LOGS_HOME)) return access.logs;
  if (under(pathname, SECURITY_HOME)) return access.security;
  if (under(pathname, '/dashboard/quan-ly', '/dashboard/admin')) return access.admin;
  if (pathname === '/dashboard/ho-so-quy-trinh') return access.monitor || access.contractor;
  // Từng hồ sơ: máy chủ quyết định ai đọc được, ở đây chỉ không chặn nhầm người thẩm định và phê duyệt.
  if (pathname.startsWith('/dashboard/ho-so-quy-trinh/') || pathname.startsWith(`${SHORT_HOME}/`)) return access.any;
  if (under(pathname, '/dashboard/nha-thau', '/dashboard/hop-dong')) return access.contractor;
  if (access.admin) return true;
  // Người lập vẫn mở được hồ sơ của mình bị trả lại qua liên kết ở Tổng quan và thông báo, dù menu không có mục Phê duyệt.
  if (under(pathname, '/dashboard/phe-duyet', '/dashboard/approvals', '/dashboard/quyet-dinh-phe-duyet')) return access.approve || access.maker;
  if (under(pathname, '/dashboard/du-an')) return access.projects;
  if (under(pathname, SHORT_HOME, '/dashboard/mua-sam/sach', '/dashboard/mua-sam/dat-sach')) return access.short;
  if (under(pathname, FULL_HOME, '/dashboard/mua-sam/thiet-bi', '/dashboard/mua-sam/du-toan')) return access.full;
  if (under(pathname, '/dashboard/mua-sam/khlcnt', '/dashboard/lua-chon-nha-thau', '/dashboard/thanh-toan')) return access.short || access.full;
  if (pathname === '/dashboard') return access.maker || access.contractor;
  return access.maker;
}

export function firstRoute(access: Access): string {
  if (access.admin) return '/dashboard';
  if (access.maker) return '/dashboard';
  if (access.approve) return '/dashboard/phe-duyet';
  if (access.contractor) return '/dashboard/nha-thau/tham-du-dau-thau';
  if (access.configure) return '/dashboard/quan-ly/quy-trinh';
  if (access.security) return SECURITY_HOME;
  if (access.logs) return LOGS_HOME;
  if (access.monitor) return '/dashboard/ho-so-quy-trinh';
  return '/dashboard';
}

/** Nhóm quyền bằng tiếng Việt cho trang phân quyền. */
export const PERMISSION_GROUPS: Array<{ title: string; hint: string; match: (key: string) => boolean }> = [
  { title: 'Lập hồ sơ', hint: 'Mở các luồng làm việc trên menu và cho lập hồ sơ', match: (key) => key.startsWith('feature:') || /^(doc|budget|plan|lcnt|payment|datsach):(create|submit|edit|update|delete|delegate)$/.test(key) },
  { title: 'Thẩm định và phê duyệt', hint: 'Hiện mục Phê duyệt và cho xử lý hồ sơ được giao', match: (key) => key.startsWith('approval:') || /:(approve|review|reject)$/.test(key) },
  { title: 'Xem hồ sơ và theo dõi', hint: 'Đọc, không sửa', match: (key) => key === 'dossier:monitor' || (/:(read|view|export)$/.test(key) && !/^(user|admin|log|security|audit)/.test(key)) },
  { title: 'Mẫu và quy trình', hint: 'Sửa mẫu Word, bước, trường và tệp đính kèm của hai luồng gói thầu', match: (key) => /^(template|workflow):/.test(key) },
  { title: 'Quản trị hệ thống', hint: 'Tài khoản, nhật ký và toàn quyền', match: () => true },
];
export function groupPermissions<T extends { key: string }>(items: T[]): Array<{ title: string; hint: string; items: T[] }> {
  const rest = [...items];
  return PERMISSION_GROUPS.map(({ title, hint, match }) => {
    const mine = rest.filter((item) => match(item.key));
    mine.forEach((item) => rest.splice(rest.indexOf(item), 1));
    return { title, hint, items: mine };
  }).filter((group) => group.items.length);
}
