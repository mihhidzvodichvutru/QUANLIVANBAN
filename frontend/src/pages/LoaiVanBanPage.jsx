import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import loaiVanBanApi from '../api/loaiVanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';
import Modal from '../components/Modal';
import ConfirmDialog from '../components/ConfirmDialog';

const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

export default function LoaiVanBanPage() {
  const toast = useToast();
  const searchInputRef = useRef(null);
  const formRef = useRef(null);

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [keyword, setKeyword] = useState('');

  // Trạng thái hộp thoại Thêm / Sửa
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [tenLoai, setTenLoai] = useState('');
  const [moTa, setMoTa] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Trạng thái hộp thoại Xác nhận xóa
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await loaiVanBanApi.getAll();
      setItems(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể tải danh mục loại văn bản.');
      setLoadError(parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  // Phím tắt thật: Ctrl + K để đưa con trỏ vào ô tìm kiếm nhanh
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

  // Phím tắt thật: Ctrl + Enter để gửi biểu mẫu khi Modal đang mở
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

  const filteredItems = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.TenLoaiVanBan?.toLowerCase().includes(q) ||
        item.MoTa?.toLowerCase().includes(q)
    );
  }, [items, keyword]);

  const openCreateModal = () => {
    setEditingItem(null);
    setTenLoai('');
    setMoTa('');
    setFieldErrors({});
    setServerError('');
    setFormOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setTenLoai(item.TenLoaiVanBan || '');
    setMoTa(item.MoTa || '');
    setFieldErrors({});
    setServerError('');
    setFormOpen(true);
  };

  const closeFormModal = () => {
    if (submitting) return;
    setFormOpen(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    // Kiểm tra lớp 1 tại Frontend khớp quy tắc Backend
    const errors = {};
    const cleanName = tenLoai.trim();
    const cleanDesc = moTa.trim();

    if (cleanName.length < 2 || cleanName.length > 100 || CONTROL_CHAR_REGEX.test(cleanName)) {
      errors.TenLoaiVanBan = 'Tên loại văn bản phải có độ dài từ 2 đến 100 ký tự.';
    }
    if (cleanDesc.length > 500) {
      errors.MoTa = 'Mô tả không được vượt quá 500 ký tự.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const payload = { TenLoaiVanBan: cleanName, MoTa: cleanDesc };

      if (editingItem) {
        await loaiVanBanApi.update(editingItem.MaLoai, payload);
        toast.success(`Đã cập nhật loại văn bản "${cleanName}".`);
      } else {
        await loaiVanBanApi.create(payload);
        toast.success(`Đã thêm mới loại văn bản "${cleanName}".`);
      }

      setFormOpen(false);
      await fetchCategories();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể lưu loại văn bản. Vui lòng thử lại.');
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      } else if (parsed.status === 409) {
        setFieldErrors({ TenLoaiVanBan: parsed.message });
      } else {
        setServerError(parsed.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const openDeleteDialog = (item) => {
    setDeletingItem(item);
    setDeleteError('');
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await loaiVanBanApi.remove(deletingItem.MaLoai);
      toast.success(`Đã xóa loại văn bản "${deletingItem.TenLoaiVanBan}".`);
      setDeletingItem(null);
      await fetchCategories();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể xóa loại văn bản này.');
      setDeleteError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      {/* Tiêu đề trang & nút hành động chính thuần chữ */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Danh mục loại văn bản
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Quản lý các nhóm phân loại văn bản hành chính dùng chung cho số hóa và tra cứu.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors duration-150 cursor-pointer"
        >
          Thêm loại văn bản
        </button>
      </div>

      {/* Thanh tìm kiếm nhanh + số lượng danh mục */}
      <div className="bg-white border border-stone-200 rounded-[4px] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search
            className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            ref={searchInputRef}
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên hoặc mô tả loại văn bản..."
            className="w-full h-9 pl-9 pr-16 bg-white text-sm text-stone-900 placeholder:text-stone-400 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
          />
          <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-stone-100 text-stone-500 border border-stone-200 rounded-[2px] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
            Ctrl K
          </kbd>
        </div>

        <div className="flex items-center gap-3">
          <p className="text-xs text-stone-500">
            Hiển thị{' '}
            <span className="font-mono font-medium text-stone-800">{filteredItems.length}</span> /{' '}
            <span className="font-mono font-medium text-stone-800">{items.length}</span> danh mục
          </p>
          {keyword && (
            <button
              type="button"
              onClick={() => setKeyword('')}
              className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      </div>

      {/* Bảng dữ liệu phẳng, viền mảnh 1px, mật độ thoáng 44px–48px/hàng */}
      <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={fetchCategories}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tải danh mục loại văn bản...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-stone-800">
              {keyword
                ? 'Không tìm thấy loại văn bản nào khớp với từ khóa.'
                : 'Chưa có loại văn bản nào trong hệ thống.'}
            </p>
            <p className="text-xs text-stone-500">
              {keyword
                ? 'Hãy thử điều chỉnh lại từ khóa tìm kiếm hoặc xóa bộ lọc.'
                : 'Nhấn "Thêm loại văn bản" ở góc trên để khởi tạo danh mục đầu tiên.'}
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
                  <th className="py-3 px-4 w-64 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Tên loại văn bản
                  </th>
                  <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Mô tả
                  </th>
                  <th className="py-3 px-4 w-36 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item, index) => (
                  <tr
                    key={item.MaLoai}
                    className="border-b border-stone-200 last:border-b-0 hover:bg-stone-50 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-[13px] text-stone-500">
                      {index + 1}
                    </td>
                    <td className="py-3 px-4 font-medium text-stone-900">
                      {item.TenLoaiVanBan}
                    </td>
                    <td className="py-3 px-4 text-stone-600 leading-relaxed">
                      {item.MoTa ? (
                        item.MoTa
                      ) : (
                        <span className="text-stone-400">Chưa có mô tả</span>
                      )}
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
                          onClick={() => openDeleteDialog(item)}
                          className="h-8 px-2.5 bg-transparent hover:bg-red-50 text-[#991B1B] text-sm font-medium rounded-[2px] transition-colors cursor-pointer"
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Hộp thoại Thêm mới / Cập nhật Loại văn bản */}
      <Modal
        isOpen={formOpen}
        onClose={closeFormModal}
        title={editingItem ? 'Cập nhật loại văn bản' : 'Thêm loại văn bản mới'}
        subtitle="Tên loại văn bản không được trùng lặp trên hệ thống."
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

          <div>
            <label
              htmlFor="tenLoaiVanBan"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Tên loại văn bản <span className="text-[#991B1B]">*</span>
            </label>
            <input
              id="tenLoaiVanBan"
              type="text"
              autoFocus
              maxLength={100}
              value={tenLoai}
              onChange={(e) => {
                setTenLoai(e.target.value);
                if (fieldErrors.TenLoaiVanBan) {
                  setFieldErrors((prev) => ({ ...prev, TenLoaiVanBan: '' }));
                }
              }}
              placeholder="Ví dụ: Nghị định, Quyết định, Công văn..."
              className={`w-full h-9 px-3 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                fieldErrors.TenLoaiVanBan
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.TenLoaiVanBan && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">
                {fieldErrors.TenLoaiVanBan}
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="moTaLoai" className="block text-[13px] font-medium text-stone-700">
                Mô tả (không bắt buộc)
              </label>
              <span className="font-mono text-[11px] text-stone-400">
                {moTa.trim().length}/500
              </span>
            </div>
            <textarea
              id="moTaLoai"
              rows={4}
              value={moTa}
              onChange={(e) => {
                setMoTa(e.target.value);
                if (fieldErrors.MoTa) {
                  setFieldErrors((prev) => ({ ...prev, MoTa: '' }));
                }
              }}
              placeholder="Nhập ghi chú phạm vi áp dụng của loại văn bản này..."
              className={`w-full px-3 py-2 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors resize-none focus:outline-none focus:ring-1 ${
                fieldErrors.MoTa
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.MoTa && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.MoTa}</p>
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
                  : editingItem
                    ? 'Lưu thay đổi'
                    : 'Thêm loại văn bản'}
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

      {/* Hộp thoại Xác nhận xóa */}
      <ConfirmDialog
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Xác nhận xóa loại văn bản"
        message="Bạn có chắc chắn muốn xóa loại văn bản này khỏi danh mục hệ thống? Thao tác không thể hoàn tác."
        detail={
          deletingItem ? (
            <div>
              <p className="font-medium text-stone-900">{deletingItem.TenLoaiVanBan}</p>
              {deletingItem.MoTa && (
                <p className="text-xs text-stone-500 mt-0.5">{deletingItem.MoTa}</p>
              )}
            </div>
          ) : null
        }
        confirmLabel="Xóa loại văn bản"
        loading={deleting}
        errorMessage={deleteError}
      />
    </div>
  );
}