import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import vanBanApi from '../api/vanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/StatusBadge';
import ConfirmDialog from '../components/ConfirmDialog';

const POLL_INTERVAL_MS = 3500;
const LOW_CONFIDENCE_THRESHOLD = 80;
const LIMIT_OPTIONS = [10, 20, 50];

const FILTER_TABS = [
  { key: 'Chờ hậu kiểm', label: 'Chờ hậu kiểm' },
  { key: 'Lỗi', label: 'Hồ sơ lỗi OCR' },
  { key: '', label: 'Tất cả hàng đợi' },
];

const EMPTY_COUNTS = {
  total: 0,
  'Đang chờ OCR': 0,
  'Đang xử lý': 0,
  'Chờ hậu kiểm': 0,
  Lỗi: 0,
};

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatIsoDate(isoDate) {
  if (!isoDate) return '';
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function renderConfidenceBadge(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return <span className="font-mono text-xs text-stone-400">—</span>;
  }
  const score = Number(rawValue);
  if (!Number.isFinite(score)) {
    return <span className="font-mono text-xs text-stone-400">—</span>;
  }

  const isLow = score < LOW_CONFIDENCE_THRESHOLD;
  return (
    <div className="inline-flex flex-col items-start gap-0.5">
      <span
        className={`inline-flex items-center font-mono text-xs font-medium px-2 py-0.5 border rounded-[2px] whitespace-nowrap ${
          isLow
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : 'bg-[#F0FDF4] text-[#166534] border-green-200'
        }`}
      >
        {score.toFixed(1)}%
      </span>
      {isLow && (
        <span className="text-[11px] text-amber-800 whitespace-nowrap">
          Cần rà soát kỹ
        </span>
      )}
    </div>
  );
}

