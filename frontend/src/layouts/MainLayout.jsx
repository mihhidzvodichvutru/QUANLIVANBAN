import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  Search,
  FileUp,
  FileCheck2,
  FolderKanban,
  Users,
  ClipboardList,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ChangePasswordModal from '../components/ChangePasswordModal';

const NAV_ITEMS = [
  {
    path: '/',
    label: 'Tổng quan',
    icon: LayoutGrid,
    roles: ['Admin', 'VanThu', 'CanBo'],
    end: true,
  },
  {
    path: '/tra-cuu',
    label: 'Tra cứu văn bản',
    icon: Search,
    roles: ['Admin', 'VanThu', 'CanBo'],
  },
  {
    path: '/so-hoa',
    label: 'Số hóa & Tải tệp OCR',
    icon: FileUp,
    roles: ['VanThu'],
  },
  {
    path: '/hau-kiem',
    label: 'Hậu kiểm hồ sơ',
    icon: FileCheck2,
    roles: ['VanThu'],
  },
  {
    path: '/loai-van-ban',
    label: 'Danh mục loại văn bản',
    icon: FolderKanban,
    roles: ['Admin', 'VanThu'],
  },
  {
    path: '/tai-khoan',
    label: 'Quản lý tài khoản',
    icon: Users,
    roles: ['Admin'],
  },
  {
    path: '/nhat-ky',
    label: 'Nhật ký hoạt động',
    icon: ClipboardList,
    roles: ['Admin'],
  },
];

export const ROLE_LABELS = {
  Admin: 'Quản trị viên',
  VanThu: 'Nhân viên Văn thư',
  CanBo: 'Cán bộ / Lãnh đạo',
};

export default function MainLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const accountMenuRef = useRef(null);

  const visibleNavItems = NAV_ITEMS.filter((item) => item.roles.includes(user?.VaiTro));

  const currentNav = visibleNavItems.find((item) =>
    item.end ? location.pathname === item.path : location.pathname.startsWith(item.path)
  );

  // Tự động cập nhật tiêu đề tab trình duyệt theo phân hệ đang mở
  useEffect(() => {
    document.title = currentNav ? `${currentNav.label} — QLVB-OCR` : 'QLVB-OCR';
  }, [currentNav]);

  // Đóng ngăn kéo mobile và dropdown tài khoản mỗi khi chuyển đường dẫn
  useEffect(() => {
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
  }, [location.pathname]);

  // Đóng dropdown khi bấm ra ngoài hoặc nhấn phím Esc
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleLogout = () => {
    setAccountMenuOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  const renderSidebarContent = () => (
    <>
      <div className="h-14 px-5 border-b border-stone-200 flex items-center justify-between">
        <div>
          <span className="font-mono text-xs font-semibold tracking-wider text-[#14532D] block leading-none">
            QLVB — OCR
          </span>
          <span className="text-[11px] text-stone-500 mt-0.5 block">
            Quản lý văn bản hành chính
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Đóng thanh điều hướng"
          className="lg:hidden h-8 w-8 flex items-center justify-center text-stone-600 hover:bg-stone-100 rounded-[2px] cursor-pointer"
        >
          <X className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 text-sm rounded-[2px] transition-colors duration-150 ${
                  isActive
                    ? 'bg-[#F0FDF4] text-[#14532D] font-medium border-l-2 border-[#14532D] pl-2.5'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900 border-l-2 border-transparent pl-2.5'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="px-5 py-3 border-t border-stone-200">
        <p className="text-[11px] text-stone-400">Hệ thống QLVB-OCR</p>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex text-stone-900">
      {/* Sidebar cố định trên màn hình lớn (lg trở lên) */}
      <aside className="hidden lg:flex w-60 shrink-0 bg-[#FAF9F6] border-r border-stone-200 flex-col">
        {renderSidebarContent()}
      </aside>

      {/* Ngăn kéo Sidebar dạng lớp phủ trên màn hình nhỏ (< 1024px) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-stone-900/30"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-60 h-full bg-[#FAF9F6] border-r border-stone-200 flex flex-col">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Khối nội dung chính bên phải */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-stone-200 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở thanh điều hướng"
              className="lg:hidden h-8 w-8 flex items-center justify-center text-stone-600 hover:bg-stone-100 rounded-[2px] border border-stone-200 cursor-pointer"
            >
              <Menu className="w-4 h-4" strokeWidth={1.5} />
            </button>

            <h2 className="text-base font-semibold text-stone-900 truncate">
              {currentNav?.label || 'Hệ thống QLVB-OCR'}
            </h2>
          </div>

          {/* Menu tài khoản gọn gàng góc phải Header */}
          <div className="relative" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => setAccountMenuOpen((prev) => !prev)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className="text-right px-2.5 py-1.5 rounded-[2px] hover:bg-stone-100 transition-colors cursor-pointer"
            >
              <p className="text-sm font-medium text-stone-900 leading-tight">
                {user?.HoTen || user?.TenDangNhap}
              </p>
              <p className="text-xs text-stone-500 leading-tight mt-0.5">
                {ROLE_LABELS[user?.VaiTro] || user?.VaiTro}
              </p>
            </button>

            {accountMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-56 bg-white border border-stone-200 rounded-[4px] shadow-[0_4px_16px_rgba(28,25,23,0.08)] py-1 z-30"
              >
                <div className="px-3.5 py-2.5 border-b border-stone-200">
                  <p className="text-xs text-stone-500">Tài khoản đăng nhập</p>
                  <p className="font-mono text-[13px] font-medium text-stone-800 truncate mt-0.5">
                    {user?.TenDangNhap}
                  </p>
                </div>

                <div className="py-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setChangePasswordOpen(true);
                    }}
                    className="w-full text-left px-3.5 py-2 text-sm text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer"
                  >
                    Đổi mật khẩu
                  </button>
                </div>

                <div className="border-t border-stone-200 py-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="w-full text-left px-3.5 py-2 text-sm text-[#991B1B] hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    Đăng xuất
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>

      {/* Hộp thoại đổi mật khẩu cá nhân dùng chung cho cả 3 vai trò */}
      <ChangePasswordModal
        isOpen={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}