const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const TEMP_UPLOAD_DIR = path.resolve(__dirname, '../../uploads/tmp');
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
]);

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);

// Đảm bảo thư mục tạm luôn tồn tại
fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
    cb(null, TEMP_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const isAllowedMime = ALLOWED_MIME_TYPES.has(file.mimetype);
  const isAllowedExt = ALLOWED_EXTENSIONS.has(ext);

  if (!isAllowedMime || !isAllowedExt) {
    const err = new Error('Chỉ chấp nhận tệp định dạng PDF, PNG hoặc JPG/JPEG.');
    err.code = 'INVALID_FILE_TYPE';
    return cb(err);
  }

  cb(null, true);
};

const uploadSingle = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
}).single('file');

/**
 * Middleware tiếp nhận 1 tệp với tên trường form-data là "file".
 * Với request JSON (không gửi multipart), Multer tự động chuyển tiếp an toàn.
 */
function uploadDocumentMiddleware(req, res, next) {
  uploadSingle(req, res, (err) => {
    if (!err) return next();

    let message = 'Không thể tiếp nhận tệp tải lên.';
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        message = 'Dung lượng tệp vượt quá giới hạn tối đa 15 MB.';
      } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        message = 'Tên trường tải tệp không hợp lệ (sử dụng trường "file").';
      }
    } else if (err.code === 'INVALID_FILE_TYPE') {
      message = err.message;
    }

    return res.status(400).json({
      status: 'ERROR',
      message: 'Dữ liệu đầu vào không hợp lệ.',
      errors: [{ field: 'file', message }],
    });
  });
}

/**
 * Xóa an toàn tệp tạm cục bộ sau khi đã đẩy Cloudinary xong hoặc khi phát sinh lỗi.
 */
async function cleanupTempFile(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[Temp File Cleanup Error]:', err.message);
    }
  }
}

module.exports = {
  uploadDocumentMiddleware,
  cleanupTempFile,
};