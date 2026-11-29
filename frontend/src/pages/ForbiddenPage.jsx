import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

export default function ForbiddenPage() {
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Không có quyền truy cập — QLVB-OCR';
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-[4px] p-8">
        <p className="font-mono text-xs font-semibold text-[#991B1B] uppercase tracking-wider mb-2">
          HTTP 403 · Không có quyền truy cập
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Hạn chế truy cập phân hệ
        </h1>
        <p className="text-sm text-stone-600 mt-2 leading-relaxed">
          Tài khoản hiện tại không được phân quyền sử dụng chức năng này. Vui lòng quay lại
          trang tổng quan hoặc liên hệ Quản trị viên để được cấp quyền phù hợp.
        </p>

        <div className="mt-6">
          <button
            type="button"
            onClick={() => navigate('/', { replace: true })}
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors duration-150 cursor-pointer"
          >
            Quay lại trang tổng quan
          </button>
        </div>
      </div>
    </div>
  );
}