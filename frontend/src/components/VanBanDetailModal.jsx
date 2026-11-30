import { useEffect, useState } from 'react';
import Modal from './Modal';
import vanBanApi, { extractDownloadFilename, parseBlobError } from '../api/vanBanApi';
import { parseApiError } from '../api/axiosClient';
import { useToast } from '../context/ToastContext';

export const STATUS_BADGE_STYLES = {
  'Đã lưu trữ': 'bg-[#F0FDF4] text-[#166534] border-green-200',
  'Chờ hậu kiểm': 'bg-amber-50 text-amber-800 border-amber-200',
  'Đang chờ OCR': 'bg-stone-100 text-stone-700 border-stone-300',
  'Đang xử lý': 'bg-blue-50 text-blue-800 border-blue-200',
  Lỗi: 'bg-red-50 text-[#991B1B] border-red-200',
};

/**
 * Định dạng an toàn chuỗi YYYY-MM-DD sang DD/MM/YYYY (không bị lệch múi giờ).
 */
export function formatIsoDate(isoDate) {
  if (!isoDate) return '—';
  const match = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(isoDate);
  return `${match[3]}/${match[2]}/${match[1]}`;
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

function isPdfUrl(url) {
  if (!url) return false;
  const cleanUrl = String(url).split('?')[0].toLowerCase();
  return cleanUrl.endsWith('.pdf');
}

export default function VanBanDetailModal({
  vanBanId,
  isOpen,
  onClose,
  canEdit = false,
  onRequestEdit,
}) {
  const toast = useToast();
  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!isOpen || !vanBanId) {
      setDoc(null);
      setError('');
      return;
    }

    let active = true;
    const loadDetail = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await vanBanApi.getById(vanBanId);
        if (active) {
          setDoc(res.data?.data || null);
        }
      } catch (err) {
        if (active) {
          const parsed = parseApiError(err, 'Không thể tải thông tin chi tiết văn bản.');
          setError(parsed.message);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    loadDetail();
    return () => {
      active = false;
    };
  }, [isOpen, vanBanId]);

  const handleDownload = async () => {
    if (!doc || downloading) return;
    setDownloading(true);

    try {
      const res = await vanBanApi.download(doc.MaVanBan);
      const fileName = extractDownloadFilename(res.headers, doc.SoKyHieu || 'van-ban');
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
      setDownloading(false);
    }
  };

  const handleCopyFullText = async () => {
    if (!doc?.NoiDungFullText) return;
    try {
      await navigator.clipboard.writeText(doc.NoiDungFullText);
      toast.success('Đã sao chép nội dung toàn văn.');
    } catch {
      toast.error('Trình duyệt không hỗ trợ sao chép tự động.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={doc?.SoKyHieu ? `Chi tiết văn bản · ${doc.SoKyHieu}` : 'Chi tiết hồ sơ văn bản'}
      subtitle={doc?.TenLoaiVanBan ? `Phân loại: ${doc.TenLoaiVanBan}` : undefined}
      maxWidth="max-w-5xl"
    >
      {loading ? (
        <div className="py-12 text-center text-sm text-stone-500">
          Đang tải chi tiết hồ sơ văn bản...
        </div>
      ) : error ? (
        <div className="py-8 text-center space-y-3">
          <p className="text-sm font-medium text-[#991B1B]">{error}</p>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
          >
            Đóng lại
          </button>
        </div>
      ) : doc ? (
        <div className="space-y-5">
          {/* Thanh tác vụ nhanh trên cùng */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-block text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                  STATUS_BADGE_STYLES[doc.TrangThaiXuLy] ||
                  'bg-stone-100 text-stone-700 border-stone-300'
                }`}
              >
                {doc.TrangThaiXuLy}
              </span>
              {doc.TenLoaiVanBan && (
                <span className="inline-block text-xs font-medium px-2 py-0.5 bg-stone-100 text-stone-700 border border-stone-200 rounded-[2px]">
                  {doc.TenLoaiVanBan}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {doc.DuongDanTep && (
                <a
                  href={doc.DuongDanTep}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3.5 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors inline-flex items-center"
                >
                  Mở bản gốc ở tab mới
                </a>
              )}

              {doc.DuongDanTep && (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={downloading}
                  className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {downloading ? 'Đang tải tệp...' : 'Tải tệp gốc'}
                </button>
              )}

              {canEdit && onRequestEdit && (
                <button
                  type="button"
                  onClick={() => onRequestEdit(doc)}
                  className="h-9 px-3.5 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
                >
                  Chỉnh sửa
                </button>
              )}
            </div>
          </div>

          {doc.TrangThaiXuLy === 'Lỗi' && doc.ThongBaoLoi && (
            <div
              role="alert"
              className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-[2px] text-xs font-medium text-[#991B1B]"
            >
              Thông báo lỗi xử lý: {doc.ThongBaoLoi}
            </div>
          )}

          {/* Bố cục song song: Trái siêu dữ liệu & toàn văn — Phải bản xem trước tệp gốc */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Cột trái: Siêu dữ liệu + Nội dung toàn văn */}
            <div className="lg:col-span-6 space-y-5">
              <div className="border border-stone-200 rounded-[4px] overflow-hidden">
                <div className="px-3.5 py-2.5 bg-stone-100 border-b border-stone-200">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Thông tin siêu dữ liệu
                  </h3>
                </div>
                <table className="w-full text-sm border-collapse">
                  <tbody>
                    <tr className="border-b border-stone-200">
                      <td className="py-2.5 px-3.5 w-36 text-stone-600 font-medium align-top">
                        Số / Ký hiệu
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[13px] font-medium text-stone-900">
                        {doc.SoKyHieu || '—'}
                      </td>
                    </tr>
                    <tr className="border-b border-stone-200">
                      <td className="py-2.5 px-3.5 text-stone-600 font-medium align-top">
                        Ngày ban hành
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[13px] text-stone-800">
                        {formatIsoDate(doc.NgayBanHanh)}
                      </td>
                    </tr>
                    <tr className="border-b border-stone-200">
                      <td className="py-2.5 px-3.5 text-stone-600 font-medium align-top">
                        Cơ quan ban hành
                      </td>
                      <td className="py-2.5 px-3.5 text-stone-800">
                        {doc.CoQuanBanHanh || <span className="text-stone-400">Chưa cập nhật</span>}
                      </td>
                    </tr>
                    <tr className="border-b border-stone-200">
                      <td className="py-2.5 px-3.5 text-stone-600 font-medium align-top">
                        Trích yếu
                      </td>
                      <td className="py-2.5 px-3.5 text-stone-900 leading-relaxed">
                        {doc.TrichYeu || '—'}
                      </td>
                    </tr>
                    <tr className="border-b border-stone-200">
                      <td className="py-2.5 px-3.5 text-stone-600 font-medium align-top">
                        Người cập nhật
                      </td>
                      <td className="py-2.5 px-3.5 text-stone-700">
                        {doc.TenNguoiTao || '—'}
                        {doc.TaiKhoanNguoiTao && (
                          <span className="font-mono text-xs text-stone-500 ml-1.5">
                            ({doc.TaiKhoanNguoiTao})
                          </span>
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 text-stone-600 font-medium align-top">
                        Cập nhật lần cuối
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-xs text-stone-600">
                        {formatDateTime(doc.NgayCapNhat || doc.NgayTao)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Nội dung toàn văn phục vụ đọc nhanh và đối chiếu tìm kiếm */}
              <div className="border border-stone-200 rounded-[4px] overflow-hidden">
                <div className="px-3.5 py-2.5 bg-stone-100 border-b border-stone-200 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Nội dung toàn văn (Full-Text)
                  </h3>
                  {doc.NoiDungFullText && (
                    <button
                      type="button"
                      onClick={handleCopyFullText}
                      className="text-xs font-medium text-[#14532D] hover:underline cursor-pointer"
                    >
                      Sao chép nội dung
                    </button>
                  )}
                </div>
                <div className="p-3.5 max-h-64 overflow-y-auto bg-[#FAF9F6]">
                  {doc.NoiDungFullText ? (
                    <p className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed">
                      {doc.NoiDungFullText}
                    </p>
                  ) : (
                    <p className="text-xs text-stone-400">
                      Chưa có nội dung toàn văn cho hồ sơ này.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Cột phải: Xem trước tệp gốc trực tiếp từ Cloudinary */}
            <div className="lg:col-span-6">
              <div className="border border-stone-200 rounded-[4px] overflow-hidden h-full flex flex-col">
                <div className="px-3.5 py-2.5 bg-stone-100 border-b border-stone-200 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-600">
                    Bản xem trước tệp gốc
                  </h3>
                  <span className="font-mono text-[11px] text-stone-500">
                    {isPdfUrl(doc.DuongDanTep) ? 'PDF' : 'Hình ảnh'}
                  </span>
                </div>

                <div className="p-3 bg-stone-50 flex-1 min-h-[420px] flex items-center justify-center">
                  {!doc.DuongDanTep ? (
                    <p className="text-xs text-stone-500">Không có tệp đính kèm.</p>
                  ) : isPdfUrl(doc.DuongDanTep) ? (
                    <iframe
                      src={doc.DuongDanTep}
                      title={`Xem trước ${doc.SoKyHieu || 'văn bản'}`}
                      className="w-full h-[480px] bg-white border border-stone-200 rounded-[2px]"
                    />
                  ) : (
                    <img
                      src={doc.DuongDanTep}
                      alt={doc.SoKyHieu || 'Bản gốc văn bản'}
                      className="max-h-[480px] w-auto object-contain border border-stone-200 bg-white rounded-[2px]"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}