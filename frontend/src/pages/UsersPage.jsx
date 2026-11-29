import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Search } from 'lucide-react';
import userApi from '../api/userApi';
import { parseApiError } from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ROLE_LABELS } from '../layouts/MainLayout';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';

const USERNAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_]{3,29}$/;
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[^\s]{8,64}$/;
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

const ROLE_OPTIONS = [
  { value: 'Admin', label: 'Quản trị viên' },
  { value: 'VanThu', label: 'Nhân viên Văn thư' },
  { value: 'CanBo', label: 'Cán bộ / Lãnh đạo' },
];

const ROLE_BADGE_STYLES = {
  Admin: 'bg-[#F0FDF4] text-[#166534] border-green-200',
  VanThu: 'bg-blue-50 text-blue-800 border-blue-200',
  CanBo: 'bg-stone-100 text-stone-700 border-stone-300',
};

export default function UsersPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const searchInputRef = useRef(null);
  const formRef = useRef(null);

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [keyword, setKeyword] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');

  // Trạng thái hộp thoại Tạo / Sửa tài khoản
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [tenDangNhap, setTenDangNhap] = useState('');
  const [hoTen, setHoTen] = useState('');
  const [vaiTro, setVaiTro] = useState('VanThu');
  const [matKhau, setMatKhau] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Trạng thái hộp thoại Xác nhận xóa
  const [deletingUser, setDeletingUser] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await userApi.getAll();
      setUsers(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể tải danh sách tài khoản.');
      setLoadError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Đếm tổng số Quản trị viên hiện có để khóa bảo vệ Admin cuối cùng ngay trên giao diện
  const totalAdmins = useMemo(
    () => users.filter((item) => item.VaiTro === 'Admin').length,
    [users]
  );

  // Phím tắt thật: Ctrl + K đưa con trỏ vào ô tìm kiếm tài khoản
  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Phím tắt thật: Ctrl + Enter gửi biểu mẫu khi hộp thoại đang mở
  useEffect(() => {
    if (!formOpen) return;
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (!submitting) {
          formRef.current?.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [formOpen, submitting]);

  const filteredUsers = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return users.filter((item) => {
      const matchesRole = roleFilter === 'ALL' || item.VaiTro === roleFilter;
      if (!matchesRole) return false;
      if (!q) return true;
      return (
        item.HoTen?.toLowerCase().includes(q) ||
        item.TenDangNhap?.toLowerCase().includes(q)
      );
    });
  }, [users, keyword, roleFilter]);

  const openCreateModal = () => {
    setEditingUser(null);
    setTenDangNhap('');
    setHoTen('');
    setVaiTro('VanThu');
    setMatKhau('');
    setShowPassword(false);
    setFieldErrors({});
    setServerError('');
    setFormOpen(true);
  };

  const openEditModal = (target) => {
    setEditingUser(target);
    setTenDangNhap(target.TenDangNhap || '');
    setHoTen(target.HoTen || '');
    setVaiTro(target.VaiTro || 'CanBo');
    setMatKhau('');
    setShowPassword(false);
    setFieldErrors({});
    setServerError('');
    setFormOpen(true);
  };

  const closeFormModal = () => {
    if (submitting) return;
    setFormOpen(false);
  };

  const isEditingSelf = editingUser?.MaNguoiDung === currentUser?.MaNguoiDung;
  const isEditingLastAdmin = editingUser?.VaiTro === 'Admin' && totalAdmins <= 1;
  const isRoleLocked = Boolean(editingUser && (isEditingSelf || isEditingLastAdmin));

  const clearFieldError = (field) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    const errors = {};
    const cleanHoTen = hoTen.trim();

    if (!editingUser) {
      const cleanUsername = tenDangNhap.trim();
      if (!USERNAME_REGEX.test(cleanUsername)) {
        errors.TenDangNhap =
          'Tên đăng nhập bắt đầu bằng chữ cái, dài 4–30 ký tự, chỉ gồm chữ không dấu, số hoặc dấu gạch dưới (_).';
      }
      if (!PASSWORD_REGEX.test(matKhau)) {
        errors.MatKhau =
          'Mật khẩu phải dài 8–64 ký tự, gồm ít nhất 1 chữ hoa, 1 chữ thường, 1 chữ số và không chứa khoảng trắng.';
      }
    } else if (matKhau !== '' && !PASSWORD_REGEX.test(matKhau)) {
      errors.MatKhau =
        'Mật khẩu cấp lại phải dài 8–64 ký tự, gồm ít nhất 1 chữ hoa, 1 chữ thường, 1 chữ số và không chứa khoảng trắng.';
    }

    if (cleanHoTen.length < 2 || cleanHoTen.length > 100 || CONTROL_CHAR_REGEX.test(cleanHoTen)) {
      errors.HoTen = 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.';
    }

    if (!ROLE_OPTIONS.some((opt) => opt.value === vaiTro)) {
      errors.VaiTro = 'Vui lòng chọn vai trò hợp lệ.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      if (editingUser) {
        const payload = { HoTen: cleanHoTen };
        if (!isRoleLocked) {
          payload.VaiTro = vaiTro;
        }
        if (matKhau !== '') {
          payload.MatKhau = matKhau;
        }

        await userApi.update(editingUser.MaNguoiDung, payload);
        toast.success(
          matKhau
            ? `Đã cập nhật thông tin và cấp lại mật khẩu cho "${editingUser.TenDangNhap}".`
            : `Đã cập nhật tài khoản "${editingUser.TenDangNhap}".`
        );
      } else {
        const normalizedUsername = tenDangNhap.trim().toLowerCase();
        await userApi.create({
          TenDangNhap: normalizedUsername,
          HoTen: cleanHoTen,
          VaiTro: vaiTro,
          MatKhau: matKhau,
        });
        toast.success(`Đã tạo tài khoản "${normalizedUsername}".`);
      }

      setFormOpen(false);
      await fetchUsers();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể lưu thông tin tài khoản. Vui lòng thử lại.');
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      } else if (parsed.status === 409) {
        setFieldErrors({ TenDangNhap: parsed.message });
      } else {
        setServerError(parsed.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await userApi.remove(deletingUser.MaNguoiDung);
      toast.success(`Đã xóa tài khoản "${deletingUser.TenDangNhap}".`);
      setDeletingUser(null);
      await fetchUsers();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể xóa tài khoản này.');
      setDeleteError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  const hasActiveFilter = Boolean(keyword.trim() || roleFilter !== 'ALL');

  return (
    <div className="max-w-5xl space-y-6">
      {/* Tiêu đề trang & nút hành động chính thuần chữ */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Quản lý tài khoản
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Cấp mới tài khoản nội bộ, phân quyền theo vai trò nghiệp vụ và cấp lại mật khẩu.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors duration-150 cursor-pointer"
        >
          Tạo tài khoản
        </button>
      </div>

      {/* Bộ lọc tìm kiếm + lọc theo vai trò */}
      <div className="bg-white border border-stone-200 rounded-[4px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search
              className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Tìm theo họ tên hoặc tên đăng nhập..."
              className="w-full h-9 pl-9 pr-16 bg-white text-sm text-stone-900 placeholder:text-stone-400 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
            />
            <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-stone-100 text-stone-500 border border-stone-200 rounded-[2px] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
              Ctrl K
            </kbd>
          </div>

          <select
            aria-label="Lọc theo vai trò"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="h-9 px-3 bg-white text-sm text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
          >
            <option value="ALL">Tất cả vai trò</option>
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3">
          <p className="text-xs text-stone-500">
            Hiển thị{' '}
            <span className="font-mono font-medium text-stone-800">{filteredUsers.length}</span> /{' '}
            <span className="font-mono font-medium text-stone-800">{users.length}</span> tài khoản
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={() => {
                setKeyword('');
                setRoleFilter('ALL');
              }}
              className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Đặt lại
            </button>
          )}
        </div>
      </div>

      {/* Bảng danh sách tài khoản */}
      <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={fetchUsers}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tải danh sách tài khoản...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-stone-800">
              Không tìm thấy tài khoản nào phù hợp với điều kiện lọc.
            </p>
            <p className="text-xs text-stone-500">
              Thử thay đổi từ khóa hoặc chọn lại bộ lọc vai trò.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse text-left">
              <thead>
                <tr className="bg-stone-100 border-b border-stone-200">
                  <th className="py-3 px-4 w-14 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    STT
                  </th>
                  <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Họ và tên
                  </th>
                  <th className="py-3 px-4 w-52 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Tên đăng nhập
                  </th>
                  <th className="py-3 px-4 w-48 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Vai trò
                  </th>
                  <th className="py-3 px-4 w-36 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((item, index) => {
                  const isSelf = item.MaNguoiDung === currentUser?.MaNguoiDung;
                  const isLastAdmin = item.VaiTro === 'Admin' && totalAdmins <= 1;
                  const deleteDisabled = isSelf || isLastAdmin;
                  const deleteTooltip = isSelf
                    ? 'Không thể tự xóa tài khoản đang đăng nhập'
                    : isLastAdmin
                      ? 'Không thể xóa Quản trị viên cuối cùng của hệ thống'
                      : undefined;

                  return (
                    <tr
                      key={item.MaNguoiDung}
                      className="border-b border-stone-200 last:border-b-0 hover:bg-stone-50 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-[13px] text-stone-500">
                        {index + 1}
                      </td>
                      <td className="py-3 px-4 font-medium text-stone-900">
                        <span>{item.HoTen}</span>
                        {isSelf && (
                          <span className="ml-2 inline-block text-[11px] font-medium px-1.5 py-0.5 bg-stone-100 text-stone-600 border border-stone-200 rounded-[2px]">
                            Tài khoản của bạn
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[13px] font-medium text-stone-800">
                        {item.TenDangNhap}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                            ROLE_BADGE_STYLES[item.VaiTro] || ROLE_BADGE_STYLES.CanBo
                          }`}
                        >
                          {ROLE_LABELS[item.VaiTro] || item.VaiTro}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="h-8 px-2.5 bg-transparent hover:bg-stone-100 text-stone-700 text-sm font-medium rounded-[2px] transition-colors cursor-pointer"
                          >
                            Sửa
                          </button>
                          <button
                            type="button"
                            disabled={deleteDisabled}
                            title={deleteTooltip}
                            onClick={() => {
                              setDeletingUser(item);
                              setDeleteError('');
                            }}
                            className="h-8 px-2.5 bg-transparent hover:bg-red-50 text-[#991B1B] text-sm font-medium rounded-[2px] transition-colors cursor-pointer disabled:text-stone-400 disabled:hover:bg-transparent disabled:cursor-not-allowed"
                          >
                            Xóa
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Hộp thoại Tạo tài khoản / Cập nhật & Cấp lại mật khẩu */}
      <Modal
        isOpen={formOpen}
        onClose={closeFormModal}
        title={editingUser ? 'Cập nhật tài khoản' : 'Tạo tài khoản mới'}
        subtitle={
          editingUser
            ? 'Cập nhật họ tên, vai trò hoặc nhập mật khẩu mới nếu cần cấp lại.'
            : 'Tên đăng nhập tự động chuẩn hóa chữ thường; mật khẩu được mã hóa một chiều.'
        }
      >
        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
            >
              {serverError}
            </div>
          )}

          {/* Tên đăng nhập */}
          <div>
            <label
              htmlFor="user-username"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Tên đăng nhập {!editingUser && <span className="text-[#991B1B]">*</span>}
            </label>
            <input
              id="user-username"
              type="text"
              autoFocus={!editingUser}
              disabled={Boolean(editingUser)}
              value={tenDangNhap}
              onChange={(e) => {
                setTenDangNhap(e.target.value);
                clearFieldError('TenDangNhap');
              }}
              placeholder="Ví dụ: vanthu_01"
              className={`w-full h-9 px-3 font-mono text-[13px] rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                editingUser
                  ? 'bg-stone-100 text-stone-600 border-stone-200 cursor-not-allowed'
                  : fieldErrors.TenDangNhap
                    ? 'bg-white text-stone-900 border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'bg-white text-stone-900 placeholder:text-stone-400 border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.TenDangNhap ? (
              <p className="text-xs font-medium text-[#991B1B] mt-1">
                {fieldErrors.TenDangNhap}
              </p>
            ) : (
              !editingUser && (
                <p className="text-xs text-stone-500 mt-1">
                  Dài 4–30 ký tự, bắt đầu bằng chữ cái (chữ không dấu, số, dấu gạch dưới).
                </p>
              )
            )}
          </div>

          {/* Họ và tên */}
          <div>
            <label
              htmlFor="user-fullname"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Họ và tên <span className="text-[#991B1B]">*</span>
            </label>
            <input
              id="user-fullname"
              type="text"
              autoFocus={Boolean(editingUser)}
              maxLength={100}
              value={hoTen}
              onChange={(e) => {
                setHoTen(e.target.value);
                clearFieldError('HoTen');
              }}
              placeholder="Nhập họ và tên đầy đủ"
              className={`w-full h-9 px-3 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                fieldErrors.HoTen
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.HoTen && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.HoTen}</p>
            )}
          </div>

          {/* Vai trò */}
          <div>
            <label
              htmlFor="user-role"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Vai trò hệ thống <span className="text-[#991B1B]">*</span>
            </label>
            <select
              id="user-role"
              disabled={isRoleLocked}
              value={vaiTro}
              onChange={(e) => {
                setVaiTro(e.target.value);
                clearFieldError('VaiTro');
              }}
              className={`w-full h-9 px-3 text-sm rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                isRoleLocked
                  ? 'bg-stone-100 text-stone-600 border-stone-200 cursor-not-allowed'
                  : fieldErrors.VaiTro
                    ? 'bg-white text-stone-900 border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'bg-white text-stone-900 border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {fieldErrors.VaiTro && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.VaiTro}</p>
            )}
            {isRoleLocked && (
              <p className="text-xs text-stone-500 mt-1">
                {isEditingSelf
                  ? 'Không thể tự thay đổi vai trò của tài khoản đang đăng nhập.'
                  : 'Không thể hạ quyền Quản trị viên cuối cùng của hệ thống.'}
              </p>
            )}
          </div>

          {/* Mật khẩu (bắt buộc khi tạo mới, tùy chọn khi cập nhật) */}
          <div>
            <label
              htmlFor="user-password"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              {editingUser ? 'Cấp lại mật khẩu (để trống nếu giữ nguyên)' : 'Mật khẩu'}{' '}
              {!editingUser && <span className="text-[#991B1B]">*</span>}
            </label>
            <div className="relative">
              <input
                id="user-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={matKhau}
                onChange={(e) => {
                  setMatKhau(e.target.value);
                  clearFieldError('MatKhau');
                }}
                placeholder={
                  editingUser ? 'Nhập mật khẩu mới nếu muốn cấp lại' : 'Nhập mật khẩu ban đầu'
                }
                className={`w-full h-9 pl-3 pr-10 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                  fieldErrors.MatKhau
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-0 top-0 h-9 w-9 flex items-center justify-center text-stone-500 hover:text-stone-800 transition-colors cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" strokeWidth={1.5} />
                ) : (
                  <Eye className="w-4 h-4" strokeWidth={1.5} />
                )}
              </button>
            </div>
            {fieldErrors.MatKhau ? (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.MatKhau}</p>
            ) : (
              <p className="text-xs text-stone-500 mt-1">
                Dài 8–64 ký tự, có ít nhất 1 chữ hoa, 1 chữ thường, 1 chữ số và không có khoảng
                trắng.
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-stone-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={closeFormModal}
              disabled={submitting}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center"
            >
              <span>
                {submitting
                  ? 'Đang lưu...'
                  : editingUser
                    ? 'Lưu thay đổi'
                    : 'Tạo tài khoản'}
              </span>
              {!submitting && (
                <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-white/15 text-white/90 border border-white/25 rounded-[2px] ml-2">
                  Ctrl ↵
                </kbd>
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Hộp thoại Xác nhận xóa tài khoản */}
      <ConfirmDialog
        isOpen={Boolean(deletingUser)}
        onClose={() => setDeletingUser(null)}
        onConfirm={handleConfirmDelete}
        title="Xác nhận xóa tài khoản"
        message="Bạn có chắc chắn muốn xóa tài khoản này khỏi hệ thống? Tài khoản sẽ không thể đăng nhập lại sau khi xóa."
        detail={
          deletingUser ? (
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-stone-900">{deletingUser.HoTen}</p>
                <p className="font-mono text-xs text-stone-600 mt-0.5">
                  {deletingUser.TenDangNhap}
                </p>
              </div>
              <span
                className={`text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                  ROLE_BADGE_STYLES[deletingUser.VaiTro] || ROLE_BADGE_STYLES.CanBo
                }`}
              >
                {ROLE_LABELS[deletingUser.VaiTro] || deletingUser.VaiTro}
              </span>
            </div>
          ) : null
        }
        confirmLabel="Xóa tài khoản"
        loading={deleting}
        errorMessage={deleteError}
      />
    </div>
  );
}