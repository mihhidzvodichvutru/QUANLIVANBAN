const sharp = require('sharp');

const DEFAULT_MAX_PAGES = Math.max(1, Number(process.env.OCR_MAX_PAGES) || 30);
const DOWNLOAD_TIMEOUT_MS = 45000;
const MAX_IMAGE_WIDTH_PX = 2400;

/**
 * Tải trực tiếp tệp gốc từ Secure URL Cloudinary về Buffer trong RAM (Stateless).
 */
async function downloadFileToBuffer(fileUrl) {
  if (!fileUrl) {
    throw new Error('Hồ sơ không có đường dẫn tệp gốc trên đám mây để xử lý OCR.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

  try {
    const response = await fetch(fileUrl, { signal: controller.signal });

    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Cloudinary từ chối truy cập tệp (401/403). Vui lòng kiểm tra mục Allow delivery of PDF and ZIP files.'
      );
    }

    if (response.status === 404) {
      throw new Error('Không tìm thấy tệp gốc trên Cloudinary (404).');
    }

    if (!response.ok) {
      throw new Error(`Không thể tải tệp gốc từ Cloudinary (HTTP ${response.status}).`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (buffer.length === 0) {
      throw new Error('Tệp gốc tải về từ Cloudinary bị rỗng (0 byte).');
    }

    return {
      buffer,
      contentType: response.headers.get('content-type') || '',
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Hết thời gian tải tệp gốc từ Cloudinary (quá 45 giây).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Nhận diện tệp có phải PDF hay không dựa trên MIME type, đuôi URL hoặc chữ ký nhị phân %PDF-.
 */
function isPdfDocument(fileBuffer, mimeType = '', fileUrl = '') {
  const lowerMime = String(mimeType || '').toLowerCase();
  if (lowerMime.includes('application/pdf')) return true;

  try {
    const pathname = new URL(fileUrl).pathname.toLowerCase();
    if (pathname.endsWith('.pdf')) return true;
  } catch {
    if (String(fileUrl || '').toLowerCase().endsWith('.pdf')) return true;
  }

  if (Buffer.isBuffer(fileBuffer) && fileBuffer.length >= 5) {
    return fileBuffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }

  return false;
}

/**
 * Loại bỏ nhiễu con dấu đỏ (dấu tròn cơ quan, dấu công văn đến/khẩn) trên kênh RGB:
 * - Các điểm ảnh thiên đỏ (R cao hơn hẳn G và B) được nâng sáng về trắng để triệt tiêu con dấu.
 * - Chữ đen in đè dưới con dấu (R thấp) và chữ ký mực xanh vẫn được giữ nguyên độ đậm.
 */
function suppressRedStampInRgbBuffer(data, channels) {
  if (channels < 3) return;

  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const maxGB = g > b ? g : b;
    const redness = r - maxGB;

    if (r > 85 && redness > 25) {
      data[i] = Math.min(255, Math.round(r + redness * 1.2));
    }
  }
}

/**
 * Tiền xử lý ảnh bằng Sharp: xoay theo EXIF, giới hạn ảnh quá khổ, triệt tiêu
 * con dấu đỏ và tách kênh đỏ, cân bằng sáng tối và làm sắc nét dấu phụ tiếng Việt.
 * Tuyệt đối không dùng .threshold() cứng để tránh làm rụng dấu nặng/dấu hỏi.
 */
async function preprocessImageBuffer(inputBuffer) {
  try {
    const { data, info } = await sharp(inputBuffer, { failOn: 'error' })
      .rotate()
      .resize({ width: MAX_IMAGE_WIDTH_PX, withoutEnlargement: true })
      .toColorspace('srgb')
      .flatten({ background: '#ffffff' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    suppressRedStampInRgbBuffer(data, info.channels);

    return await sharp(data, {
      raw: {
        width: info.width,
        height: info.height,
        channels: info.channels,
      },
    })
      .extractChannel(0)
      .normalize()
      .sharpen({ sigma: 1.1 })
      .withMetadata({ density: 300 })
      .png()
      .toBuffer();
  } catch (err) {
    throw new Error(`Tệp ảnh bị hỏng hoặc không đúng định dạng hỗ trợ (${err.message}).`);
  }
}

/**
 * Bổ sung polyfill nhẹ cho Node.js 20 khi nạp pdfjs-dist (bên trong pdf-to-img v7):
 * thiếu Promise.withResolvers hoặc ArrayBuffer.prototype.transferToFixedLength sẽ khiến
 * pdfjs-dist lỗi hoặc render trang trắng.
 */
function ensurePdfJsRuntimePolyfills() {
  if (typeof Promise.withResolvers !== 'function') {
    Promise.withResolvers = function withResolvers() {
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
  }

  if (typeof ArrayBuffer.prototype.transferToFixedLength !== 'function') {
    // eslint-disable-next-line no-extend-native
    ArrayBuffer.prototype.transferToFixedLength = function transferToFixedLength(newByteLength) {
      const targetLength = newByteLength === undefined ? this.byteLength : Number(newByteLength);
      const copy = new ArrayBuffer(targetLength);
      new Uint8Array(copy).set(
        new Uint8Array(this, 0, Math.min(targetLength, this.byteLength))
      );
      return copy;
    };
  }
}

/**
 * Bộ sinh tuần tự từng trang ảnh đã tiền xử lý:
 * - Nếu là PDF: nạp động pdf-to-img (tránh ERR_REQUIRE_ESM), bật annotationMode=2
 *   (ENABLE_FORMS) để render cả chữ ký điện tử, con dấu và số/ngày đóng chèn;
 *   duyệt từng trang giải phóng RAM ngay.
 * - Nếu là ảnh đơn lẻ: tiền xử lý trực tiếp và trả về 1 trang.
 */
async function* iterDocumentPages(
  fileBuffer,
  mimeType = '',
  fileUrl = '',
  maxPages = DEFAULT_MAX_PAGES
) {
  const safeMaxPages = Math.max(1, Number(maxPages) || DEFAULT_MAX_PAGES);

  if (isPdfDocument(fileBuffer, mimeType, fileUrl)) {
    let pageCount = 0;

    try {
      ensurePdfJsRuntimePolyfills();
      const { pdf } = await import('pdf-to-img');
      const document = await pdf(fileBuffer, {
        scale: 2.5,
        renderParams: { annotationMode: 2 },
      });

      for await (const rawPagePng of document) {
        if (pageCount >= safeMaxPages) break;
        pageCount += 1;

        const processedBuffer = await preprocessImageBuffer(Buffer.from(rawPagePng));
        yield {
          pageNumber: pageCount,
          buffer: processedBuffer,
        };
      }
    } catch (err) {
      const rawMsg = String(err?.message || '');
      if (/password/i.test(rawMsg)) {
        throw new Error('Tệp PDF đang bị khóa mật khẩu, không thể tách trang để nhận dạng OCR.');
      }
      throw new Error(
        `Tệp PDF bị hỏng hoặc không thể đọc cấu trúc trang (${rawMsg || 'PDF parse error'}).`
      );
    }

    if (pageCount === 0) {
      throw new Error('Tệp PDF không chứa trang hợp lệ nào để nhận dạng OCR.');
    }

    return;
  }

  const processedBuffer = await preprocessImageBuffer(fileBuffer);
  yield {
    pageNumber: 1,
    buffer: processedBuffer,
  };
}

module.exports = {
  DEFAULT_MAX_PAGES,
  downloadFileToBuffer,
  isPdfDocument,
  preprocessImageBuffer,
  iterDocumentPages,
};