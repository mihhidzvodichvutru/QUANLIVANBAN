const { Worker } = require('bullmq');
const pool = require('../config/db');
const { createRedisConnection } = require('../config/redis');
const { OCR_QUEUE_NAME } = require('../queues/ocr.queue');
const { runOcrPipeline } = require('../services/ocr.service');
const { parseMetadataFromOcrText } = require('../services/metadataParser.service');

let ocrWorker = null;
let workerConnection = null;

function formatWorkerErrorMessage(err) {
  const msg = String(err?.message || 'Lỗi không xác định khi chạy nhận dạng OCR.').trim();
  return msg.slice(0, 500);
}

/**
 * Kiểm tra SoKyHieu bóc tách nháp có bị trùng với bản ghi khác không (tránh vướng UNIQUE index).
 */
async function resolveSafeSoKyHieu(soKyHieu, maVanBan) {
  if (!soKyHieu) return null;
  const [dupRows] = await pool.query(
    'SELECT MaVanBan FROM VanBan WHERE LOWER(SoKyHieu) = LOWER(?) AND MaVanBan != ? LIMIT 1',
    [soKyHieu, maVanBan]
  );
  if (dupRows.length > 0) {
    console.warn(
      `[OCR-Worker] Số ký hiệu nháp "${soKyHieu}" đã tồn tại ở hồ sơ khác, để trống để Văn thư đối chiếu khi hậu kiểm.`
    );
    return null;
  }
  return soKyHieu;
}

