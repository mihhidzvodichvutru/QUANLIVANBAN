import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import Modal from './Modal';
import authApi from '../api/authApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[^\s]{8,64}$/;

// Ô nhập mật khẩu dùng nội bộ trong hộp thoại (có nút con mắt ẩn/hiện)
function PasswordInput({ id, label, value, onChange, error, placeholder, autoFocus = false }) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id} className="block text-[13px] font-medium text-stone-700 mb-1.5">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full h-9 pl-3 pr-10 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
            error
              ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
              : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
          }`}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          className="absolute right-0 top-0 h-9 w-9 flex items-center justify-center text-stone-500 hover:text-stone-800 transition-colors cursor-pointer"
        >
          {visible ? (
            <EyeOff className="w-4 h-4" strokeWidth={1.5} />
          ) : (
            <Eye className="w-4 h-4" strokeWidth={1.5} />
          )}
        </button>
      </div>
      {error && <p className="text-xs font-medium text-[#991B1B] mt-1">{error}</p>}
    </div>
  );
}

export default function ChangePasswordModal({ isOpen, onClose }) {
  const toast = useToast();
  const formRef = useRef(null);

  const [matKhauCu, setMatKhauCu] = useState('');
  const [matKhauMoi, setMatKhauMoi] = useState('');
  const [xacNhanMatKhau, setXacNhanMatKhau] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Xóa trắng dữ liệu mỗi khi hộp thoại đóng lại
  useEffect(() => {
    if (!isOpen) {
      setMatKhauCu('');
      setMatKhauMoi('');
      setXacNhanMatKhau('');
      setFieldErrors({});
      setServerError('');
      setSubmitting(false);
    }
  }, [isOpen]);

  // Lắng nghe phím tắt thật Ctrl + Enter để gửi form
  useEffect(() => {
    if (!isOpen) return;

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
  }, [isOpen, submitting]);

  const clearFieldError = (field) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    // Kiểm tra lớp 1 tại Frontend (không áp Regex lên MatKhauCu để tương thích mật khẩu cũ)
    const errors = {};
    if (!matKhauCu) {
      errors.MatKhauCu = 'Vui lòng nhập mật khẩu hiện tại.';
    }
    if (!PASSWORD_REGEX.test(matKhauMoi)) {
      errors.MatKhauMoi =
        'Mật khẩu phải dài 8–64 ký tự, bao gồm ít nhất 1 chữ hoa, 1 chữ thường, 1 chữ số và không chứa khoảng trắng.';
    } else if (matKhauCu && matKhauMoi === matKhauCu) {
      errors.MatKhauMoi = 'Mật khẩu mới không được trùng với mật khẩu hiện tại.';
    }
    if (!xacNhanMatKhau) {
      errors.XacNhanMatKhau = 'Vui lòng nhập lại mật khẩu mới.';
    } else if (xacNhanMatKhau !== matKhauMoi) {
      errors.XacNhanMatKhau = 'Mật khẩu xác nhận không khớp.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      await authApi.changePassword({
        MatKhauCu: matKhauCu,
        MatKhauMoi: matKhauMoi,
      });
      toast.success('Đã cập nhật mật khẩu thành công.');
      onClose();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể đổi mật khẩu lúc này. Vui lòng thử lại.');
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      } else {
        setServerError(parsed.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Đổi mật khẩu cá nhân"
      subtitle="Mật khẩu mới dài 8–64 ký tự, gồm ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số."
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

        <PasswordInput
          id="change-old-password"
          label="Mật khẩu hiện tại"
          placeholder="Nhập mật khẩu đang sử dụng"
          value={matKhauCu}
          onChange={(val) => {
            setMatKhauCu(val);
            clearFieldError('MatKhauCu');
          }}
          error={fieldErrors.MatKhauCu}
          autoFocus
        />

        <PasswordInput
          id="change-new-password"
          label="Mật khẩu mới"
          placeholder="Nhập mật khẩu mới"
          value={matKhauMoi}
          onChange={(val) => {
            setMatKhauMoi(val);
            clearFieldError('MatKhauMoi');
          }}
          error={fieldErrors.MatKhauMoi}
        />

        <PasswordInput
          id="change-confirm-password"
          label="Xác nhận mật khẩu mới"
          placeholder="Nhập lại mật khẩu mới"
          value={xacNhanMatKhau}
          onChange={(val) => {
            setXacNhanMatKhau(val);
            clearFieldError('XacNhanMatKhau');
          }}
          error={fieldErrors.XacNhanMatKhau}
        />

        <div className="pt-3 border-t border-stone-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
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
            <span>{submitting ? 'Đang lưu...' : 'Lưu mật khẩu'}</span>
            {!submitting && (
              <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-white/15 text-white/90 border border-white/25 rounded-[2px] ml-2">
                Ctrl ↵
              </kbd>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}