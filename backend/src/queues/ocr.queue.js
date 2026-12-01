const { Queue } = require('bullmq');
const { createRedisConnection } = require('../config/redis');

const OCR_QUEUE_NAME = 'ocr-processing-queue';

const queueConnection = createRedisConnection('BullMQ-Queue');

const ocrQueue = new Queue(OCR_QUEUE_NAME, {
  connection: queueConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 3000,
    },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

ocrQueue.on('error', (err) => {
  console.error('[BullMQ-Queue Error]:', err.message);
});

/**
 * Kiểm tra kết nối Redis của hàng đợi OCR đã sẵn sàng chưa.
 * Dùng để trả HTTP 503 tức thì thay vì treo request khi Redis tạm ngưng.
 */
function isOcrQueueReady() {
  return Boolean(queueConnection && queueConnection.status === 'ready');
}

/**
 * Đẩy một tác vụ xử lý OCR bất đồng bộ vào hàng đợi Redis.
 */
async function enqueueOcrJob({ maVanBan, fileUrl, mimeType, tenTepGoc }) {
  return ocrQueue.add(
    'process-van-ban-ocr',
    { maVanBan, fileUrl, mimeType, tenTepGoc },
    { jobId: `ocr-${maVanBan}-${Date.now()}` }
  );
}

async function closeOcrQueue() {
  await ocrQueue.close();
  await queueConnection.quit().catch(() => queueConnection.disconnect());
}

module.exports = {
  OCR_QUEUE_NAME,
  ocrQueue,
  isOcrQueueReady,
  enqueueOcrJob,
  closeOcrQueue,
};