async function processOcrJob(job) {
  const { maVanBan, fileUrl, mimeType, tenTepGoc } = job.data || {};
  const maxAttempts = job.opts?.attempts || 1;
  const currentAttempt = (job.attemptsMade || 0) + 1;

  if (!maVanBan) {
    throw new Error('Dữ liệu tác vụ OCR thiếu MaVanBan.');
  }

  // 1. Kiểm tra hồ sơ vẫn còn trong CSDL (phòng trường hợp Văn thư vừa xóa giữa chừng)
  const [rows] = await pool.query(
    'SELECT MaVanBan, DuongDanTep, TenTepGoc, TrangThaiXuLy FROM VanBan WHERE MaVanBan = ?',
    [maVanBan]
  );
  if (rows.length === 0) {
    console.log(`[OCR-Worker] Bỏ qua job ${job.id}: Hồ sơ ${maVanBan} đã bị xóa.`);
    return { skipped: true };
  }

  const currentDoc = rows[0];
  const effectiveFileUrl = fileUrl || currentDoc.DuongDanTep;
  const effectiveFileName = tenTepGoc || currentDoc.TenTepGoc || maVanBan;

  try {
    // 2. Đổi trạng thái sang 'Đang xử lý'
    await pool.query(
      `UPDATE VanBan
       SET TrangThaiXuLy = 'Đang xử lý', ThongBaoLoi = NULL
       WHERE MaVanBan = ?`,
      [maVanBan]
    );

    console.log(
      `[OCR-Worker] Bắt đầu nhận dạng "${effectiveFileName}" (lần ${currentAttempt}/${maxAttempts})...`
    );

    // 3. Chạy chuỗi AI OCR thật (tải Buffer Cloudinary -> pdf-to-img/Sharp -> Tesseract/Vision)
    const ocrResult = await runOcrPipeline({
      fileUrl: effectiveFileUrl,
      mimeType,
      tenTepGoc: effectiveFileName,
    });

    if (!ocrResult.fullText || ocrResult.fullText.trim().length === 0) {
      throw new Error(
        'Không nhận dạng được nội dung chữ nào từ tệp (tệp trống hoặc ảnh quá mờ).'
      );
    }

    // 4. Bóc tách 4 trường siêu dữ liệu hành chính theo Nghị định 30/2020/NĐ-CP
    const metadata = parseMetadataFromOcrText(ocrResult.firstPageText);
    const safeSoKyHieu = await resolveSafeSoKyHieu(metadata.SoKyHieu, maVanBan);

    // 5. Lưu toàn văn, siêu dữ liệu nháp, độ tin cậy và chuyển sang 'Chờ hậu kiểm'
    const [updateResult] = await pool.query(
      `UPDATE VanBan
       SET
         NoiDungFullText = ?,
         SoKyHieu = ?,
         NgayBanHanh = ?,
         CoQuanBanHanh = ?,
         TrichYeu = ?,
         DoTinCayOCR = ?,
         TrangThaiXuLy = 'Chờ hậu kiểm',
         ThongBaoLoi = NULL
       WHERE MaVanBan = ?`,
      [
        ocrResult.fullText,
        safeSoKyHieu,
        metadata.NgayBanHanh,
        metadata.CoQuanBanHanh,
        metadata.TrichYeu,
        ocrResult.doTinCayOCR,
        maVanBan,
      ]
    );

    if (updateResult.affectedRows === 0) {
      console.log(
        `[OCR-Worker] Hồ sơ ${maVanBan} đã bị xóa trong lúc đang nhận dạng OCR.`
      );
      return { skipped: true };
    }

    const secPerPage =
      ocrResult.pageCount > 0
        ? (ocrResult.durationMs / 1000 / ocrResult.pageCount).toFixed(2)
        : '0.00';

    console.log(
      `[OCR-Worker] Hoàn tất "${effectiveFileName}" | ${ocrResult.pageCount} trang | ${secPerPage}s/trang | Tin cậy: ${ocrResult.doTinCayOCR}% | Số hiệu: ${safeSoKyHieu || 'N/A'} | Ngày: ${metadata.NgayBanHanh || 'N/A'}`
    );

    return {
      maVanBan,
      pageCount: ocrResult.pageCount,
      doTinCayOCR: ocrResult.doTinCayOCR,
      usedVisionFallback: ocrResult.usedVisionFallback,
      durationMs: ocrResult.durationMs,
    };
  } catch (err) {
    const cleanReason = formatWorkerErrorMessage(err);
    console.error(
      `[OCR-Worker] Lỗi xử lý "${effectiveFileName}" (lần ${currentAttempt}/${maxAttempts}): ${cleanReason}`
    );

    // Chỉ chuyển hẳn sang trạng thái 'Lỗi' ở lần thử cuối cùng của BullMQ
    if (currentAttempt >= maxAttempts) {
      await pool
        .query(
          `UPDATE VanBan
           SET TrangThaiXuLy = 'Lỗi', ThongBaoLoi = ?
           WHERE MaVanBan = ?`,
          [cleanReason, maVanBan]
        )
        .catch((dbErr) =>
          console.error('[OCR-Worker] Không thể cập nhật trạng thái Lỗi vào MySQL:', dbErr.message)
        );
    }

    throw err;
  }
}

function startOcrWorker() {
  if (ocrWorker) return ocrWorker;

  workerConnection = createRedisConnection('BullMQ-Worker');

  ocrWorker = new Worker(OCR_QUEUE_NAME, processOcrJob, {
    connection: workerConnection,
    concurrency: 1,
  });

  ocrWorker.on('ready', () => {
    console.log(
      `[OCR-Worker] Sẵn sàng lắng nghe hàng đợi "${OCR_QUEUE_NAME}" (concurrency = 1).`
    );
  });

  ocrWorker.on('error', (err) => {
    console.error('[OCR-Worker Error]:', err.message);
  });

  return ocrWorker;
}

async function stopOcrWorker() {
  if (ocrWorker) {
    await ocrWorker.close();
    ocrWorker = null;
  }
  if (workerConnection) {
    await workerConnection.quit().catch(() => workerConnection.disconnect());
    workerConnection = null;
  }
}

module.exports = {
  startOcrWorker,
  stopOcrWorker,
};