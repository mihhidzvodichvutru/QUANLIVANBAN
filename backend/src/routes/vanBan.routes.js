const express = require('express');
const router = express.Router();
const vanBanController = require('../controllers/vanBan.controller');
const { verifyToken, authorizeRoles } = require('../middlewares/auth.middleware');
const {
  uploadDocumentMiddleware,
  uploadBatchDocumentsMiddleware,
} = require('../middlewares/upload.middleware');
const {
  validateListVanBanQuery,
  validateCreateVanBan,
  validateUpdateVanBan,
  validateHauKiemVanBan,
} = require('../validators/vanBan.validator');

router.use(verifyToken);

// [Chặng 3A] Tiếp nhận lô tệp & Hàng đợi OCR (BẮT BUỘC đặt TRƯỚC /:id, chỉ dành cho VanThu)
router.post(
  '/upload',
  authorizeRoles('VanThu'),
  uploadBatchDocumentsMiddleware,
  vanBanController.uploadBatchVanBan
);

router.get(
  '/hang-doi',
  authorizeRoles('VanThu'),
  vanBanController.getHangDoiOcr
);

// [Chặng 3C] Hậu kiểm hồ sơ & Quét lại OCR (chỉ dành cho VanThu)
router.get(
  '/:id/hau-kiem',
  authorizeRoles('VanThu'),
  vanBanController.getHauKiemById
);

router.put(
  '/:id/hau-kiem',
  authorizeRoles('VanThu'),
  validateHauKiemVanBan,
  vanBanController.hauKiemVanBan
);

router.post(
  '/:id/retry-ocr',
  authorizeRoles('VanThu'),
  vanBanController.retryOcr
);

// [Chặng 2C] Nhóm Tra cứu & Khai thác (Admin, VanThu, CanBo)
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

// [Chặng 2C] Nhóm Quản lý hồ sơ văn bản (chỉ VanThu)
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