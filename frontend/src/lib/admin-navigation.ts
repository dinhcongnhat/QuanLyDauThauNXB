import { LibraryBig, ShieldCheck, UsersRound } from 'lucide-react';

export const adminNavigation = [
  {
    href: '/dashboard/quan-ly/nguoi-dung',
    label: 'Quản lý người dùng',
    description: 'Thêm tài khoản, cập nhật thông tin và đặt lại mật khẩu.',
    icon: UsersRound,
  },
  {
    href: '/dashboard/quan-ly/phan-quyen',
    label: 'Quản lý phân quyền',
    description: 'Kiểm tra và điều chỉnh quyền truy cập của người dùng.',
    icon: ShieldCheck,
  },
  {
    href: '/dashboard/admin/thu-vien-van-ban',
    label: 'Thư viện văn bản',
    description: 'Bổ sung và cập nhật văn bản dùng làm căn cứ pháp lý.',
    icon: LibraryBig,
  },
];
