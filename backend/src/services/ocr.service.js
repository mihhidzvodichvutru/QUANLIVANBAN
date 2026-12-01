const fs = require('fs');
const path = require('path');
const { createWorker } = require('tesseract.js');
const {
  DEFAULT_MAX_PAGES,
  downloadFileToBuffer,
  iterDocumentPages,
} = require('./imagePreprocess.service');

const TESSDATA_DIR = path.resolve(__dirname, '../assets/tessdata');
const VIE_TRAINEDDATA_PATH = path.join(TESSDATA_DIR, 'vie.traineddata');

let cachedVisionClient = null;

function isGoogleVisionEnabled() {
  return String(process.env.ENABLE_GOOGLE_VISION || 'false').toLowerCase() === 'true';
}

function getConfidenceThreshold() {
  const parsed = Number(process.env.OCR_CONFIDENCE_THRESHOLD);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 80;
}

/**
 * Khởi tạo lười (lazy-load) Google Cloud Vision Client chỉ khi bật ENABLE_GOOGLE_VISION=true.
 * Nếu chưa cài gói hoặc thiếu key JSON, trả về null để hệ thống tự lùi về Tesseract an toàn.
 */
function getVisionClient() {
  if (cachedVisionClient) return cachedVisionClient;
  try {
    // eslint-disable-next-line global-require
    const vision = require('@google-cloud/vision');
    cachedVisionClient = new vision.ImageAnnotatorClient();
    return cachedVisionClient;
  } catch (err) {
    console.warn(
      '[OCR-Vision] Không thể nạp @google-cloud/vision, tiếp tục dùng kết quả Tesseract:',
      err.message
    );
    return null;
  }
}

async function recognizePageWithGoogleVision(pageBuffer) {
  const client = getVisionClient();
  if (!client) return null;

  const [result] = await client.documentTextDetection({
    image: { content: pageBuffer },
    imageContext: { languageHints: ['vi'] },
  });

  const text = (result?.fullTextAnnotation?.text || '').trim();
  if (!text) return null;

  const pages = result?.fullTextAnnotation?.pages || [];
  let sumConf = 0;
  let countConf = 0;

  for (const page of pages) {
    if (typeof page.confidence === 'number') {
      sumConf += page.confidence * 100;
      countConf += 1;
    }
  }

  const confidence = countConf > 0 ? sumConf / countConf : 92;
  return { text, confidence };
}

/**
 * Chuẩn hóa văn bản sau OCR: dọn ký tự điều khiển lạ, giữ nguyên xuống dòng và dấu tiếng Việt.
 */
function normalizeOcrText(rawText) {
  return String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Chạy trọn bộ chuỗi nhận dạng OCR cho 1 hồ sơ (tải Buffer Cloudinary -> tiền xử lý -> OCR).
 */
async function runOcrPipeline({ fileUrl, mimeType = '', tenTepGoc = '' }) {
  if (!fs.existsSync(VIE_TRAINEDDATA_PATH)) {
    throw new Error(
      'Thiếu tệp dữ liệu ngôn ngữ tiếng Việt (backend/src/assets/tessdata/vie.traineddata).'
    );
  }

  const startedAt = Date.now();
  const maxPages = Math.max(1, Number(process.env.OCR_MAX_PAGES) || DEFAULT_MAX_PAGES);
  const confidenceThreshold = getConfidenceThreshold();
  const visionEnabled = isGoogleVisionEnabled();

  const { buffer: fileBuffer, contentType } = await downloadFileToBuffer(fileUrl);
  const effectiveMime = mimeType || contentType;

  const tesseractWorker = await createWorker('vie', 1, {
    langPath: TESSDATA_DIR,
    gzip: false,
    cacheMethod: 'none',
  });

  const pageTexts = [];
  let firstPageText = '';
  let totalConfidence = 0;
  let pageCount = 0;
  let usedVisionFallback = false;

  try {
    for await (const { pageNumber, buffer } of iterDocumentPages(
      fileBuffer,
      effectiveMime,
      fileUrl,
      maxPages
    )) {
      const recognition = await tesseractWorker.recognize(buffer);
      let pageText = normalizeOcrText(recognition?.data?.text || '');
      let pageConfidence = Number(recognition?.data?.confidence ?? 0);
      if (!Number.isFinite(pageConfidence)) pageConfidence = 0;

      // Nhánh Hybrid dự phòng Google Vision khi độ tin cậy thấp và công tắc được bật
      if (visionEnabled && pageConfidence < confidenceThreshold) {
        try {
          const visionRes = await recognizePageWithGoogleVision(buffer);
          if (visionRes?.text) {
            pageText = normalizeOcrText(visionRes.text);
            pageConfidence = visionRes.confidence;
            usedVisionFallback = true;
          }
        } catch (visionErr) {
          console.warn(
            `[OCR-Vision] Lỗi gọi API dự phòng tại trang ${pageNumber} (${tenTepGoc}), lùi về Tesseract:`,
            visionErr.message
          );
        }
      }

      if (pageNumber === 1) {
        firstPageText = pageText;
      }

      if (pageText) {
        pageTexts.push(pageText);
      }

      totalConfidence += pageConfidence;
      pageCount += 1;
    }
  } finally {
    await tesseractWorker.terminate().catch(() => {});
  }

  const fullText = pageTexts.join('\n\n').trim();
  const avgConfidence = pageCount > 0 ? totalConfidence / pageCount : 0;
  const doTinCayOCR = Number(Math.min(100, Math.max(0, avgConfidence)).toFixed(2));
  const durationMs = Date.now() - startedAt;

  return {
    fullText,
    firstPageText: firstPageText || fullText.slice(0, 2200),
    doTinCayOCR,
    pageCount,
    usedVisionFallback,
    durationMs,
  };
}

module.exports = {
  TESSDATA_DIR,
  VIE_TRAINEDDATA_PATH,
  runOcrPipeline,
};