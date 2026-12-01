require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const loaiVanBanRoutes = require('./routes/loaiVanBan.routes');
const userRoutes = require('./routes/user.routes');
const auditLogRoutes = require('./routes/auditLog.routes');
const vanBanRoutes = require('./routes/vanBan.routes');
const { startOcrWorker, stopOcrWorker } = require('./workers/ocr.worker');
const { closeOcrQueue } = require('./queues/ocr.queue');

const app = express();

// Cho phép Frontend đọc tiêu đề Content-Disposition khi tải tệp gốc từ /api/van-ban/:id/download
app.use(
  cors({
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API kiểm tra kết nối Aiven MySQL
app.get('/api/health', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM LoaiVanBan');
    res.json({
      status: 'OK',
      message: 'Kết nối Aiven MySQL thành công!',
      loaiVanBan: rows,
    });
  } catch (error) {
    console.error('[Health Check Error]:', error.message);
    res.status(500).json({
      status: 'ERROR',
      message: 'Không thể kết nối đến cơ sở dữ liệu.',
    });
  }
});

// Gắn nhóm API Xác thực & Phân quyền
app.use('/api/auth', authRoutes);

// Gắn nhóm API Loại văn bản, Người dùng và Nhật ký hoạt động
app.use('/api/loai-van-ban', loaiVanBanRoutes);
app.use('/api/users', userRoutes);
app.use('/api/nhat-ky', auditLogRoutes);

// Gắn nhóm API Hồ sơ Văn bản, Cloudinary, Tìm kiếm toàn văn & Hàng đợi OCR
app.use('/api/van-ban', vanBanRoutes);

// Bắt mọi tuyến API không tồn tại (404 JSON chuẩn)
app.use((req, res) => {
  res.status(404).json({
    status: 'ERROR',
    message: 'Đường dẫn API không tồn tại.',
  });
});

// Bộ bắt lỗi tập trung (bắt lỗi JSON sai cú pháp và lỗi không mong muốn, không lộ stack trace)
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      status: 'ERROR',
      message: 'Dữ liệu JSON gửi lên không đúng cú pháp.',
    });
  }

  console.error('[Unhandled Server Error]:', err);
  return res.status(500).json({
    status: 'ERROR',
    message: 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
  });
});

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  console.log(`Server đang chạy tại http://localhost:${PORT}`); startOcrWorker(); });  let isShuttingDown = false;  async function gracefulShutdown(signal) { if (isShuttingDown) return; isShuttingDown = true; console.log(`\n[Server] Nhận tín hiệu ${signal}, đang đóng kết nối an toàn...`);

  // Tránh treo vô hạn nếu còn kết nối HTTP keep-alive từ trình duyệt
  const forceExitTimer = setTimeout(() => {
    console.error('[Server] Quá thời gian đóng kết nối, buộc dừng tiến trình.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  server.close(async () => {
    try {
      await stopOcrWorker();
      await closeOcrQueue();
      await pool.end();
      clearTimeout(forceExitTimer);
      console.log('[Server] Đã đóng Worker, Redis Queue và MySQL Pool an toàn.');
      process.exit(0);
    } catch (err) {
      console.error('[Server] Lỗi khi đóng kết nối:', err.message);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));