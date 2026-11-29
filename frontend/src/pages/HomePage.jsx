import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../layouts/MainLayout';

const WORKSPACE_SHORTCUTS = [
  {
    path: '/tra-cuu',
    title: 'Tra cứu văn bản',
    description:
      'Tìm kiếm nhanh hồ sơ văn bản theo số ký hiệu, trích yếu và nội dung toàn văn.',
    roles: ['Admin', 'VanThu', 'CanBo'],
  },
  {
    path: '/so-hoa',
    title: 'Số hóa & Tải tệp OCR',
    description:
      'Tải lên văn bản bản quét PDF hoặc hình ảnh để bóc tách siêu dữ liệu tự động.',
    roles: ['VanThu'],
  },
  {
    path: '/hau-kiem',
    title: 'Hậu kiểm hồ sơ',
    description:
      'Đối chiếu kết quả nhận dạng song song bản gốc và xác nhận lưu trữ chính thức.',
    roles: ['VanThu'],
  },
  {
    path: '/loai-van-ban',
    title: 'Danh mục loại văn bản',
    description:
      'Quản lý danh mục phân loại văn bản hành chính dùng chung trên toàn hệ thống.',
    roles: ['Admin', 'VanThu'],
  },
  {
    path: '/tai-khoan',
    title: 'Quản lý tài khoản',
    description:
      'Cấp mới tài khoản nội bộ, điều chỉnh vai trò truy cập và cấp lại mật khẩu.',
    roles: ['Admin'],
  },
  {
    path: '/nhat-ky',
    title: 'Nhật ký hoạt động',
    description:
      'Theo dõi và truy vết lịch sử thao tác quản trị, kiểm toán an toàn hệ thống.',
    roles: ['Admin'],
  },
];

const ROLE_SCOPE_DESCRIPTIONS = {
  Admin:
    'Quản trị tài khoản, phân quyền truy cập, giám sát nhật ký hệ thống và hỗ trợ quản trị danh mục.',
  VanThu:
    'Tiếp nhận, số hóa văn bản bằng OCR, hậu kiểm hồ sơ, quản lý danh mục và tra cứu toàn văn.',
  CanBo:
    'Tra cứu, xem chi tiết và tải xuống bản gốc các văn bản hành chính đã lưu trữ chính thức.',
};

export default function HomePage() {
  const { user } = useAuth();
  const shortcuts = WORKSPACE_SHORTCUTS.filter((item) => item.roles.includes(user?.VaiTro));

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Xin chào, {user?.HoTen || user?.TenDangNhap}
        </h1>
        <p className="text-sm text-stone-600 mt-1">
          {ROLE_SCOPE_DESCRIPTIONS[user?.VaiTro] ||
            'Khu vực làm việc hệ thống quản lý văn bản hành chính.'}
        </p>
      </div>

      {/* Bảng thông tin hồ sơ gọn sạch, không lộ mã định danh hệ thống */}
      <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        <div className="px-4 py-3 bg-stone-100 border-b border-stone-200">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-600">
            Thông tin tài khoản
          </h2>
        </div>

        <table className="w-full text-sm border-collapse">
          <tbody>
            <tr className="border-b border-stone-200">
              <td className="py-3 px-4 w-48 text-stone-600 font-medium">Họ và tên</td>
              <td className="py-3 px-4 text-stone-900">{user?.HoTen}</td>
            </tr>
            <tr className="border-b border-stone-200">
              <td className="py-3 px-4 text-stone-600 font-medium">Tên đăng nhập</td>
              <td className="py-3 px-4 font-mono text-[13px] text-stone-800">
                {user?.TenDangNhap}
              </td>
            </tr>
            <tr>
              <td className="py-3 px-4 text-stone-600 font-medium">Chức danh</td>
              <td className="py-3 px-4">
                <span className="inline-block text-xs font-medium px-2 py-0.5 bg-[#F0FDF4] text-[#166534] border border-green-200 rounded-[2px]">
                  {ROLE_LABELS[user?.VaiTro] || user?.VaiTro}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Lối tắt phân hệ làm việc tương ứng với vai trò người dùng */}
      <div className="space-y-3">
        <h2 className="text-base font-semibold text-stone-900">Phân hệ làm việc</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {shortcuts.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className="block bg-white border border-stone-200 hover:border-[#14532D] rounded-[4px] p-5 transition-colors duration-150"
            >
              <h3 className="text-sm font-semibold text-stone-900">{item.title}</h3>
              <p className="text-sm text-stone-600 mt-1.5 leading-relaxed">
                {item.description}
              </p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}