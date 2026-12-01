const { Worker } = require('bullmq');
const pool = require('../config/db');
const { createRedisConnection } = require('../config/redis');
const { OCR_QUEUE_NAME } = require('../queues/ocr.queue');

let workerInstance = null;
let workerConnection = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function processOcrJob(job) {
  const { maVanBan, tenTepGoc } = job.data;

  try {
    // 1. Kiểm tra bản ghi còn tồn tại không (phòng trường hợp Văn thư xóa khi đang chờ)
    const [existingRows] = await pool.query(
      'SELECT MaVanBan FROM VanBan WHERE MaVanBan = ? LIMIT 1',
      [maVanBan]
    );
    if (existingRows.length === 0) {
      console.warn(`[OCR-Worker] Bỏ qua job ${job.id}: Hồ sơ ${maVanBan} không còn tồn tại.`);
      return { skipped: true };
    }

    // 2. Chuyển sang trạng thái 'Đang xử lý'
    await pool.query(
      `UPDATE VanBan
       SET TrangThaiXuLy = 'Đang xử lý', ThongBaoLoi = NULL
       WHERE MaVanBan = ?`,
      [maVanBan]
    );

    // 3. [Chặng 3A] Mô phỏng thời gian xử lý OCR (Chặng 3B sẽ thay bằng Pipeline AI OCR thật)
    await sleep(1500);

    // 4. Hoàn tất khung 3A -> chuyển sang 'Chờ hậu kiểm'
    await pool.query(
      `UPDATE VanBan
       SET TrangThaiXuLy = 'Chờ hậu kiểm', ThongBaoLoi = NULL
       WHERE MaVanBan = ?`,
      [maVanBan]
    );

    console.log(`[OCR-Worker] Đã hoàn tất xử lý khung 3A cho "${tenTepGoc}" (${maVanBan}).`);
    return { status: 'Chờ hậu kiểm', maVanBan };
  } catch (error) {
    const currentAttempt = (job.attemptsMade || 0) + 1;
    const maxAttempts = job.opts?.attempts || 1;
    const errorMessage = (error.message || 'Lỗi không xác định khi xử lý OCR.').slice(0, 500);

    console.error(
      `[OCR-Worker] Lỗi job ${job.id} (lần ${currentAttempt}/${maxAttempts}) - ${maVanBan}:`,
      errorMessage
    );

    // Chỉ chuyển trạng thái 'Lỗi' ở lần thử cuối để không làm đứt cơ chế retry của BullMQ
    if (currentAttempt >= maxAttempts) {
      await pool
        .query(
          `UPDATE VanBan
           SET TrangThaiXuLy = 'Lỗi', ThongBaoLoi = ?
           WHERE MaVanBan = ?`,
          [errorMessage, maVanBan]
        )
        .catch((dbErr) =>
          console.error('[OCR-Worker] Không thể cập nhật ThongBaoLoi:', dbErr.message)
        );
    }

    throw error;
  }
}

function startOcrWorker() {
  if (workerInstance) return workerInstance;

  workerConnection = createRedisConnection('BullMQ-Worker');

  workerInstance = new Worker(OCR_QUEUE_NAME, processOcrJob, {
    connection: workerConnection,
    concurrency: 1,
  });

  workerInstance.on('ready', () => {
    console.log(`[OCR-Worker] Sẵn sàng lắng nghe hàng đợi "${OCR_QUEUE_NAME}" (concurrency = 1).`);
  });

  workerInstance.on('failed', (job, err) => {
    console.error(`[OCR-Worker] Job ${job?.id} thất bại:`, err.message);
  });

  workerInstance.on('error', (err) => {
    console.error('[OCR-Worker Error]:', err.message);
  });

  return workerInstance;
}

async function stopOcrWorker() {
  if (workerInstance) {
    await workerInstance.close();
    workerInstance = null;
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