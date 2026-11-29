import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

export default function NotFoundPage() {
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Không tìm thấy trang — QLVB-OCR';
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center px-4">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-[4px] p-8">
        <p className="font-mono text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
          HTTP 404 · Không tìm thấy trang
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Đường dẫn không tồn tại
        </h1>
        <p className="text-sm text-stone-600 mt-2 leading-relaxed">
          Trang bạn đang tìm kiếm không tồn tại hoặc đã được di chuyển. Vui lòng kiểm tra
          lại địa chỉ hoặc quay về trang tổng quan.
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