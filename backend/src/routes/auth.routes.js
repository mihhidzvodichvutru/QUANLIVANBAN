const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { verifyToken } = require('../middlewares/auth.middleware');

// Đăng nhập lấy JWT (công khai)
router.post('/login', authController.login);

// Lấy thông tin tài khoản của phiên hiện tại (bắt buộc có JWT hợp lệ)
router.get('/me', verifyToken, authController.getMe);

module.exports = router;