export default function HauKiemListPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  const [query, setQuery] = useState({
    status: 'Chờ hậu kiểm',
    page: 1,
    limit: 20,
  });
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState(0);

  // Trạng thái thao tác Quét lại OCR & Xóa
  const [retryingId, setRetryingId] = useState(null);
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchList = useCallback(async (params, { silent = false } = {}) => {
    const seq = ++requestSeqRef.current;

    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setLoadError('');
    }

    try {
      const res = await vanBanApi.getHangDoi(params);
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;

      setItems(Array.isArray(res.data?.data) ? res.data.data : []);
      setCounts(res.data?.counts || EMPTY_COUNTS);
      setPagination(
        res.data?.pagination || {
          page: params.page,
          limit: params.limit,
          totalItems: 0,
          totalPages: 0,
        }
      );
      setLoadError('');
      setLastSyncedAt(Date.now());
    } catch (err) {
      if (!isMountedRef.current || seq !== requestSeqRef.current) return;
      const parsed = parseApiError(err, 'Không thể tải danh sách hồ sơ hậu kiểm.');
      setLoadError(parsed.message);
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchList(query, { silent: false });
  }, [fetchList, query]);

  const activeOcrCount =
    (counts['Đang chờ OCR'] || 0) + (counts['Đang xử lý'] || 0);

  // Tự động Polling khi còn hồ sơ đang chờ / đang xử lý OCR (ví dụ vừa bấm Quét lại)
  useEffect(() => {
    if (loading || loadError || activeOcrCount === 0) return undefined;

    const timerId = setTimeout(() => {
      fetchList(query, { silent: true });
    }, POLL_INTERVAL_MS);

    return () => clearTimeout(timerId);
  }, [loading, loadError, activeOcrCount, lastSyncedAt, query, fetchList]);

  const handleTabChange = (statusKey) => {
    if (statusKey === query.status) return;
    setQuery((prev) => ({ ...prev, status: statusKey, page: 1 }));
  };

  const handleRetryOcr = async (item) => {
    if (retryingId) return;
    setRetryingId(item.MaVanBan);
    try {
      const res = await vanBanApi.retryOcr(item.MaVanBan);
      toast.success(
        res.data?.message || 'Đã đưa hồ sơ trở lại hàng đợi nhận dạng OCR.'
      );
      await fetchList(query, { silent: false });
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể gửi yêu cầu quét lại OCR.');
      toast.error(parsed.message);
    } finally {
      if (isMountedRef.current) {
        setRetryingId(null);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await vanBanApi.remove(deletingItem.MaVanBan);
      const label =
        deletingItem.SoKyHieu || deletingItem.TenTepGoc || 'hồ sơ văn bản';
      toast.success(`Đã xóa "${label}" khỏi danh sách hậu kiểm.`);
      setDeletingItem(null);

      if (items.length === 1 && query.page > 1) {
        setQuery((prev) => ({ ...prev, page: prev.page - 1 }));
      } else {
        await fetchList(query, { silent: false });
      }
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể xóa hồ sơ văn bản này.');
      setDeleteError(parsed.message);
    } finally {
      if (isMountedRef.current) {
        setDeleting(false);
      }
    }
  };

  const startIndex =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(pagination.page * pagination.limit, pagination.totalItems);

  return (
    <div className="max-w-6xl space-y-6">
      {/* Tiêu đề trang */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Hậu kiểm hồ sơ
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Đối chiếu bản gốc song song với dữ liệu OCR bóc tách, hiệu đính siêu dữ liệu và phê duyệt lưu trữ chính thức.
          </p>
        </div>

        <Link
          to="/so-hoa"
          className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors inline-flex items-center"
        >
          Tải thêm tệp số hóa
        </Link>
      </div>

      {/* Bảng danh sách hồ sơ chờ hậu kiểm */}
      <section className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        <div className="p-4 border-b border-stone-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-stone-900">
                Danh sách hồ sơ cần kiểm duyệt
              </h2>
              {activeOcrCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#14532D] bg-[#F0FDF4] border border-green-200 px-2 py-0.5 rounded-[2px]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#14532D] animate-pulse" />
                  Đang nhận dạng OCR ({activeOcrCount} hồ sơ)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="hau-kiem-limit"
                  className="text-xs font-medium text-stone-600"
                >
                  Hiển thị
                </label>
                <select
                  id="hau-kiem-limit"
                  value={query.limit}
                  onChange={(e) =>
                    setQuery((prev) => ({
                      ...prev,
                      page: 1,
                      limit: Number(e.target.value),
                    }))
                  }
                  className="h-8 px-2 bg-white font-mono text-xs text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
                >
                  {LIMIT_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size} dòng
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                disabled={loading || refreshing}
                onClick={() => fetchList(query, { silent: false })}
                className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  strokeWidth={1.5}
                />
                <span>Làm mới</span>
              </button>
            </div>
          </div>

          {/* Thẻ chuyển nhanh giữa Chờ hậu kiểm / Hồ sơ lỗi / Tất cả */}
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((tab) => {
              const isActive = query.status === tab.key;
              const tabCount =
                tab.key === '' ? counts.total || 0 : counts[tab.key] || 0;

              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  onClick={() => handleTabChange(tab.key)}
                  className={`h-8 px-3 text-xs font-medium rounded-[2px] border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-[#14532D] text-white border-[#14532D]'
                      : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] px-1.5 py-0 rounded-[2px] ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    {tabCount}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Nội dung bảng */}
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchList(query, { silent: false })}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tải danh sách hồ sơ cần hậu kiểm...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-stone-800">
              {query.status === 'Chờ hậu kiểm'
                ? 'Không còn hồ sơ nào đang chờ hậu kiểm.'
                : query.status === 'Lỗi'
                  ? 'Không có hồ sơ nào bị lỗi nhận dạng OCR.'
                  : 'Hàng đợi hậu kiểm hiện đang trống.'}
            </p>
            <p className="text-xs text-stone-500">
              Bạn có thể tải thêm văn bản mới ở mục Số hóa & Tải tệp OCR hoặc chuyển thẻ lọc phía trên.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse text-left">
                <thead>
                  <tr className="bg-stone-100 border-b border-stone-200">
                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Hồ sơ & Siêu dữ liệu bóc tách
                    </th>
                    <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Trạng thái
                    </th>
                    <th className="py-3 px-4 w-32 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Độ tin cậy
                    </th>
                    <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Ngày tạo
                    </th>
                    <th className="py-3 px-4 w-56 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const canReview = ['Chờ hậu kiểm', 'Lỗi'].includes(
                      item.TrangThaiXuLy
                    );
                    const isRetrying = retryingId === item.MaVanBan;

                    return (
                      <tr
                        key={item.MaVanBan}
                        className="border-b border-stone-200 last:border-b-0 hover:bg-stone-50 transition-colors"
                      >
                        <td className="py-3 px-4 align-top">
                          <button
                            type="button"
                            onClick={() => navigate(`/hau-kiem/${item.MaVanBan}`)}
                            className="text-left font-medium text-stone-900 hover:text-[#14532D] break-words cursor-pointer"
                          >
                            {item.TenTepGoc || item.SoKyHieu || 'Tệp văn bản không tên'}
                          </button>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-stone-600">
                            <span className="font-mono text-stone-800">
                              Số hiệu: {item.SoKyHieu || 'Chưa nhận dạng'}
                            </span>
                            {item.NgayBanHanh && (
                              <span className="font-mono text-stone-500">
                                Ngày BH: {formatIsoDate(item.NgayBanHanh)}
                              </span>
                            )}
                            {item.TenLoaiVanBan && (
                              <span className="text-stone-600">
                                Loại: {item.TenLoaiVanBan}
                              </span>
                            )}
                          </div>

                          {item.CoQuanBanHanh && (
                            <p className="text-xs text-stone-500 mt-0.5 truncate max-w-xl">
                              CQBH: {item.CoQuanBanHanh}
                            </p>
                          )}

                          {item.TrangThaiXuLy === 'Lỗi' && item.ThongBaoLoi && (
                            <p className="text-xs font-medium text-[#991B1B] mt-1 break-words">
                              Lý do lỗi: {item.ThongBaoLoi}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <StatusBadge status={item.TrangThaiXuLy} />
                        </td>

                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          {renderConfidenceBadge(item.DoTinCayOCR)}
                        </td>

                        <td className="py-3 px-4 align-top font-mono text-xs text-stone-600 whitespace-nowrap">
                          {formatDateTime(item.NgayTao)}
                        </td>

                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canReview ? (
                              <Link
                                to={`/hau-kiem/${item.MaVanBan}`}
                                className="h-8 px-3 bg-[#14532D] hover:bg-[#166534] text-white text-xs font-medium rounded-[2px] border border-[#14532D] transition-colors inline-flex items-center"
                              >
                                Hậu kiểm
                              </Link>
                            ) : (
                              <Link
                                to={`/hau-kiem/${item.MaVanBan}`}
                                className="h-8 px-2.5 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors inline-flex items-center"
                              >
                                Xem
                              </Link>
                            )}

                            {canReview && (
                              <button
                                type="button"
                                disabled={Boolean(retryingId)}
                                onClick={() => handleRetryOcr(item)}
                                className="h-8 px-2.5 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                {isRetrying ? 'Đang gửi...' : 'Quét lại'}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setDeletingItem(item);
                                setDeleteError('');
                              }}
                              className="h-8 px-2 bg-transparent hover:bg-red-50 text-[#991B1B] text-xs font-medium rounded-[2px] transition-colors cursor-pointer"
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
                hồ sơ
              </p>

              <div className="flex items-center gap-2">
                <span className="text-xs text-stone-600 mr-2">
                  Trang{' '}
                  <span className="font-mono font-medium text-stone-900">
                    {pagination.page}
                  </span>{' '}
                  /{' '}
                  <span className="font-mono font-medium text-stone-900">
                    {Math.max(pagination.totalPages, 1)}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setQuery((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))
                  }
                  disabled={pagination.page <= 1 || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setQuery((prev) => ({
                      ...prev,
                      page: Math.min(pagination.totalPages, prev.page + 1),
                    }))
                  }
                  disabled={pagination.page >= pagination.totalPages || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Xác nhận xóa hồ sơ hậu kiểm"
        message="Bạn có chắc chắn muốn xóa hồ sơ này cùng tệp văn bản gốc đính kèm trên đám mây? Thao tác không thể hoàn tác."
        detail={
          deletingItem ? (
            <div>
              <p className="text-sm font-medium text-stone-900 break-words">
                {deletingItem.TenTepGoc || deletingItem.SoKyHieu || 'Hồ sơ văn bản'}
              </p>
              <p className="text-xs text-stone-500 mt-0.5">
                Trạng thái hiện tại: {deletingItem.TrangThaiXuLy}
              </p>
            </div>
          ) : null
        }
        confirmLabel="Xóa hồ sơ"
        loading={deleting}
        errorMessage={deleteError}
      />
    </div>
  );
}