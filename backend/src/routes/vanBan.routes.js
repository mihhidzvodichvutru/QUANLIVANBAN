const express = require('express');
const router = express.Router();
const vanBanController = require('../controllers/vanBan.controller');
const { verifyToken, authorizeRoles } = require('../middlewares/auth.middleware');
const { uploadDocumentMiddleware } = require('../middlewares/upload.middleware');
const {
  validateListVanBanQuery,
  validateCreateVanBan,
  validateUpdateVanBan,
} = require('../validators/vanBan.validator');

// Bắt buộc có JWT hợp lệ cho toàn bộ phân hệ Văn bản
router.use(verifyToken);

// Nhóm Tra cứu & Khai thác (Admin, VanThu, CanBo)
router.get(
  '/',
  authorizeRoles('Admin', 'VanThu', 'CanBo'),
  validateListVanBanQuery,
  vanBanController.getVanBans
);

router.get(
  '/:id/download',
  authorizeRoles('Admin', 'VanThu', 'CanBo'),
  vanBanController.downloadVanBanFile
);

router.get(
  '/:id',
  authorizeRoles('Admin', 'VanThu', 'CanBo'),
  vanBanController.getVanBanById
);

// Nhóm Quản lý hồ sơ văn bản (chỉ Nhân viên Văn thư)
router.post(
  '/',
  authorizeRoles('VanThu'),
  uploadDocumentMiddleware,
  validateCreateVanBan,
  vanBanController.createVanBan
);

router.put(
  '/:id',
  authorizeRoles('VanThu'),
  uploadDocumentMiddleware,
  validateUpdateVanBan,
  vanBanController.updateVanBan
);

router.delete(
  '/:id',
  authorizeRoles('VanThu'),
  vanBanController.deleteVanBan
);

module.exports = router;