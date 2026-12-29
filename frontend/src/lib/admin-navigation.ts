import { FileSearch2, LibraryBig, ShieldCheck, UsersRound } from 'lucide-react';

export const adminNavigation = [
  {
    href: '/dashboard/quan-ly/nguoi-dung',
    label: 'Quản lý người dùng',
    description: 'Thêm tài khoản, cập nhật người quản lý, mở khóa, vô hiệu hóa và đặt lại mật khẩu.',
    icon: UsersRound,
  },
  {
    href: '/dashboard/quan-ly/phan-quyen',
    label: 'Quản lý phân quyền',
    description: 'Kiểm tra và điều chỉnh quyền truy cập của người dùng.',
    icon: ShieldCheck,
  },
  {
    href: '/dashboard/quan-ly/nhat-ky-bao-mat',
    label: 'Nhật ký bảo mật',
    description: 'Theo dõi nhật ký truy cập 5 trường, cảnh báo khóa tài khoản và biến động bảo mật.',
    icon: FileSearch2,
  },
  {
    href: '/dashboard/admin/thu-vien-van-ban',
    label: 'Thư viện văn bản',
    description: 'Bổ sung và cập nhật văn bản dùng làm căn cứ pháp lý.',
    icon: LibraryBig,
  },
];
