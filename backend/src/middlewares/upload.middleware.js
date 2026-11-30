const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const TEMP_UPLOAD_DIR = path.resolve(__dirname, '../../uploads/tmp');
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_BATCH_FILES = 10;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
]);

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg']);

// Đảm bảo thư mục tạm luôn tồn tại
fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });

/**
 * Chuẩn hóa tên tệp gốc tiếng Việt từ Multer (latin1 -> utf8).
 */
function decodeOriginalFilename(rawName = '') {
  try {
    return Buffer.from(rawName, 'latin1').toString('utf8');
  } catch {
    return rawName;
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
    cb(null, TEMP_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const originalNameUtf8 = decodeOriginalFilename(file.originalname || '');
    file.originalNameUtf8 = originalNameUtf8;
    const ext = path.extname(originalNameUtf8).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter = (_req, file, cb) => {
  const originalNameUtf8 = decodeOriginalFilename(file.originalname || '');
  const ext = path.extname(originalNameUtf8).toLowerCase();
  const isAllowedMime = ALLOWED_MIME_TYPES.has(file.mimetype);
  const isAllowedExt = ALLOWED_EXTENSIONS.has(ext);

  if (!isAllowedMime || !isAllowedExt) {
    const err = new Error('Chỉ chấp nhận tệp định dạng PDF, PNG hoặc JPG/JPEG.');
    err.code = 'INVALID_FILE_TYPE';
    return cb(err);
  }

  cb(null, true);
};

// [Chặng 2C] Nhận 1 tệp với key "file"
const uploadSingle = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
}).single('file');

// [Chặng 3A] Nhận lô 1–10 tệp với key "files"
const uploadBatch = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_BATCH_FILES,
  },
}).array('files', MAX_BATCH_FILES);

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

async function cleanupTempFiles(files = []) {
  if (!Array.isArray(files) || files.length === 0) return;
  await Promise.all(files.map((f) => cleanupTempFile(f?.path)));
}

function uploadBatchDocumentsMiddleware(req, res, next) {
  uploadBatch(req, res, async (err) => {
    if (err) {
      await cleanupTempFiles(req.files);

      let message = 'Không thể tiếp nhận các tệp tải lên.';
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          message = 'Dung lượng mỗi tệp không được vượt quá 15 MB.';
        } else if (
          err.code === 'LIMIT_FILE_COUNT' ||
          (err.code === 'LIMIT_UNEXPECTED_FILE' && err.field === 'files')
        ) {
          message = `Chỉ được tải lên tối đa ${MAX_BATCH_FILES} tệp trong một lần.`;
        } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          message = 'Tên trường tải tệp không hợp lệ (sử dụng trường "files").';
        }
      } else if (err.code === 'INVALID_FILE_TYPE') {
        message = err.message;
      }

      return res.status(400).json({
        status: 'ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        errors: [{ field: 'files', message }],
      });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        errors: [
          {
            field: 'files',
            message: 'Vui lòng chọn ít nhất 1 tệp PDF, PNG hoặc JPG/JPEG để tải lên.',
          },
        ],
      });
    }

    return next();
  });
}

module.exports = {
  decodeOriginalFilename,
  uploadDocumentMiddleware,
  uploadBatchDocumentsMiddleware,
  cleanupTempFile,
  cleanupTempFiles,
};