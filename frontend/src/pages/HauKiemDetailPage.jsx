import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  RefreshCw,
  Save,
} from 'lucide-react';
import vanBanApi from '../api/vanBanApi';
import loaiVanBanApi from '../api/loaiVanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/StatusBadge';
import DocumentPreviewer from '../components/DocumentPreviewer';
import ConfirmDialog from '../components/ConfirmDialog';

const POLL_INTERVAL_MS = 3500;
const LOW_CONFIDENCE_THRESHOLD = 80;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

const EMPTY_FORM = {
  SoKyHieu: '',
  NgayBanHanh: '',
  CoQuanBanHanh: '',
  TrichYeu: '',
  MaLoai: '',
  NoiDungFullText: '',
};

function isValidIsoDate(dateStr) {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function mapDocToForm(doc) {
  return {
    SoKyHieu: doc?.SoKyHieu || '',
    NgayBanHanh: doc?.NgayBanHanh ? String(doc.NgayBanHanh).slice(0, 10) : '',
    CoQuanBanHanh: doc?.CoQuanBanHanh || '',
    TrichYeu: doc?.TrichYeu || '',
    MaLoai: doc?.MaLoai || '',
    NoiDungFullText: doc?.NoiDungFullText || '',
  };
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

export default function HauKiemDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const isMountedRef = useRef(true);

  const [doc, setDoc] = useState(null);
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isDirty, setIsDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [savingAction, setSavingAction] = useState(null); // 'draft' | 'approve' | null

  // Hộp thoại xác nhận Quét lại OCR
  const [retryDialogOpen, setRetryDialogOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState('');

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Tải chi tiết hồ sơ hậu kiểm & danh mục loại văn bản song song
  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [docRes, loaiRes] = await Promise.all([
        vanBanApi.getHauKiemById(id),
        loaiVanBanApi.getAll(),
      ]);
      if (!isMountedRef.current) return;

      const fetchedDoc = docRes.data?.data || null;
      setDoc(fetchedDoc);
      setForm(mapDocToForm(fetchedDoc));
      setCategories(Array.isArray(loaiRes.data?.data) ? loaiRes.data.data : []);
      setIsDirty(false);
      setFieldErrors({});
      setServerError('');
    } catch (err) {
      if (!isMountedRef.current) return;
      const parsed = parseApiError(err, 'Không thể tải hồ sơ hậu kiểm.');
      setLoadError(parsed.message);
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    loadInitialData();
  }, [loadInitialData]);

  const isProcessingOcr =
    doc?.TrangThaiXuLy === 'Đang chờ OCR' || doc?.TrangThaiXuLy === 'Đang xử lý';
  const isArchived = doc?.TrangThaiXuLy === 'Đã lưu trữ';
  const isEditable =
    doc?.TrangThaiXuLy === 'Chờ hậu kiểm' || doc?.TrangThaiXuLy === 'Lỗi';

  // Tự động Polling khi hồ sơ đang chạy OCR (nhất là sau khi bấm Quét lại OCR)
  useEffect(() => {
    if (loading || loadError || !isProcessingOcr) return undefined;

    const timerId = setTimeout(async () => {
      try {
        const res = await vanBanApi.getHauKiemById(id);
        if (!isMountedRef.current) return;
        const latest = res.data?.data || null;
        setDoc(latest);

        if (
          latest &&
          latest.TrangThaiXuLy !== 'Đang chờ OCR' &&
          latest.TrangThaiXuLy !== 'Đang xử lý'
        ) {
          setForm(mapDocToForm(latest));
          setIsDirty(false);
          setFieldErrors({});
          setServerError('');

          if (latest.TrangThaiXuLy === 'Chờ hậu kiểm') {
            toast.success('Hệ thống đã hoàn tất quét lại OCR. Dữ liệu mới đã được nạp.');
          } else if (latest.TrangThaiXuLy === 'Lỗi') {
            toast.error('Quét lại OCR thất bại. Vui lòng xem chi tiết lý do lỗi.');
          }
        }
      } catch {
        // Bỏ qua lỗi mạng thoáng qua trong lúc polling
      }
    }, POLL_INTERVAL_MS);

    return () => clearTimeout(timerId);
  }, [loading, loadError, isProcessingOcr, doc, id, toast]);

  // Cảnh báo nếu đóng/tải lại tab khi có thay đổi chưa lưu
  useEffect(() => {
    if (!isDirty) return undefined;
    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const handleFieldChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setIsDirty(true);
    setServerError('');
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const validateClientForm = (action) => {
    const errors = {};
    const isApprove = action === 'approve';

    const soKyHieu = form.SoKyHieu.trim();
    const ngayBanHanh = form.NgayBanHanh.trim();
    const coQuanBanHanh = form.CoQuanBanHanh.trim();
    const trichYeu = form.TrichYeu.trim();
    const maLoai = form.MaLoai.trim();

    if (isApprove) {
      if (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu)) {
        errors.SoKyHieu = 'Số ký hiệu bắt buộc nhập, dài từ 2 đến 50 ký tự.';
      }
      if (!isValidIsoDate(ngayBanHanh)) {
        errors.NgayBanHanh = 'Ngày ban hành bắt buộc nhập và phải hợp lệ (YYYY-MM-DD).';
      }
      if (
        coQuanBanHanh.length < 2 ||
        coQuanBanHanh.length > 255 ||
        CONTROL_CHAR_REGEX.test(coQuanBanHanh)
      ) {
        errors.CoQuanBanHanh = 'Cơ quan ban hành bắt buộc nhập, dài từ 2 đến 255 ký tự.';
      }
      if (trichYeu.length < 5 || trichYeu.length > 2000) {
        errors.TrichYeu = 'Trích yếu nội dung bắt buộc nhập, dài từ 5 đến 2000 ký tự.';
      }
      if (!maLoai) {
        errors.MaLoai = 'Vui lòng chọn loại văn bản trước khi phê duyệt lưu trữ.';
      }
    } else {
      if (
        soKyHieu &&
        (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu))
      ) {
        errors.SoKyHieu = 'Số ký hiệu phải dài từ 2 đến 50 ký tự.';
      }
      if (ngayBanHanh && !isValidIsoDate(ngayBanHanh)) {
        errors.NgayBanHanh = 'Ngày ban hành không hợp lệ.';
      }
      if (coQuanBanHanh.length > 255 || CONTROL_CHAR_REGEX.test(coQuanBanHanh)) {
        errors.CoQuanBanHanh = 'Cơ quan ban hành không được vượt quá 255 ký tự.';
      }
      if (trichYeu.length > 2000) {
        errors.TrichYeu = 'Trích yếu nội dung không được vượt quá 2000 ký tự.';
      }
    }

    return errors;
  };

  const handleSubmit = useCallback(
    async (action) => {
      if (!isEditable || savingAction) return;
      setServerError('');

      const clientErrors = validateClientForm(action);
      if (Object.keys(clientErrors).length > 0) {
        setFieldErrors(clientErrors);
        toast.error(
          action === 'approve'
            ? 'Vui lòng điền đầy đủ 5 trường thông tin bắt buộc trước khi phê duyệt.'
            : 'Vui lòng kiểm tra lại định dạng dữ liệu đang nhập.'
        );
        return;
      }

      setFieldErrors({});
      setSavingAction(action);

      try {
        const payload = {
          action,
          SoKyHieu: form.SoKyHieu.trim(),
          NgayBanHanh: form.NgayBanHanh.trim(),
          CoQuanBanHanh: form.CoQuanBanHanh.trim(),
          TrichYeu: form.TrichYeu.trim(),
          MaLoai: form.MaLoai.trim(),
          NoiDungFullText: form.NoiDungFullText.trim(),
        };

        const res = await vanBanApi.hauKiem(id, payload);
        if (!isMountedRef.current) return;

        const updated = res.data?.data || null;
        if (updated) {
          setDoc(updated);
          setForm(mapDocToForm(updated));
        }
        setIsDirty(false);

        if (action === 'approve') {
          toast.success(
            res.data?.message || 'Đã phê duyệt hậu kiểm và lưu trữ văn bản chính thức.'
          );
          navigate('/hau-kiem', { replace: true });
        } else {
          toast.success(res.data?.message || 'Đã lưu nháp thông tin hậu kiểm.');
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        const parsed = parseApiError(err, 'Không thể lưu kết quả hậu kiểm.');

        if (Object.keys(parsed.fieldErrors).length > 0) {
          setFieldErrors(parsed.fieldErrors);
        } else if (parsed.status === 409 && /số ký hiệu/i.test(parsed.message)) {
          setFieldErrors({ SoKyHieu: parsed.message });
        } else {
          setServerError(parsed.message);
        }
        toast.error(parsed.message);
      } finally {
        if (isMountedRef.current) {
          setSavingAction(null);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, id, isEditable, navigate, savingAction, toast]
  );

  // Phím tắt thực tế: Ctrl + S (Lưu nháp), Ctrl + Enter (Phê duyệt & Lưu trữ)
  useEffect(() => {
    if (!isEditable) return undefined;
    const handleKeyDown = (event) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (event.key.toLowerCase() === 's') {
        event.preventDefault();
        handleSubmit('draft');
      } else if (event.key === 'Enter') {
        event.preventDefault();
        handleSubmit('approve');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditable, handleSubmit]);

  const handleConfirmRetryOcr = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError('');
    try {
      const res = await vanBanApi.retryOcr(id);
      if (!isMountedRef.current) return;
      setRetryDialogOpen(false);
      setIsDirty(false);
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              TrangThaiXuLy: 'Đang chờ OCR',
              DoTinCayOCR: null,
              ThongBaoLoi: null,
            }
          : prev
      );
      toast.success(
        res.data?.message || 'Đã đưa hồ sơ trở lại hàng đợi nhận dạng OCR.'
      );
    } catch (err) {
      if (!isMountedRef.current) return;
      const parsed = parseApiError(err, 'Không thể gửi yêu cầu quét lại OCR.');
      setRetryError(parsed.message);
    } finally {
      if (isMountedRef.current) {
        setRetrying(false);
      }
    }
  };

  const handleCopyFullText = async () => {
    if (!form.NoiDungFullText) return;
    try {
      await navigator.clipboard.writeText(form.NoiDungFullText);
      toast.success('Đã sao chép nội dung toàn văn.');
    } catch {
      toast.error('Trình duyệt không hỗ trợ sao chép tự động.');
    }
  };

  const handleBackToList = () => {
    if (
      isDirty &&
      !window.confirm(
        'Bạn có thay đổi chưa lưu trên biểu mẫu hậu kiểm. Bạn vẫn muốn quay lại danh sách?'
      )
    ) {
      return;
    }
    navigate('/hau-kiem');
  };

  const confidenceNum =
    doc?.DoTinCayOCR !== null && doc?.DoTinCayOCR !== undefined
      ? Number(doc.DoTinCayOCR)
      : null;
  const hasLowConfidence =
    confidenceNum !== null &&
    Number.isFinite(confidenceNum) &&
    confidenceNum < LOW_CONFIDENCE_THRESHOLD;

  if (loading) {
    return (
      <div className="max-w-7xl py-16 text-center text-sm text-stone-500">
        Đang tải hồ sơ và bản gốc đối chiếu...
      </div>
    );
  }

  if (loadError || !doc) {
    return (
      <div className="max-w-3xl bg-white border border-stone-200 rounded-[4px] p-8 text-center space-y-4">
        <p className="text-sm font-medium text-[#991B1B]">
          {loadError || 'Không tìm thấy hồ sơ văn bản.'}
        </p>
        <div className="flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/hau-kiem')}
            className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 cursor-pointer"
          >
            Quay lại danh sách
          </button>
          <button
            type="button"
            onClick={loadInitialData}
            className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] space-y-5">
      {/* Thanh đầu trang đối chiếu */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-stone-200">
        <div className="space-y-1.5 min-w-0">
          <button
            type="button"
            onClick={handleBackToList}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-[#14532D] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Quay lại danh sách hậu kiểm</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-stone-900 break-words">
              {doc.TenTepGoc || doc.SoKyHieu || 'Hồ sơ văn bản'}
            </h1>
            <StatusBadge status={doc.TrangThaiXuLy} />
            {confidenceNum !== null && Number.isFinite(confidenceNum) && (
              <span
                className={`inline-flex items-center font-mono text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                  hasLowConfidence
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-[#F0FDF4] text-[#166534] border-green-200'
                }`}
              >
                OCR {confidenceNum.toFixed(1)}%
              </span>
            )}
          </div>

          <p className="text-xs text-stone-500">
            Cập nhật lần cuối:{' '}
            <span className="font-mono text-stone-700">
              {formatDateTime(doc.NgayCapNhat || doc.NgayTao)}
            </span>
            {doc.TenNguoiTao ? ` · Người tải lên: ${doc.TenNguoiTao}` : ''}
          </p>
        </div>

        {/* Tác vụ nhanh bên phải */}
        <div className="flex flex-wrap items-center gap-2">
          {isEditable && (
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => {
                setRetryError('');
                setRetryDialogOpen(true);
              }}
              className="h-9 px-3.5 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" strokeWidth={1.5} />
              <span>Quét lại OCR</span>
            </button>
          )}
        </div>
      </div>

      {/* Các dải thông báo ngữ cảnh (Đang chạy OCR / Lỗi OCR / Độ tin cậy thấp / Đã lưu trữ) */}
      {isProcessingOcr && (
        <div className="px-4 py-3 bg-blue-50 border border-blue-200 rounded-[4px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-blue-900">
            <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse shrink-0" />
            <span>
              Hệ thống đang nhận dạng OCR lại cho hồ sơ này. Kết quả mới sẽ tự động hiển thị sau khi hoàn tất.
            </span>
          </div>
          <span className="font-mono text-xs text-blue-700 whitespace-nowrap">
            Tự cập nhật...
          </span>
        </div>
      )}

      {doc.TrangThaiXuLy === 'Lỗi' && (
        <div
          role="alert"
          className="px-4 py-3 bg-red-50 border border-red-200 rounded-[4px] flex flex-wrap items-start justify-between gap-3"
        >
          <div className="space-y-0.5 text-sm text-[#991B1B]">
            <p className="font-semibold">Hồ sơ gặp lỗi trong quá trình nhận dạng OCR</p>
            <p className="text-xs">
              {doc.ThongBaoLoi ||
                'Không thể đọc tự động văn bản. Bạn có thể bấm "Quét lại OCR" hoặc tự nhập thông tin bên phải để phê duyệt lưu trữ.'}
            </p>
          </div>
        </div>
      )}

      {isEditable && hasLowConfidence && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-[4px] flex items-start gap-2.5">
          <AlertTriangle
            className="w-4 h-4 text-amber-800 shrink-0 mt-0.5"
            strokeWidth={1.5}
          />
          <p className="text-xs text-amber-900 leading-relaxed">
            <span className="font-semibold">
              Độ tin cậy OCR dưới {LOW_CONFIDENCE_THRESHOLD}% ({confidenceNum.toFixed(1)}%):
            </span>{' '}
            Tệp gốc có thể bị mờ, nghiêng sáng hoặc có con dấu đỏ che chữ. Vui lòng đối chiếu kỹ bản gốc bên trái trước khi phê duyệt lưu trữ chính thức.
          </p>
        </div>
      )}

      {isArchived && (
        <div className="px-4 py-3 bg-[#F0FDF4] border border-green-200 rounded-[4px] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-[#166534]">
            <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.5} />
            <span>
              Hồ sơ này đã được phê duyệt lưu trữ chính thức và đã hiển thị cho Cán bộ tra cứu.
            </span>
          </div>
          <Link
            to="/tra-cuu"
            className="text-xs font-semibold text-[#14532D] hover:underline whitespace-nowrap"
          >
            Đi tới Tra cứu văn bản →
          </Link>
        </div>
      )}

      {/* BỐ CỤC ĐỐI CHIẾU SONG SONG 2 CỘT (50 / 50) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* CỘT TRÁI: BẢN XEM TRƯỚC TỆP GỐC (STICKY KHI CUỘN) */}
        <div className="lg:col-span-6 lg:sticky lg:top-6">
          <DocumentPreviewer
            vanBanId={doc.MaVanBan}
            fileUrl={doc.DuongDanTep}
            fileName={doc.TenTepGoc}
            fallbackDownloadName={doc.SoKyHieu || 'van-ban'}
          />
        </div>

        {/* CỘT PHẢI: BIỂU MẪU HIỆU ĐÍNH SIÊU DỮ LIỆU & TOÀN VĂN */}
        <div className="lg:col-span-6 bg-white border border-stone-200 rounded-[4px] overflow-hidden">
          <div className="px-5 py-3 bg-stone-100 border-b border-stone-200 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-700">
              Biểu mẫu hiệu đính siêu dữ liệu & Toàn văn
            </h2>
            {isDirty && isEditable && (
              <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-[2px]">
                Có thay đổi chưa lưu
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit('approve');
            }}
            className="p-5 space-y-4"
            noValidate
          >
            {serverError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
              >
                {serverError}
              </div>
            )}

            {/* Hàng 1: Số ký hiệu + Ngày ban hành */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="hk-so-ky-hieu"
                  className="block text-xs font-semibold text-stone-700 mb-1"
                >
                  Số / Ký hiệu <span className="text-[#991B1B]">*</span>
                </label>
                <input
                  id="hk-so-ky-hieu"
                  type="text"
                  disabled={!isEditable || Boolean(savingAction)}
                  value={form.SoKyHieu}
                  onChange={(e) => handleFieldChange('SoKyHieu', e.target.value)}
                  placeholder="VD: 128/CV-ĐHGTVT"
                  className={`w-full h-9 px-3 bg-white font-mono text-sm text-stone-900 placeholder:text-stone-400 border rounded-[2px] focus:outline-none focus:ring-1 disabled:bg-stone-50 disabled:text-stone-500 ${
                    fieldErrors.SoKyHieu
                      ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                      : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                  }`}
                />
                {fieldErrors.SoKyHieu && (
                  <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.SoKyHieu}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="hk-ngay-ban-hanh"
                  className="block text-xs font-semibold text-stone-700 mb-1"
                >
                  Ngày ban hành <span className="text-[#991B1B]">*</span>
                </label>
                <input
                  id="hk-ngay-ban-hanh"
                  type="date"
                  disabled={!isEditable || Boolean(savingAction)}
                  value={form.NgayBanHanh}
                  onChange={(e) => handleFieldChange('NgayBanHanh', e.target.value)}
                  className={`w-full h-9 px-3 bg-white font-mono text-sm text-stone-900 border rounded-[2px] focus:outline-none focus:ring-1 disabled:bg-stone-50 disabled:text-stone-500 ${
                    fieldErrors.NgayBanHanh
                      ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                      : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                  }`}
                />
                {fieldErrors.NgayBanHanh && (
                  <p className="text-xs text-[#991B1B] mt-1">
                    {fieldErrors.NgayBanHanh}
                  </p>
                )}
              </div>
            </div>

            {/* Hàng 2: Loại văn bản */}
            <div>
              <label
                htmlFor="hk-ma-loai"
                className="block text-xs font-semibold text-stone-700 mb-1"
              >
                Loại văn bản <span className="text-[#991B1B]">*</span>
              </label>
              <select
                id="hk-ma-loai"
                disabled={!isEditable || Boolean(savingAction)}
                value={form.MaLoai}
                onChange={(e) => handleFieldChange('MaLoai', e.target.value)}
                className={`w-full h-9 px-3 bg-white text-sm text-stone-900 border rounded-[2px] focus:outline-none focus:ring-1 disabled:bg-stone-50 disabled:text-stone-500 ${
                  fieldErrors.MaLoai
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              >
                <option value="">-- Chọn loại văn bản --</option>
                {categories.map((cat) => (
                  <option key={cat.MaLoai} value={cat.MaLoai}>
                    {cat.TenLoaiVanBan}
                  </option>
                ))}
              </select>
              {fieldErrors.MaLoai && (
                <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.MaLoai}</p>
              )}
            </div>

            {/* Hàng 3: Cơ quan ban hành */}
            <div>
              <label
                htmlFor="hk-co-quan"
                className="block text-xs font-semibold text-stone-700 mb-1"
              >
                Cơ quan ban hành <span className="text-[#991B1B]">*</span>
              </label>
              <input
                id="hk-co-quan"
                type="text"
                disabled={!isEditable || Boolean(savingAction)}
                value={form.CoQuanBanHanh}
                onChange={(e) => handleFieldChange('CoQuanBanHanh', e.target.value)}
                placeholder="VD: Trường Đại học Giao thông Vận tải"
                className={`w-full h-9 px-3 bg-white text-sm text-stone-900 placeholder:text-stone-400 border rounded-[2px] focus:outline-none focus:ring-1 disabled:bg-stone-50 disabled:text-stone-500 ${
                  fieldErrors.CoQuanBanHanh
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              />
              {fieldErrors.CoQuanBanHanh && (
                <p className="text-xs text-[#991B1B] mt-1">
                  {fieldErrors.CoQuanBanHanh}
                </p>
              )}
            </div>

            {/* Hàng 4: Trích yếu nội dung */}
            <div>
              <label
                htmlFor="hk-trich-yeu"
                className="block text-xs font-semibold text-stone-700 mb-1"
              >
                Trích yếu nội dung <span className="text-[#991B1B]">*</span>
              </label>
              <textarea
                id="hk-trich-yeu"
                rows={3}
                disabled={!isEditable || Boolean(savingAction)}
                value={form.TrichYeu}
                onChange={(e) => handleFieldChange('TrichYeu', e.target.value)}
                placeholder="Nhập trích yếu nội dung chính của văn bản..."
                className={`w-full px-3 py-2 bg-white text-sm text-stone-900 placeholder:text-stone-400 border rounded-[2px] focus:outline-none focus:ring-1 resize-y disabled:bg-stone-50 disabled:text-stone-500 ${
                  fieldErrors.TrichYeu
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              />
              {fieldErrors.TrichYeu && (
                <p className="text-xs text-[#991B1B] mt-1">{fieldErrors.TrichYeu}</p>
              )}
            </div>

            {/* Hàng 5: Nội dung toàn văn OCR */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="hk-full-text"
                  className="block text-xs font-semibold text-stone-700"
                >
                  Nội dung toàn văn (Full-Text OCR)
                </label>

                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-stone-400">
                    {form.NoiDungFullText.length.toLocaleString('vi-VN')} ký tự
                  </span>
                  {form.NoiDungFullText && (
                    <button
                      type="button"
                      onClick={handleCopyFullText}
                      className="text-xs font-medium text-[#14532D] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" strokeWidth={1.5} />
                      <span>Sao chép</span>
                    </button>
                  )}
                </div>
              </div>

              <textarea
                id="hk-full-text"
                rows={12}
                disabled={!isEditable || Boolean(savingAction)}
                value={form.NoiDungFullText}
                onChange={(e) => handleFieldChange('NoiDungFullText', e.target.value)}
                placeholder="Nội dung toàn văn bóc tách từ OCR (có thể hiệu đính chính tả trực tiếp để tối ưu tìm kiếm toàn văn)..."
                className="w-full px-3 py-2.5 bg-[#FAF9F6] text-sm text-stone-900 placeholder:text-stone-400 border border-stone-300 rounded-[2px] leading-relaxed focus:bg-white focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D] resize-y disabled:bg-stone-50 disabled:text-stone-500"
              />
            </div>

            {/* Thanh hành động chân biểu mẫu */}
            {isEditable && (
              <div className="pt-3 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-stone-500">
                  Phím tắt: <kbd className="font-mono px-1 bg-stone-100 border border-stone-200 rounded-[2px]">Ctrl S</kbd> Lưu nháp ·{' '}
                  <kbd className="font-mono px-1 bg-stone-100 border border-stone-200 rounded-[2px]">Ctrl Enter</kbd> Phê duyệt
                </p>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={Boolean(savingAction)}
                    onClick={() => handleSubmit('draft')}
                    className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" strokeWidth={1.5} />
                    <span>{savingAction === 'draft' ? 'Đang lưu...' : 'Lưu nháp'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={Boolean(savingAction)}
                    className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                    <span>
                      {savingAction === 'approve'
                        ? 'Đang phê duyệt...'
                        : 'Phê duyệt & Lưu trữ'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Hộp thoại xác nhận Quét lại OCR */}
      <ConfirmDialog
        isOpen={retryDialogOpen}
        onClose={() => {
          if (!retrying) setRetryDialogOpen(false);
        }}
        onConfirm={handleConfirmRetryOcr}
        title="Xác nhận quét lại OCR"
        message="Hệ thống sẽ đưa hồ sơ trở lại hàng đợi AI OCR và ghi đè kết quả nhận dạng mới lên các trường siêu dữ liệu, toàn văn hiện tại. Bạn có chắc chắn muốn thực hiện?"
        detail={
          <div>
            <p className="text-sm font-medium text-stone-900 break-words">
              {doc.TenTepGoc || doc.SoKyHieu || 'Hồ sơ văn bản'}
            </p>
            <p className="text-xs text-stone-500 mt-0.5">
              Trạng thái hiện tại: {doc.TrangThaiXuLy}
              {confidenceNum !== null && Number.isFinite(confidenceNum)
                ? ` · Độ tin cậy cũ: ${confidenceNum.toFixed(1)}%`
                : ''}
            </p>
          </div>
        }
        confirmLabel="Quét lại OCR"
        loading={retrying}
        errorMessage={retryError}
      />
    </div>
  );
}