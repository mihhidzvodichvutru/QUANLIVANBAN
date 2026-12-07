import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, RefreshCw, Upload, X } from 'lucide-react';
import vanBanApi from '../api/vanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/StatusBadge';
import ConfirmDialog from '../components/ConfirmDialog';
import VanBanDetailModal from '../components/VanBanDetailModal';

const MAX_FILES_PER_BATCH = 10;
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg'];
const POLL_INTERVAL_MS = 3500;
const LOW_CONFIDENCE_THRESHOLD = 80;
const LIMIT_OPTIONS = [10, 20, 50];

const STATUS_TABS = [
  { key: '', label: 'Tất cả' },
  { key: 'Đang chờ OCR', label: 'Đang chờ OCR' },
  { key: 'Đang xử lý', label: 'Đang xử lý' },
  { key: 'Chờ hậu kiểm', label: 'Chờ hậu kiểm' },
  { key: 'Lỗi', label: 'Lỗi' },
];

const EMPTY_COUNTS = {
  total: 0,
  'Đang chờ OCR': 0,
  'Đang xử lý': 0,
  'Chờ hậu kiểm': 0,
  Lỗi: 0,
};

function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function isAllowedFile(file) {
  if (!file) return false;
  const lowerName = (file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime = !file.type || ALLOWED_MIME_TYPES.has(file.type);
  return hasAllowedExt && hasAllowedMime;
}

function buildFileKey(file) {
  return `${file.name}_${file.size}_${file.lastModified}`;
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

export default function SoHoaPage() {
  const toast = useToast();
  const fileInputRef = useRef(null);
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  // Trạng thái khối Upload đa tệp
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [selectionErrors, setSelectionErrors] = useState([]);
  const [uploadError, setUploadError] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Trạng thái khối Bảng hàng đợi + Polling
  const [query, setQuery] = useState({ status: '', page: 1, limit: 20 });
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

  // Trạng thái Quét lại OCR, Xem chi tiết & Xác nhận xóa
  const [retryingId, setRetryingId] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [deletingItem, setDeletingItem] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchHangDoi = useCallback(async (params, { silent = false } = {}) => {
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

      const parsed = parseApiError(err, 'Không thể tải danh sách hàng đợi số hóa.');
      const firstFieldError = Object.values(parsed.fieldErrors)[0];
      setLoadError(firstFieldError || parsed.message);
    } finally {
      if (isMountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Tải hàng đợi mỗi khi đổi bộ lọc trạng thái hoặc trang
  useEffect(() => {
    fetchHangDoi(query, { silent: false });
  }, [fetchHangDoi, query]);

  // Kiểm tra còn bản ghi đang xử lý trong toàn bộ hàng đợi hay không
  const activeJobCount =
    (counts['Đang chờ OCR'] || 0) + (counts['Đang xử lý'] || 0);
  const hasActiveJobs =
    activeJobCount > 0 ||
    items.some((item) =>
      ['Đang chờ OCR', 'Đang xử lý'].includes(item.TrangThaiXuLy)
    );

  // Polling an toàn: tự dừng ngay khi không còn job đang chạy và dọn sạch khi rời trang
  useEffect(() => {
    if (loading || loadError || !hasActiveJobs) return undefined;

    const timerId = setTimeout(() => {
      fetchHangDoi(query, { silent: true });
    }, POLL_INTERVAL_MS);

    return () => clearTimeout(timerId);
  }, [loading, loadError, hasActiveJobs, lastSyncedAt, query, fetchHangDoi]);

  const appendFiles = (incomingFileList) => {
    const incoming = Array.from(incomingFileList || []);
    if (incoming.length === 0) return;

    setUploadError('');
    const errors = [];
    const existingKeys = new Set(selectedFiles.map(buildFileKey));
    const accepted = [...selectedFiles];

    for (const file of incoming) {
      if (!isAllowedFile(file)) {
        errors.push(
          `"${file.name}": Chỉ chấp nhận định dạng PDF, PNG hoặc JPG/JPEG.`
        );
        continue;
      }

      if (!file.size || file.size === 0) {
        errors.push(
          `"${file.name}": Tệp đang bị rỗng (0 byte), không thể số hóa.`
        );
        continue;
      }
      
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(
          `"${file.name}": Dung lượng (${formatFileSize(file.size)}) vượt quá giới hạn 15 MB.`
        );
        continue;
      }

      const key = buildFileKey(file);
      if (existingKeys.has(key)) {
        continue;
      }

      if (accepted.length >= MAX_FILES_PER_BATCH) {
        errors.push(
          `"${file.name}": Vượt quá giới hạn tối đa ${MAX_FILES_PER_BATCH} tệp cho mỗi lần tải lên.`
        );
        continue;
      }

      existingKeys.add(key);
      accepted.push(file);
    }

    setSelectedFiles(accepted);
    setSelectionErrors(errors);
  };

  const handleInputChange = (event) => {
    appendFiles(event.target.files);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (event) => {
    event.preventDefault();
    if (!uploading) setIsDragging(true);
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    if (uploading) return;
    appendFiles(event.dataTransfer?.files);
  };

  const handleRemoveSelectedFile = (targetKey) => {
    setSelectedFiles((prev) => prev.filter((f) => buildFileKey(f) !== targetKey));
    setUploadError('');
  };

  const handleClearSelectedFiles = () => {
    setSelectedFiles([]);
    setSelectionErrors([]);
    setUploadError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleUploadBatch = async () => {
    if (uploading) return;

    if (selectedFiles.length === 0) {
      setUploadError('Vui lòng chọn ít nhất 1 tệp PDF, PNG hoặc JPG/JPEG để tải lên.');
      return;
    }

    setUploadError('');
    setSelectionErrors([]);
    setUploading(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      selectedFiles.forEach((file) => {
        formData.append('files', file);
      });

      const res = await vanBanApi.uploadBatch(formData, (progressEvent) => {
        if (progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          setUploadProgress(Math.min(100, Math.max(0, percent)));
        }
      });

      const acceptedCount = Array.isArray(res.data?.data)
        ? res.data.data.length
        : selectedFiles.length;
      const rejectedFiles = Array.isArray(res.data?.rejectedFiles)
        ? res.data.rejectedFiles
        : [];

      // [Nhóm 1B - Hướng A] Nếu có tệp lỗi bị cô lập trong lô 202 -> hiện rõ danh sách lý do tiếng Việt
      if (rejectedFiles.length > 0) {
        setSelectionErrors(
          rejectedFiles.map((item) => `"${item.fileName}": ${item.reason}`)
        );
      }

      toast.success(
        res.data?.message ||
          `Đã tiếp nhận ${acceptedCount} tệp và đưa vào hàng đợi xử lý OCR.`
      );

      setSelectedFiles([]);
      setUploadProgress(0);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      if (query.status !== '' || query.page !== 1) {
        setQuery((prev) => ({ ...prev, status: '', page: 1 }));
      } else {
        await fetchHangDoi(query, { silent: false });
      }
    } catch (err) {
      const parsed = parseApiError(
        err,
        'Không thể tải lên tệp vào hàng đợi số hóa. Vui lòng thử lại.'
      );
      const rejectedFiles = Array.isArray(err?.response?.data?.rejectedFiles)
        ? err.response.data.rejectedFiles
        : [];
      const fieldMsg = parsed.fieldErrors?.files;
      const finalMsg = fieldMsg || parsed.message;

      // Nếu toàn bộ lô bị từ chối (400) kèm danh sách tệp lỗi -> hiện vào khung danh sách cho gọn
      if (rejectedFiles.length > 0) {
        setSelectionErrors(
          rejectedFiles.map((item) => `"${item.fileName}": ${item.reason}`)
        );
        setUploadError('');
      } else {
        setUploadError(finalMsg);
      }

      toast.error(finalMsg);
    } finally {
      if (isMountedRef.current) {
        setUploading(false);
        setUploadProgress(0);
      }
    }
  };

  const handleRetryOcr = async (item) => {
    if (retryingId) return;
    setRetryingId(item.MaVanBan);
    try {
      const res = await vanBanApi.retryOcr(item.MaVanBan);
      toast.success(
        res.data?.message || 'Đã đưa hồ sơ trở lại hàng đợi nhận dạng OCR.'
      );
      await fetchHangDoi(query, { silent: false });
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể gửi yêu cầu quét lại OCR.');
      toast.error(parsed.message);
    } finally {
      if (isMountedRef.current) {
        setRetryingId(null);
      }
    }
  };

  const handleStatusTabChange = (statusKey) => {
    if (statusKey === query.status) return;
    setQuery((prev) => ({ ...prev, status: statusKey, page: 1 }));
  };

  const handleLimitChange = (newLimit) => {
    setQuery((prev) => ({ ...prev, page: 1, limit: Number(newLimit) }));
  };

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > pagination.totalPages || loading) return;
    setQuery((prev) => ({ ...prev, page: newPage }));
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    setDeleting(true);
    setDeleteError('');

    try {
      await vanBanApi.remove(deletingItem.MaVanBan);
      const label =
        deletingItem.SoKyHieu || deletingItem.TenTepGoc || 'hồ sơ văn bản';
      toast.success(`Đã xóa "${label}" khỏi hàng đợi số hóa.`);
      setDeletingItem(null);

      if (items.length === 1 && query.page > 1) {
        setQuery((prev) => ({ ...prev, page: prev.page - 1 }));
      } else {
        await fetchHangDoi(query, { silent: false });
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

  const totalSelectedSize = selectedFiles.reduce((sum, f) => sum + f.size, 0);
  const startIndex =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(pagination.page * pagination.limit, pagination.totalItems);

  return (
    <div className="max-w-6xl space-y-6">
      {/* Tiêu đề trang */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Số hóa & Tải tệp OCR
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Tải lên đồng thời nhiều tệp văn bản gốc (PDF, PNG, JPG/JPEG) vào hàng đợi xử lý AI OCR và chuyển thẳng sang hậu kiểm sau khi hoàn tất.
          </p>
        </div>

        {(counts['Chờ hậu kiểm'] || 0) > 0 && (
          <Link
            to="/hau-kiem"
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors inline-flex items-center gap-2"
          >
            <span>Mở danh sách hậu kiểm</span>
            <span className="font-mono text-xs px-1.5 py-0 bg-white/20 rounded-[2px]">
              {counts['Chờ hậu kiểm']}
            </span>
          </Link>
        )}
      </div>

      {/* KHỐI 1: VÙNG TIẾP NHẬN ĐA TỆP */}
      <section className="bg-white border border-stone-200 rounded-[4px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">
              Tải lên lô tệp văn bản gốc
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Chấp nhận tối đa <span className="font-mono font-medium text-stone-700">10</span> tệp mỗi lần gửi, định dạng{' '}
              <span className="font-mono text-stone-700">PDF / PNG / JPG</span>, dung lượng không quá{' '}
              <span className="font-mono font-medium text-stone-700">15 MB</span>/tệp.
            </p>
          </div>

          {selectedFiles.length > 0 && !uploading && (
            <button
              type="button"
              onClick={handleClearSelectedFiles}
              className="text-xs font-medium text-[#991B1B] hover:underline cursor-pointer"
            >
              Bỏ chọn tất cả
            </button>
          )}
        </div>

        {/* Khung kéo thả / chọn tệp */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => {
            if (!uploading) fileInputRef.current?.click();
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !uploading) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`border border-dashed rounded-[4px] px-6 py-8 text-center transition-colors ${
            uploading
              ? 'border-stone-200 bg-stone-50 cursor-not-allowed opacity-70'
              : isDragging
                ? 'border-[#14532D] bg-[#F0FDF4]/60 cursor-pointer'
                : 'border-stone-300 bg-[#FAF9F6] hover:border-[#14532D] cursor-pointer'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            disabled={uploading}
            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            onChange={handleInputChange}
            className="hidden"
          />

          <div className="mx-auto w-9 h-9 rounded-[2px] bg-white border border-stone-200 flex items-center justify-center text-[#14532D] mb-2.5">
            <Upload className="w-4 h-4" strokeWidth={1.5} />
          </div>

          <p className="text-sm font-medium text-stone-900">
            Kéo thả tệp vào đây hoặc nhấn để chọn từ máy tính
          </p>
          <p className="text-xs text-stone-500 mt-1">
            Hỗ trợ giữ nguyên tên tệp tiếng Việt có dấu · Đã chọn{' '}
            <span className="font-mono font-medium text-stone-800">
              {selectedFiles.length}/{MAX_FILES_PER_BATCH}
            </span>{' '}
            tệp
          </p>
        </div>

        {/* Lỗi kiểm tra sơ bộ từng tệp */}
        {selectionErrors.length > 0 && (
          <div
            role="alert"
            className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] space-y-1"
          >
            <p className="text-xs font-semibold text-[#991B1B]">
              Một số tệp không hợp lệ đã bị bỏ qua:
            </p>
            <ul className="list-disc pl-4 space-y-0.5">
              {selectionErrors.map((msg, idx) => (
                <li key={`${msg}-${idx}`} className="text-xs text-[#991B1B]">
                  {msg}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Lỗi trả về từ Backend (400 / 503 / 500) */}
        {uploadError && (
          <div
            role="alert"
            className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
          >
            {uploadError}
          </div>
        )}

        {/* Danh sách tệp đang chờ gửi */}
        {selectedFiles.length > 0 && (
          <div className="border border-stone-200 rounded-[4px] overflow-hidden">
            <div className="px-3.5 py-2 bg-stone-100 border-b border-stone-200 flex items-center justify-between text-xs text-stone-600">
              <span className="font-medium">
                Danh sách chờ tải lên ({selectedFiles.length} tệp)
              </span>
              <span className="font-mono text-[11px] text-stone-500">
                Tổng dung lượng: {formatFileSize(totalSelectedSize)}
              </span>
            </div>

            <ul className="divide-y divide-stone-200 max-h-56 overflow-y-auto bg-white">
              {selectedFiles.map((file) => {
                const key = buildFileKey(file);
                return (
                  <li
                    key={key}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText
                        className="w-4 h-4 text-stone-400 shrink-0"
                        strokeWidth={1.5}
                      />
                      <span className="text-stone-900 truncate" title={file.name}>
                        {file.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs text-stone-500">
                        {formatFileSize(file.size)}
                      </span>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => handleRemoveSelectedFile(key)}
                        aria-label={`Bỏ tệp ${file.name}`}
                        title="Gỡ tệp này"
                        className="h-6 w-6 flex items-center justify-center text-stone-400 hover:text-[#991B1B] hover:bg-red-50 rounded-[2px] transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {/* Thanh tiến trình tải lên */}
        {uploading && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-stone-700">
                {uploadProgress < 100
                  ? 'Đang gửi tệp lên máy chủ...'
                  : 'Đang lưu tệp gốc lên đám mây và đưa vào hàng đợi OCR...'}
              </span>
              <span className="font-mono font-medium text-[#14532D]">
                {uploadProgress}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-200 rounded-[2px] overflow-hidden">
              <div
                className="h-full bg-[#14532D] transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {/* Nút gửi lô tệp */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={uploading || selectedFiles.length === 0}
            onClick={handleUploadBatch}
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {uploading
              ? 'Đang tải lên...'
              : `Tải lên & Xếp hàng đợi${
                  selectedFiles.length > 0 ? ` (${selectedFiles.length} tệp)` : ''
                }`}
          </button>
        </div>
      </section>

      {/* KHỐI 2: BẢNG THEO DÕI HÀNG ĐỢI SỐ HÓA & POLLING TỰ DỪNG */}
      <section className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        <div className="p-4 border-b border-stone-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-stone-900">
                Hàng đợi xử lý số hóa
              </h2>
              {hasActiveJobs && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#14532D] bg-[#F0FDF4] border border-green-200 px-2 py-0.5 rounded-[2px]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#14532D] animate-pulse" />
                  Đang tự động cập nhật ({activeJobCount} hồ sơ đang chạy)
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="hang-doi-limit"
                  className="text-xs font-medium text-stone-600"
                >
                  Hiển thị
                </label>
                <select
                  id="hang-doi-limit"
                  value={query.limit}
                  onChange={(e) => handleLimitChange(e.target.value)}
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
                onClick={() => fetchHangDoi(query, { silent: false })}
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

          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_TABS.map((tab) => {
              const isActive = query.status === tab.key;
              const tabCount =
                tab.key === '' ? counts.total || 0 : counts[tab.key] || 0;

              return (
                <button
                  key={tab.key || 'all'}
                  type="button"
                  onClick={() => handleStatusTabChange(tab.key)}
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

        {/* Nội dung bảng hàng đợi */}
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchHangDoi(query, { silent: false })}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tải danh sách hàng đợi số hóa...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-stone-800">
              {query.status
                ? `Không có hồ sơ nào ở trạng thái "${query.status}".`
                : 'Hàng đợi số hóa hiện đang trống.'}
            </p>
            <p className="text-xs text-stone-500">
              {query.status
                ? 'Chọn thẻ "Tất cả" để xem toàn bộ hồ sơ trong hàng đợi.'
                : 'Chọn tệp PDF hoặc ảnh văn bản ở khung phía trên để bắt đầu đẩy vào hàng đợi OCR.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse text-left">
                <thead>
                  <tr className="bg-stone-100 border-b border-stone-200">
                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Tệp văn bản & Siêu dữ liệu nháp
                    </th>
                    <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Trạng thái
                    </th>
                    <th className="py-3 px-4 w-32 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Độ tin cậy
                    </th>
                    <th className="py-3 px-4 w-36 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Thời gian tạo
                    </th>
                    <th className="py-3 px-4 w-56 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const readyForReview = ['Chờ hậu kiểm', 'Lỗi'].includes(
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
                            onClick={() => setDetailId(item.MaVanBan)}
                            className="text-left font-medium text-stone-900 hover:text-[#14532D] break-words cursor-pointer"
                          >
                            {item.TenTepGoc || item.SoKyHieu || 'Tệp văn bản không tên'}
                          </button>

                          {(item.SoKyHieu || item.NgayBanHanh) && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-stone-600">
                              {item.SoKyHieu && (
                                <span className="font-mono text-stone-800">
                                  Số hiệu: {item.SoKyHieu}
                                </span>
                              )}
                              {item.NgayBanHanh && (
                                <span className="font-mono text-stone-500">
                                  Ngày BH: {formatIsoDate(item.NgayBanHanh)}
                                </span>
                              )}
                            </div>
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
                          <div className="inline-flex items-center gap-1">
                            {readyForReview && (
                              <Link
                                to={`/hau-kiem/${item.MaVanBan}`}
                                className="h-8 px-2.5 bg-[#14532D] hover:bg-[#166534] text-white text-xs font-medium rounded-[2px] border border-[#14532D] transition-colors inline-flex items-center"
                              >
                                Hậu kiểm
                              </Link>
                            )}

                            {item.TrangThaiXuLy === 'Lỗi' && (
                              <button
                                type="button"
                                disabled={Boolean(retryingId)}
                                onClick={() => handleRetryOcr(item)}
                                className="h-8 px-2 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer"
                              >
                                {isRetrying ? 'Đang gửi...' : 'Quét lại'}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setDetailId(item.MaVanBan)}
                              className="h-8 px-2 bg-transparent hover:bg-stone-100 text-[#14532D] text-xs font-medium rounded-[2px] transition-colors cursor-pointer"
                            >
                              Xem
                            </button>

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
                hồ sơ hàng đợi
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
      </section>

      {/* Hộp thoại Xem chi tiết & Xem trước bản gốc Cloudinary */}
      <VanBanDetailModal
        vanBanId={detailId}
        isOpen={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        canEdit={false}
      />

      {/* Hộp thoại Xác nhận xóa hồ sơ trong hàng đợi */}
      <ConfirmDialog
        isOpen={Boolean(deletingItem)}
        onClose={() => setDeletingItem(null)}
        onConfirm={handleConfirmDelete}
        title="Xác nhận xóa hồ sơ khỏi hàng đợi"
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