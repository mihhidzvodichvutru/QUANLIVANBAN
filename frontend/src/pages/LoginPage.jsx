import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { parseApiError } from '../api/axiosClient';

const BLOCKED_REDIRECT_PATHS = ['/login', '/403'];

export default function LoginPage() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [tenDangNhap, setTenDangNhap] = useState('');
  const [matKhau, setMatKhau] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isSessionExpired = searchParams.get('expired') === '1';

  useEffect(() => {
    document.title = 'Đăng nhập — QLVB-OCR';
  }, []);

  // Nếu trước đó người dùng bị chặn ở /403 thì sau khi đăng nhập lại đưa về trang chủ /
  const rawFromPath = location.state?.from?.pathname;
  const safeRedirectPath =
    rawFromPath && !BLOCKED_REDIRECT_PATHS.includes(rawFromPath) ? rawFromPath : '/';

  if (isAuthenticated) {
    return <Navigate to={safeRedirectPath} replace />;
  }

  const handleCapsLockCheck = (event) => {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    const errors = {};
    if (!tenDangNhap.trim()) {
      errors.TenDangNhap = 'Vui lòng nhập tên đăng nhập.';
    }
    if (!matKhau) {
      errors.MatKhau = 'Vui lòng nhập mật khẩu.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      await login(tenDangNhap.trim(), matKhau);
      navigate(safeRedirectPath, { replace: true });
    } catch (err) {
      const parsed = parseApiError(err);
      setServerError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-[400px] bg-white border border-stone-200 rounded-[4px] p-8">
        <div className="mb-7 pb-5 border-b border-stone-200">
          <p className="font-mono text-xs font-medium uppercase tracking-wider text-[#14532D] mb-1.5">
            QLVB — OCR
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Đăng nhập hệ thống
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Quản lý và số hóa văn bản hành chính
          </p>
        </div>

        {/* Thông báo phiên hết hạn khi bị chuyển hướng từ Interceptor 401 */}
        {isSessionExpired && !serverError && (
          <div
            role="status"
            className="mb-5 px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-[2px] text-xs font-medium text-amber-800"
          >
            Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục làm việc.
          </div>
        )}

        {/* Thông báo lỗi đăng nhập từ máy chủ (VD: 401 sai thông tin) */}
        {serverError && (
          <div
            role="alert"
            className="mb-5 px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="tenDangNhap"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Tên đăng nhập
            </label>
            <input
              id="tenDangNhap"
              type="text"
              autoComplete="username"
              autoFocus
              value={tenDangNhap}
              onChange={(e) => {
                setTenDangNhap(e.target.value);
                if (fieldErrors.TenDangNhap) {
                  setFieldErrors((prev) => ({ ...prev, TenDangNhap: '' }));
                }
              }}
              placeholder="Nhập tên tài khoản"
              className={`w-full h-9 px-3 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                fieldErrors.TenDangNhap
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.TenDangNhap && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">
                {fieldErrors.TenDangNhap}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="matKhau"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Mật khẩu
            </label>
            <div className="relative">
              <input
                id="matKhau"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={matKhau}
                onKeyDown={handleCapsLockCheck}
                onKeyUp={handleCapsLockCheck}
                onChange={(e) => {
                  setMatKhau(e.target.value);
                  if (fieldErrors.MatKhau) {
                    setFieldErrors((prev) => ({ ...prev, MatKhau: '' }));
                  }
                }}
                placeholder="Nhập mật khẩu"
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
            {fieldErrors.MatKhau && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">
                {fieldErrors.MatKhau}
              </p>
            )}
            {capsLockOn && !fieldErrors.MatKhau && (
              <p className="text-xs font-medium text-amber-800 mt-1">
                Phím Caps Lock đang bật.
              </p>
            )}
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors duration-150 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
            </button>
          </div>
        </form>
      </div>

      <p className="mt-6 text-xs text-stone-500">
        Sử dụng tài khoản nội bộ do Quản trị viên cấp để truy cập hệ thống.
      </p>
    </div>
  );
}