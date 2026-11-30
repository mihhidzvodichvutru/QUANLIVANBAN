import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import vanBanApi from '../api/vanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';

const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);
const ALLOWED_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg'];

const STATUS_OPTIONS = [
  'Đã lưu trữ',
  'Chờ hậu kiểm',
  'Đang chờ OCR',
  'Đang xử lý',
  'Lỗi',
];

function formatFileSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isAllowedFile(file) {
  if (!file) return false;
  const lowerName = (file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime = !file.type || ALLOWED_MIME_TYPES.has(file.type);
  return hasAllowedExt && hasAllowedMime;
}

export default function VanBanFormModal({
  isOpen,
  onClose,
  editingId = null,
  categories = [],
  onSaved,
}) {
  const toast = useToast();
  const formRef = useRef(null);
  const fileInputRef = useRef(null);

  const isEditMode = Boolean(editingId);

  const [loadingDetail, setLoadingDetail] = useState(false);
  const [soKyHieu, setSoKyHieu] = useState('');
  const [ngayBanHanh, setNgayBanHanh] = useState('');
  const [coQuanBanHanh, setCoQuanBanHanh] = useState('');
  const [maLoai, setMaLoai] = useState('');
  const [trangThaiXuLy, setTrangThaiXuLy] = useState('Đã lưu trữ');
  const [trichYeu, setTrichYeu] = useState('');
  const [noiDungFullText, setNoiDungFullText] = useState('');
  const [existingFileUrl, setExistingFileUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);

  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Nạp dữ liệu mặc định (Tạo mới) hoặc gọi GET /api/van-ban/:id (Chỉnh sửa)
  useEffect(() => {
    if (!isOpen) {
      setFieldErrors({});
      setServerError('');
      setSelectedFile(null);
      setSubmitting(false);
      return;
    }

    if (!editingId) {
      setSoKyHieu('');
      setNgayBanHanh(new Date().toISOString().slice(0, 10));
      setCoQuanBanHanh('');
      setMaLoai(categories[0]?.MaLoai || '');
      setTrangThaiXuLy('Đã lưu trữ');
      setTrichYeu('');
      setNoiDungFullText('');
      setExistingFileUrl('');
      setSelectedFile(null);
      setLoadingDetail(false);
      return;
    }

    let active = true;
    const loadForEdit = async () => {
      setLoadingDetail(true);
      setServerError('');
      try {
        const res = await vanBanApi.getById(editingId);
        const doc = res.data?.data;
        if (active && doc) {
          setSoKyHieu(doc.SoKyHieu || '');
          setNgayBanHanh(doc.NgayBanHanh || '');
          setCoQuanBanHanh(doc.CoQuanBanHanh || '');
          setMaLoai(doc.MaLoai || '');
          setTrangThaiXuLy(doc.TrangThaiXuLy || 'Đã lưu trữ');
          setTrichYeu(doc.TrichYeu || '');
          setNoiDungFullText(doc.NoiDungFullText || '');
          setExistingFileUrl(doc.DuongDanTep || '');
          setSelectedFile(null);
        }
      } catch (err) {
        if (active) {
          const parsed = parseApiError(err, 'Không thể tải dữ liệu hồ sơ để chỉnh sửa.');
          setServerError(parsed.message);
        }
      } finally {
        if (active) setLoadingDetail(false);
      }
    };

    loadForEdit();
    return () => {
      active = false;
    };
  }, [isOpen, editingId, categories]);

  // Phím tắt thật: Ctrl + Enter để gửi biểu mẫu
  useEffect(() => {
    if (!isOpen) return;
    const handleShortcut = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        if (!submitting && !loadingDetail) {
          formRef.current?.requestSubmit();
        }
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [isOpen, submitting, loadingDetail]);

  const clearFieldError = (field) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    clearFieldError('file');

    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!isAllowedFile(file)) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFieldErrors((prev) => ({
        ...prev,
        file: 'Chỉ chấp nhận tệp định dạng PDF, PNG hoặc JPG/JPEG.',
      }));
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setFieldErrors((prev) => ({
        ...prev,
        file: 'Dung lượng tệp vượt quá giới hạn tối đa 15 MB.',
      }));
      return;
    }

    setSelectedFile(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');

    const errors = {};
    const cleanSoKyHieu = soKyHieu.trim();
    const cleanCoQuan = coQuanBanHanh.trim();
    const cleanTrichYeu = trichYeu.trim();
    const cleanFullText = noiDungFullText.trim();

    if (!isEditMode && !selectedFile) {
      errors.file = 'Vui lòng đính kèm tệp văn bản gốc (PDF, PNG hoặc JPG/JPEG).';
    }
    if (
      cleanSoKyHieu.length < 2 ||
      cleanSoKyHieu.length > 50 ||
      CONTROL_CHAR_REGEX.test(cleanSoKyHieu)
    ) {
      errors.SoKyHieu = 'Số ký hiệu bắt buộc nhập, dài từ 2 đến 50 ký tự.';
    }
    if (!ngayBanHanh) {
      errors.NgayBanHanh = 'Vui lòng chọn ngày ban hành.';
    }
    if (cleanCoQuan.length > 255 || CONTROL_CHAR_REGEX.test(cleanCoQuan)) {
      errors.CoQuanBanHanh = 'Cơ quan ban hành không được vượt quá 255 ký tự.';
    }
    if (!maLoai) {
      errors.MaLoai = 'Vui lòng chọn loại văn bản.';
    }
    if (cleanTrichYeu.length < 5 || cleanTrichYeu.length > 2000) {
      errors.TrichYeu = 'Trích yếu nội dung bắt buộc nhập, dài từ 5 đến 2000 ký tự.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('SoKyHieu', cleanSoKyHieu);
      formData.append('NgayBanHanh', ngayBanHanh);
      formData.append('CoQuanBanHanh', cleanCoQuan);
      formData.append('MaLoai', maLoai);
      formData.append('TrangThaiXuLy', trangThaiXuLy);
      formData.append('TrichYeu', cleanTrichYeu);
      formData.append('NoiDungFullText', cleanFullText);
      if (selectedFile) {
        formData.append('file', selectedFile);
      }

      if (isEditMode) {
        await vanBanApi.update(editingId, formData);
        toast.success(`Đã cập nhật hồ sơ văn bản "${cleanSoKyHieu}".`);
      } else {
        await vanBanApi.create(formData);
        toast.success(`Đã lưu mới hồ sơ văn bản "${cleanSoKyHieu}".`);
      }

      onClose();
      if (onSaved) onSaved();
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể lưu hồ sơ văn bản. Vui lòng thử lại.');
      if (Object.keys(parsed.fieldErrors).length > 0) {
        setFieldErrors(parsed.fieldErrors);
      } else if (parsed.status === 409) {
        setFieldErrors({ SoKyHieu: parsed.message });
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
      onClose={submitting ? () => {} : onClose}
      title={isEditMode ? 'Cập nhật hồ sơ văn bản' : 'Thêm hồ sơ văn bản mới'}
      subtitle="Hỗ trợ đính kèm bản gốc định dạng PDF, PNG hoặc JPG/JPEG (tối đa 15 MB)."
      maxWidth="max-w-2xl"
    >
      {loadingDetail ? (
        <div className="py-10 text-center text-sm text-stone-500">
          Đang tải thông tin hồ sơ...
        </div>
      ) : (
        <form ref={formRef} onSubmit={handleSubmit} className="space-y-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
            >
              {serverError}
            </div>
          )}

          {/* Hàng 1: Số ký hiệu & Ngày ban hành */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="vb-so-ky-hieu"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Số / Ký hiệu <span className="text-[#991B1B]">*</span>
              </label>
              <input
                id="vb-so-ky-hieu"
                type="text"
                autoFocus
                maxLength={50}
                value={soKyHieu}
                onChange={(e) => {
                  setSoKyHieu(e.target.value);
                  clearFieldError('SoKyHieu');
                }}
                placeholder="Ví dụ: 12/2024/NĐ-CP"
                className={`w-full h-9 px-3 font-mono text-[13px] bg-white text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                  fieldErrors.SoKyHieu
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              />
              {fieldErrors.SoKyHieu && (
                <p className="text-xs font-medium text-[#991B1B] mt-1">
                  {fieldErrors.SoKyHieu}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="vb-ngay-ban-hanh"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Ngày ban hành <span className="text-[#991B1B]">*</span>
              </label>
              <input
                id="vb-ngay-ban-hanh"
                type="date"
                value={ngayBanHanh}
                onChange={(e) => {
                  setNgayBanHanh(e.target.value);
                  clearFieldError('NgayBanHanh');
                }}
                className={`w-full h-9 px-3 font-mono text-[13px] bg-white text-stone-900 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                  fieldErrors.NgayBanHanh
                    ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                    : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
                }`}
              />
              {fieldErrors.NgayBanHanh && (
                <p className="text-xs font-medium text-[#991B1B] mt-1">
                  {fieldErrors.NgayBanHanh}
                </p>
              )}
            </div>
          </div>

          {/* Hàng 2: Loại văn bản & Trạng thái */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="vb-loai"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Loại văn bản <span className="text-[#991B1B]">*</span>
              </label>
              <select
                id="vb-loai"
                value={maLoai}
                onChange={(e) => {
                  setMaLoai(e.target.value);
                  clearFieldError('MaLoai');
                }}
                className={`w-full h-9 px-3 bg-white text-sm text-stone-900 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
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
                <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.MaLoai}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="vb-trang-thai"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Trạng thái lưu trữ
              </label>
              <select
                id="vb-trang-thai"
                value={trangThaiXuLy}
                onChange={(e) => {
                  setTrangThaiXuLy(e.target.value);
                  clearFieldError('TrangThaiXuLy');
                }}
                className="w-full h-9 px-3 bg-white text-sm text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cơ quan ban hành */}
          <div>
            <label
              htmlFor="vb-co-quan"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Cơ quan ban hành (không bắt buộc)
            </label>
            <input
              id="vb-co-quan"
              type="text"
              maxLength={255}
              value={coQuanBanHanh}
              onChange={(e) => {
                setCoQuanBanHanh(e.target.value);
                clearFieldError('CoQuanBanHanh');
              }}
              placeholder="Ví dụ: Chính phủ, Bộ Nội vụ, UBND Thành phố Hà Nội..."
              className={`w-full h-9 px-3 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors focus:outline-none focus:ring-1 ${
                fieldErrors.CoQuanBanHanh
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.CoQuanBanHanh && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">
                {fieldErrors.CoQuanBanHanh}
              </p>
            )}
          </div>

          {/* Trích yếu */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="vb-trich-yeu" className="block text-[13px] font-medium text-stone-700">
                Trích yếu nội dung <span className="text-[#991B1B]">*</span>
              </label>
              <span className="font-mono text-[11px] text-stone-400">
                {trichYeu.trim().length}/2000
              </span>
            </div>
            <textarea
              id="vb-trich-yeu"
              rows={3}
              value={trichYeu}
              onChange={(e) => {
                setTrichYeu(e.target.value);
                clearFieldError('TrichYeu');
              }}
              placeholder="Nhập tóm tắt nội dung chính của văn bản..."
              className={`w-full px-3 py-2 bg-white text-sm text-stone-900 placeholder:text-stone-400 rounded-[2px] border transition-colors resize-y focus:outline-none focus:ring-1 ${
                fieldErrors.TrichYeu
                  ? 'border-[#991B1B] focus:border-[#991B1B] focus:ring-[#991B1B]'
                  : 'border-stone-300 focus:border-[#14532D] focus:ring-[#14532D]'
              }`}
            />
            {fieldErrors.TrichYeu && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.TrichYeu}</p>
            )}
          </div>

          {/* Nội dung toàn văn (Full-Text) */}
          <div>
            <label
              htmlFor="vb-fulltext"
              className="block text-[13px] font-medium text-stone-700 mb-1.5"
            >
              Nội dung toàn văn (phục vụ tìm kiếm Full-Text)
            </label>
            <textarea
              id="vb-fulltext"
              rows={4}
              value={noiDungFullText}
              onChange={(e) => setNoiDungFullText(e.target.value)}
              placeholder="Nhập hoặc dán nội dung toàn văn của văn bản..."
              className="w-full px-3 py-2 bg-white text-sm text-stone-900 placeholder:text-stone-400 border border-stone-300 rounded-[2px] resize-y focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
            />
          </div>

          {/* Tệp đính kèm gốc */}
          <div>
            <label htmlFor="vb-file" className="block text-[13px] font-medium text-stone-700 mb-1.5">
              {isEditMode
                ? 'Thay thế tệp văn bản gốc (để trống nếu giữ tệp hiện tại)'
                : 'Tệp văn bản gốc (PDF, PNG, JPG/JPEG)'}{' '}
              {!isEditMode && <span className="text-[#991B1B]">*</span>}
            </label>

            <div
              className={`p-3.5 bg-[#FAF9F6] border rounded-[2px] space-y-2 ${
                fieldErrors.file ? 'border-[#991B1B]' : 'border-stone-300'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  ref={fileInputRef}
                  id="vb-file"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  onChange={handleFileChange}
                  className="text-xs text-stone-700 file:mr-3 file:h-8 file:px-3 file:rounded-[2px] file:border file:border-stone-300 file:bg-white file:text-xs file:font-medium file:text-stone-800 hover:file:bg-stone-100 file:cursor-pointer"
                />

                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    className="text-xs font-medium text-[#991B1B] hover:underline cursor-pointer"
                  >
                    Bỏ chọn tệp
                  </button>
                )}
              </div>

              {selectedFile ? (
                <p className="text-xs text-stone-700">
                  Tệp đã chọn:{' '}
                  <span className="font-mono font-medium text-stone-900">{selectedFile.name}</span>{' '}
                  <span className="font-mono text-stone-500">
                    ({formatFileSize(selectedFile.size)})
                  </span>
                </p>
              ) : isEditMode && existingFileUrl ? (
                <p className="text-xs text-stone-500">
                  Đang sử dụng bản gốc hiện tại —{' '}
                  <a
                    href={existingFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#14532D] font-medium hover:underline"
                  >
                    xem tệp hiện tại
                  </a>
                </p>
              ) : (
                <p className="text-xs text-stone-500">
                  Chấp nhận PDF, PNG, JPG/JPEG với dung lượng tối đa 15 MB.
                </p>
              )}
            </div>

            {fieldErrors.file && (
              <p className="text-xs font-medium text-[#991B1B] mt-1">{fieldErrors.file}</p>
            )}
          </div>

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
              <span>
                {submitting
                  ? 'Đang tải & lưu...'
                  : isEditMode
                    ? 'Lưu thay đổi'
                    : 'Lưu hồ sơ văn bản'}
              </span>
              {!submitting && (
                <kbd className="font-mono text-[11px] px-1.5 py-0.5 bg-white/15 text-white/90 border border-white/25 rounded-[2px] ml-2">
                  Ctrl ↵
                </kbd>
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}