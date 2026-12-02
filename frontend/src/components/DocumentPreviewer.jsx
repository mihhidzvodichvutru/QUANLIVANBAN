import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import vanBanApi, {
  extractDownloadFilename,
  parseBlobError,
} from '../api/vanBanApi';
import { useToast } from '../context/ToastContext';

const MIN_ZOOM = 50;
const MAX_ZOOM = 250;
const ZOOM_STEP = 25;

function detectPdf(fileUrl = '', fileName = '') {
  const cleanUrl = String(fileUrl || '').split('?')[0].toLowerCase();
  const cleanName = String(fileName || '').toLowerCase();
  return cleanUrl.endsWith('.pdf') || cleanName.endsWith('.pdf');
}

export default function DocumentPreviewer({
  vanBanId,
  fileUrl,
  fileName,
  fallbackDownloadName = 'van-ban',
}) {
  const toast = useToast();
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [imageLoadError, setImageLoadError] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const isPdf = detectPdf(fileUrl, fileName);

  useEffect(() => {
    setZoom(100);
    setRotation(0);
    setImageLoadError(false);
  }, [fileUrl]);

  const handleZoomOut = () => setZoom((prev) => Math.max(MIN_ZOOM, prev - ZOOM_STEP));
  const handleZoomIn = () => setZoom((prev) => Math.min(MAX_ZOOM, prev + ZOOM_STEP));
  const handleResetView = () => {
    setZoom(100);
    setRotation(0);
  };
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

  const handleDownload = async () => {
    if (!vanBanId || downloading) return;
    setDownloading(true);
    try {
      const res = await vanBanApi.download(vanBanId);
      const downloadName = extractDownloadFilename(
        res.headers,
        fileName || fallbackDownloadName
      );
      const blobUrl = window.URL.createObjectURL(res.data);

      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', downloadName);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      toast.success(`Đã tải xuống tệp "${downloadName}".`);
    } catch (err) {
      const msg = await parseBlobError(err);
      toast.error(msg);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden flex flex-col">
      {/* Thanh công cụ xem bản gốc */}
      <div className="px-3.5 py-2.5 bg-stone-100 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-700 whitespace-nowrap">
            Bản gốc đối chiếu
          </h2>
          <span className="font-mono text-[11px] px-1.5 py-0.5 bg-white text-stone-600 border border-stone-200 rounded-[2px]">
            {isPdf ? 'PDF' : 'Hình ảnh'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isPdf && fileUrl && !imageLoadError && (
            <>
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= MIN_ZOOM}
                title="Thu nhỏ"
                className="h-7 w-7 bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 rounded-[2px] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={handleResetView}
                title="Đặt lại tỷ lệ 100%"
                className="h-7 px-2 bg-white hover:bg-stone-50 font-mono text-[11px] text-stone-700 border border-stone-300 rounded-[2px] cursor-pointer"
              >
                {zoom}%
              </button>

              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= MAX_ZOOM}
                title="Phóng to"
                className="h-7 w-7 bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 rounded-[2px] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>

              <button
                type="button"
                onClick={handleRotate}
                title="Xoay ảnh 90 độ"
                className="h-7 w-7 bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 rounded-[2px] inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </>
          )}

          {fileUrl && (
            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Mở bản gốc ở tab mới"
              className="h-7 px-2.5 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium border border-stone-300 rounded-[2px] inline-flex items-center gap-1"
            >
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Tab mới</span>
            </a>
          )}

          {vanBanId && fileUrl && (
            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              title="Tải tệp gốc về máy"
              className="h-7 px-2.5 bg-white hover:bg-stone-50 text-[#14532D] text-xs font-medium border border-stone-300 rounded-[2px] inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{downloading ? 'Đang tải...' : 'Tải về'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Vùng hiển thị nội dung bản gốc */}
      <div className="bg-stone-100/70 h-[72vh] min-h-[520px] overflow-auto">
        {!fileUrl ? (
          <div className="h-full flex items-center justify-center p-6 text-center">
            <p className="text-sm text-stone-500">
              Hồ sơ này không có tệp văn bản gốc đính kèm.
            </p>
          </div>
        ) : isPdf ? (
          <iframe
            src={`${fileUrl}#toolbar=1&navpanes=0`}
            title={fileName || 'Xem trước tệp PDF gốc'}
            className="w-full h-full border-0 bg-white"
          />
        ) : imageLoadError ? (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-3">
            <p className="text-sm font-medium text-[#991B1B]">
              Không thể hiển thị trực tiếp hình ảnh bản gốc.
            </p>
            <a
              href={fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 inline-flex items-center"
            >
              Mở tệp ở tab mới
            </a>
          </div>
        ) : (
          <div className="min-h-full p-4 flex items-start justify-center">
            <img
              src={fileUrl}
              alt={fileName || 'Bản gốc văn bản'}
              onError={() => setImageLoadError(true)}
              style={{
                width: `${zoom}%`,
                maxWidth: 'none',
                transform: `rotate(${rotation}deg)`,
                transformOrigin: 'center center',
              }}
              className="bg-white border border-stone-200 shadow-xs transition-transform duration-150"
            />
          </div>
        )}
      </div>

      {/* Thanh chân hiển thị tên tệp gốc */}
      {fileName && (
        <div className="px-3.5 py-2 bg-[#FAF9F6] border-t border-stone-200 flex items-center justify-between gap-2 text-xs text-stone-500">
          <span className="truncate" title={fileName}>
            Tệp gốc: <span className="text-stone-700 font-medium">{fileName}</span>
          </span>
        </div>
      )}
    </div>
  );
}