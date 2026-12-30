import { FileSearch2, LibraryBig, Radar, ScrollText, ShieldCheck, UsersRound, Workflow } from 'lucide-react';

export const adminNavigation = [
  {
    href: '/dashboard/quan-ly/quy-trinh',
    label: 'Mẫu và quy trình',
    description: 'Sửa mẫu Word, bước, ô nhập và tệp đính kèm của gói thầu dưới và trên 100 triệu.',
    icon: Workflow,
  },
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
    href: '/dashboard/quan-ly/giam-sat-an-ninh',
    label: 'Giám sát an ninh',
    description: 'Xem cảnh báo từ Wazuh và tệp có dữ liệu nhạy cảm do OpenDLP tìm thấy.',
    icon: Radar,
  },
  {
    href: '/dashboard/quan-ly/nhat-ky-van-hanh',
    label: 'Nhật ký vận hành',
    description: 'Đọc mọi thao tác trên hồ sơ, phê duyệt, cấu hình và lỗi hệ thống.',
    icon: ScrollText,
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
