import { useCallback, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import vanBanApi, { extractDownloadFilename, parseBlobError } from '../api/vanBanApi';
import loaiVanBanApi from '../api/loaiVanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import ConfirmDialog from '../components/ConfirmDialog';
import VanBanDetailModal, {
  STATUS_BADGE_STYLES,
  formatIsoDate,
} from '../components/VanBanDetailModal';
import VanBanFormModal from '../components/VanBanFormModal';

const LIMIT_OPTIONS = [10, 20, 50];
const STATUS_FILTER_OPTIONS = [
  'Đã lưu trữ',
  'Chờ hậu kiểm',
  'Đang chờ OCR',
  'Đang xử lý',
  'Lỗi',
];

export default function TraCuuVanBanPage() {
  const { user } = useAuth();
  const toast = useToast();
  const searchInputRef = useRef(null);

  const isVanThu = user?.VaiTro === 'VanThu';
  const isCanBo = user?.VaiTro === 'CanBo';

  // Danh mục loại văn bản cho bộ lọc và Modal Thêm/Sửa
  const [categories, setCategories] = useState([]);

  // Giá trị trên thanh tìm kiếm / bộ lọc
  const [qInput, setQInput] = useState('');
  const [maLoaiInput, setMaLoaiInput] = useState('');
  const [trangThaiInput, setTrangThaiInput] = useState('');
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [filterError, setFilterError] = useState('');

  // Tham số truy vấn đang áp dụng gọi API
  const [query, setQuery] = useState({
    q: '',
    maLoai: '',
    trangThai: '',
    fromDate: '',
    toDate: '',
    page: 1,
    limit: 20,
  });

  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [downloadingId, setDownloadingId] = useState(null);

  // Hộp thoại Xem chi tiết / Thêm-Sửa / Xác nhận xóa
  const [detailId, setDetailId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Tải danh mục loại văn bản dùng chung
  useEffect(() => {
    let active = true;
    loaiVanBanApi
      .getAll()
      .then((res) => {
        if (active) {
          setCategories(Array.isArray(res.data?.data) ? res.data.data : []);
        }
      })
      .catch(() => {
        // Không làm chặn luồng tra cứu nếu tải danh mục lỗi nhất thời
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchDocuments = useCallback(async (params) => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await vanBanApi.getList(params);
      setItems(Array.isArray(res.data?.data) ? res.data.data : []);
      setPagination(
        res.data?.pagination || {
          page: params.page,
          limit: params.limit,
          totalItems: 0,
          totalPages: 0,
        }
      );
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể tải danh sách văn bản.');
      const firstFieldError = Object.values(parsed.fieldErrors)[0];
      setLoadError(firstFieldError || parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments(query);
  }, [fetchDocuments, query]);

  // Phím tắt thật: Ctrl + K để đưa con trỏ vào thanh tìm kiếm toàn văn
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

  const handleApplyFilter = (e) => {
    e.preventDefault();
    setFilterError('');

    if (fromDateInput && toDateInput && fromDateInput > toDateInput) {
      setFilterError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      return;
    }

    setQuery((prev) => ({
      ...prev,
      page: 1,
      q: qInput.trim(),
      maLoai: maLoaiInput,
      trangThai: isCanBo ? '' : trangThaiInput,
      fromDate: fromDateInput,
      toDate: toDateInput,
    }));
  };

  const handleResetFilter = () => {
    setQInput('');
    setMaLoaiInput('');
    setTrangThaiInput('');
    setFromDateInput('');
    setToDateInput('');
    setFilterError('');
    setQuery((prev) => ({
      q: '',
      maLoai: '',
      trangThai: '',
      fromDate: '',
      toDate: '',
      page: 1,
      limit: prev.limit,
    }));
  };

  const handleLimitChange = (newLimit) => {
    setQuery((prev) => ({ ...prev, page: 1, limit: Number(newLimit) }));
  };

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > pagination.totalPages || loading) return;
    setQuery((prev) => ({ ...prev, page: newPage }));
  };

  const handleQuickDownload = async (item) => {
    if (downloadingId) return;
    setDownloadingId(item.MaVanBan);

    try {
      const res = await vanBanApi.download(item.MaVanBan);
      const fileName = extractDownloadFilename(res.headers, item.SoKyHieu || 'van-ban');
      const blobUrl = window.URL.createObjectURL(res.data);

      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      toast.success(`Đã tải xuống tệp "${fileName}".`);
    } catch (err) {
      const msg = await parseBlobError(err);
      toast.error(msg);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await vanBanApi.remove(deletingItem.MaVanBan);
      toast.success(`Đã xóa hồ sơ văn bản "${deletingItem.SoKyHieu || deletingItem.MaVanBan}".`);
      setDeletingItem(null);
      await fetchDocuments(query);
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể xóa hồ sơ văn bản này.');
      setDeleteError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  const openCreateModal = () => {
    setEditingId(null);
    setFormOpen(true);
  };

  const openEditModal = (id) => {
    setDetailId(null);
    setEditingId(id);
    setFormOpen(true);
  };

  const hasActiveFilter = Boolean(
    query.q || query.maLoai || query.trangThai || query.fromDate || query.toDate
  );
  const startIndex =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(pagination.page * pagination.limit, pagination.totalItems);

  return (
    <div className="max-w-6xl space-y-6">
      {/* Tiêu đề & nút Thêm văn bản (chỉ hiển thị cho Nhân viên Văn thư) */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Tra cứu văn bản
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            {isCanBo
              ? 'Tìm kiếm toàn văn, xem chi tiết và tải xuống bản gốc các văn bản đã lưu trữ chính thức.'
              : 'Tìm kiếm toàn văn theo số ký hiệu, trích yếu hoặc nội dung văn bản kết hợp lọc đa tiêu chí.'}
          </p>
        </div>

        {isVanThu && (
          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors duration-150 cursor-pointer"
          >
            Thêm văn bản
          </button>
        )}
      </div>

      {/* Khối tìm kiếm toàn văn & bộ lọc */}
      <form
        onSubmit={handleApplyFilter}
        className="bg-white border border-stone-200 rounded-[4px] p-4 space-y-3"
      >
        {/* Dòng 1: Ô tìm kiếm toàn văn (Ctrl K) + nút Tìm kiếm */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[260px]">
            <Search
              className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Nhập số ký hiệu, trích yếu, cơ quan ban hành hoặc từ khóa trong nội dung toàn văn..."
              className="w-full h-9 pl-9 pr-16 bg-white text-sm text-stone-900 placeholder:text-stone-400 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
            />
            <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-stone-100 text-stone-500 border border-stone-200 rounded-[2px] absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
              Ctrl K
            </kbd>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 cursor-pointer"
          >
            Tìm kiếm
          </button>

          {(hasActiveFilter ||
            qInput ||
            maLoaiInput ||
            trangThaiInput ||
            fromDateInput ||
            toDateInput) && (
            <button
              type="button"
              onClick={handleResetFilter}
              disabled={loading}
              className="h-9 px-3.5 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Đặt lại
            </button>
          )}
        </div>

        {/* Dòng 2: Lọc Loại văn bản, Trạng thái (Admin/VanThu), Khoảng ngày, Số dòng */}
        <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="filter-loai"
                className="block text-xs font-medium text-stone-600 mb-1"
              >
                Loại văn bản
              </label>
              <select
                id="filter-loai"
                value={maLoaiInput}
                onChange={(e) => setMaLoaiInput(e.target.value)}
                className="h-9 px-3 bg-white text-sm text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              >
                <option value="">Tất cả loại văn bản</option>
                {categories.map((cat) => (
                  <option key={cat.MaLoai} value={cat.MaLoai}>
                    {cat.TenLoaiVanBan}
                  </option>
                ))}
              </select>
            </div>

            {!isCanBo && (
              <div>
                <label
                  htmlFor="filter-status"
                  className="block text-xs font-medium text-stone-600 mb-1"
                >
                  Trạng thái
                </label>
                <select
                  id="filter-status"
                  value={trangThaiInput}
                  onChange={(e) => setTrangThaiInput(e.target.value)}
                  className="h-9 px-3 bg-white text-sm text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
                >
                  <option value="">Tất cả trạng thái</option>
                  {STATUS_FILTER_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="filter-from-date"
                className="block text-xs font-medium text-stone-600 mb-1"
              >
                Ban hành từ ngày
              </label>
              <input
                id="filter-from-date"
                type="date"
                value={fromDateInput}
                onChange={(e) => {
                  setFromDateInput(e.target.value);
                  if (filterError) setFilterError('');
                }}
                className="h-9 px-3 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label
                htmlFor="filter-to-date"
                className="block text-xs font-medium text-stone-600 mb-1"
              >
                Đến ngày
              </label>
              <input
                id="filter-to-date"
                type="date"
                value={toDateInput}
                onChange={(e) => {
                  setToDateInput(e.target.value);
                  if (filterError) setFilterError('');
                }}
                className="h-9 px-3 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="filter-limit" className="text-xs font-medium text-stone-600">
              Hiển thị
            </label>
            <select
              id="filter-limit"
              value={query.limit}
              onChange={(e) => handleLimitChange(e.target.value)}
              className="h-9 px-2.5 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
            >
              {LIMIT_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size} dòng
                </option>
              ))}
            </select>
          </div>
        </div>

        {filterError && <p className="text-xs font-medium text-[#991B1B]">{filterError}</p>}
      </form>

      {/* Bảng kết quả tra cứu + phân trang */}
      <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchDocuments(query)}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tra cứu hồ sơ văn bản...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-stone-800">
              {hasActiveFilter
                ? 'Không tìm thấy văn bản nào khớp với tiêu chí tra cứu.'
                : 'Chưa có hồ sơ văn bản nào trong kho lưu trữ.'}
            </p>
            <p className="text-xs text-stone-500">
              {hasActiveFilter
                ? 'Hãy thử rút gọn từ khóa tìm kiếm hoặc nhấn "Đặt lại" bộ lọc.'
                : isVanThu
                  ? 'Nhấn "Thêm văn bản" ở góc trên bên phải để thêm hồ sơ đầu tiên.'
                  : 'Các văn bản đã lưu trữ chính thức sẽ hiển thị tại đây.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse text-left">
                <thead>
                  <tr className="bg-stone-100 border-b border-stone-200">
                    <th className="py-3 px-4 w-44 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Số / Ký hiệu
                    </th>
                    <th className="py-3 px-4 w-32 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Ngày ban hành
                    </th>
                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Trích yếu & Cơ quan ban hành
                    </th>
                    <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Loại văn bản
                    </th>
                    {!isCanBo && (
                      <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                        Trạng thái
                      </th>
                    )}
                    <th className="py-3 px-4 w-48 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr
                      key={item.MaVanBan}
                      className="border-b border-stone-200 last:border-b-0 hover:bg-stone-50 transition-colors"
                    >
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setDetailId(item.MaVanBan)}
                          className="font-mono text-[13px] font-medium text-[#14532D] hover:underline text-left cursor-pointer"
                        >
                          {item.SoKyHieu || 'Chưa có số hiệu'}
                        </button>
                      </td>

                      <td className="py-3 px-4 align-top font-mono text-[13px] text-stone-700 whitespace-nowrap">
                        {formatIsoDate(item.NgayBanHanh)}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <button
                          type="button"
                          onClick={() => setDetailId(item.MaVanBan)}
                          className="text-left font-medium text-stone-900 hover:text-[#14532D] leading-snug line-clamp-2 cursor-pointer"
                        >
                          {item.TrichYeu || 'Chưa có trích yếu'}
                        </button>
                        {item.CoQuanBanHanh && (
                          <p className="text-xs text-stone-500 mt-1">{item.CoQuanBanHanh}</p>
                        )}
                        {query.q && item.TrichDoan && (
                          <p className="text-xs text-stone-500 mt-1 line-clamp-1">
                            Toàn văn: {item.TrichDoan}...
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        {item.TenLoaiVanBan ? (
                          <span className="inline-block text-xs font-medium px-2 py-0.5 bg-stone-100 text-stone-700 border border-stone-200 rounded-[2px]">
                            {item.TenLoaiVanBan}
                          </span>
                        ) : (
                          <span className="text-xs text-stone-400">Chưa phân loại</span>
                        )}
                      </td>

                      {!isCanBo && (
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <span
                            className={`inline-block text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                              STATUS_BADGE_STYLES[item.TrangThaiXuLy] ||
                              'bg-stone-100 text-stone-700 border-stone-300'
                            }`}
                          >
                            {item.TrangThaiXuLy}
                          </span>
                        </td>
                      )}

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDetailId(item.MaVanBan)}
                            className="h-8 px-2 bg-transparent hover:bg-stone-100 text-[#14532D] text-sm font-medium rounded-[2px] transition-colors cursor-pointer"
                          >
                            Xem
                          </button>

                          {item.DuongDanTep && (
                            <button
                              type="button"
                              disabled={downloadingId === item.MaVanBan}
                              onClick={() => handleQuickDownload(item)}
                              className="h-8 px-2 bg-transparent hover:bg-stone-100 text-stone-700 text-sm font-medium rounded-[2px] transition-colors disabled:opacity-50 cursor-pointer"
                            >
                              {downloadingId === item.MaVanBan ? 'Đang tải' : 'Tải'}
                            </button>
                          )}

                          {isVanThu && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item.MaVanBan)}
                                className="h-8 px-2 bg-transparent hover:bg-stone-100 text-stone-700 text-sm font-medium rounded-[2px] transition-colors cursor-pointer"
                              >
                                Sửa
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingItem(item);
                                  setDeleteError('');
                                }}
                                className="h-8 px-2 bg-transparent hover:bg-red-50 text-[#991B1B] text-sm font-medium rounded-[2px] transition-colors cursor-pointer"
                              >
                                Xóa
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Chân bảng phân trang */}
            <div className="px-4 py-3 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-stone-600">
                Hiển thị{' '}
                <span className="font-mono font-medium text-stone-900">
                  {startIndex}–{endIndex}
                </span>{' '}
                trên tổng số{' '}
                <span className="font-mono font-medium text-stone-900">
                  {pagination.totalItems}
                </span>{' '}
                văn bản
              </p>

              <div className="flex items-center gap-2">
                <span className="text-xs text-stone-600 mr-2">
                  Trang{' '}
                  <span className="font-mono font-medium text-stone-900">{pagination.page}</span> /{' '}
                  <span className="font-mono font-medium text-stone-900">
                    {Math.max(pagination.totalPages, 1)}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page - 1)}
                  disabled={pagination.page <= 1 || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page + 1)}
                  disabled={pagination.page >= pagination.totalPages || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Hộp thoại Xem chi tiết & Xem trước tệp gốc Cloudinary */}
      <VanBanDetailModal
        vanBanId={detailId}
        isOpen={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        canEdit={isVanThu}
        onRequestEdit={(doc) => openEditModal(doc.MaVanBan)}
      />

      {/* Hộp thoại Thêm mới / Cập nhật hồ sơ (riêng Văn thư) */}
      {isVanThu && (
        <VanBanFormModal
          isOpen={formOpen}
          onClose={() => setFormOpen(false)}
          editingId={editingId}
          categories={categories}
          onSaved={() => fetchDocuments(query)}
        />
      )}

      {/* Hộp thoại Xác nhận xóa hồ sơ (riêng Văn thư) */}
      <ConfirmDialog
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Xác nhận xóa hồ sơ văn bản"
        message="Bạn có chắc chắn muốn xóa hồ sơ này cùng tệp văn bản gốc đính kèm? Thao tác không thể hoàn tác."
        detail={
          deletingItem ? (
            <div>
              <p className="font-mono text-[13px] font-medium text-stone-900">
                {deletingItem.SoKyHieu || 'Chưa có số hiệu'}
              </p>
              <p className="text-xs text-stone-600 mt-0.5 line-clamp-2">
                {deletingItem.TrichYeu}
              </p>
            </div>
          ) : null
        }
        confirmLabel="Xóa văn bản"
        loading={deleting}
        errorMessage={deleteError}
      />
    </div>
  );
}