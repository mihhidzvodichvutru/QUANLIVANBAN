require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const loaiVanBanRoutes = require('./routes/loaiVanBan.routes');
const userRoutes = require('./routes/user.routes');
const auditLogRoutes = require('./routes/auditLog.routes');
const vanBanRoutes = require('./routes/vanBan.routes');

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

// Gắn nhóm API Hồ sơ Văn bản, Cloudinary & Tìm kiếm toàn văn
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
app.listen(PORT, () => {
  console.log(`Server đang chạy tại http://localhost:${PORT}`);
});