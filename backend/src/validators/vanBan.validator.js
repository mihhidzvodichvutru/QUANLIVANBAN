const { cleanupTempFile } = require('../middlewares/upload.middleware');

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

const VALID_STATUSES = [
  'Đang chờ OCR',
  'Đang xử lý',
  'Chờ hậu kiểm',
  'Đã lưu trữ',
  'Lỗi',
];

function isValidIsoDate(dateStr) {
  if (typeof dateStr !== 'string' || !ISO_DATE_REGEX.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function toTrimmedString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/**
 * Kiểm tra tham số truy vấn GET /api/van-ban
 * Hỗ trợ: q, maLoai, trangThai, fromDate, toDate, page, limit
 */
function validateListVanBanQuery(req, res, next) {
  const errors = [];
  const {
    q = '',
    maLoai = '',
    trangThai = '',
    fromDate = '',
    toDate = '',
    page = '1',
    limit = '20',
  } = req.query;

  const cleanQ = toTrimmedString(q);
  if (cleanQ.length > 200) {
    errors.push({ field: 'q', message: 'Từ khóa tìm kiếm không được vượt quá 200 ký tự.' });
  }

  const parsedPage = Number(page);
  if (!Number.isInteger(parsedPage) || parsedPage < 1) {
    errors.push({
      field: 'page',
      message: 'Tham số page phải là số nguyên lớn hơn hoặc bằng 1.',
    });
  }

  const parsedLimit = Number(limit);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
    errors.push({
      field: 'limit',
      message: 'Tham số limit phải là số nguyên từ 1 đến 100.',
    });
  }

  const cleanTrangThai = toTrimmedString(trangThai);
  if (cleanTrangThai && !VALID_STATUSES.includes(cleanTrangThai)) {
    errors.push({
      field: 'trangThai',
      message: `Trạng thái xử lý không hợp lệ. Chỉ chấp nhận: ${VALID_STATUSES.join(', ')}.`,
    });
  }

  const cleanFromDate = toTrimmedString(fromDate);
  const cleanToDate = toTrimmedString(toDate);

  if (cleanFromDate && !isValidIsoDate(cleanFromDate)) {
    errors.push({
      field: 'fromDate',
      message: 'Ngày bắt đầu (fromDate) phải đúng định dạng lịch ISO (YYYY-MM-DD).',
    });
  }
  if (cleanToDate && !isValidIsoDate(cleanToDate)) {
    errors.push({
      field: 'toDate',
      message: 'Ngày kết thúc (toDate) phải đúng định dạng lịch ISO (YYYY-MM-DD).',
    });
  }
  if (
    cleanFromDate &&
    cleanToDate &&
    isValidIsoDate(cleanFromDate) &&
    isValidIsoDate(cleanToDate) &&
    cleanFromDate > cleanToDate
  ) {
    errors.push({
      field: 'fromDate',
      message: 'Ngày bắt đầu (fromDate) không được lớn hơn ngày kết thúc (toDate).',
    });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: 'ERROR',
      message: 'Tham số tra cứu không hợp lệ.',
      errors,
    });
  }

  req.validatedQuery = {
    q: cleanQ,
    maLoai: toTrimmedString(maLoai),
    trangThai: cleanTrangThai,
    fromDate: cleanFromDate,
    toDate: cleanToDate,
    page: parsedPage,
    limit: parsedLimit,
  };

  return next();
}

/**
 * Kiểm tra dữ liệu tạo mới hồ sơ văn bản (POST /api/van-ban)
 */
async function validateCreateVanBan(req, res, next) {
  const errors = [];
  const body = req.body || {};

  const soKyHieu = toTrimmedString(body.SoKyHieu);
  const ngayBanHanh = toTrimmedString(body.NgayBanHanh);
  const coQuanBanHanh = toTrimmedString(body.CoQuanBanHanh);
  const trichYeu = toTrimmedString(body.TrichYeu);
  const maLoai = toTrimmedString(body.MaLoai);
  const noiDungFullText = toTrimmedString(body.NoiDungFullText);
  const trangThaiXuLy = toTrimmedString(body.TrangThaiXuLy) || 'Đã lưu trữ';

  if (!req.file) {
    errors.push({
      field: 'file',
      message: 'Vui lòng đính kèm tệp văn bản gốc (PDF, PNG hoặc JPG/JPEG).',
    });
  }

  if (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu)) {
    errors.push({
      field: 'SoKyHieu',
      message: 'Số ký hiệu bắt buộc nhập, dài từ 2 đến 50 ký tự.',
    });
  }

  if (!isValidIsoDate(ngayBanHanh)) {
    errors.push({
      field: 'NgayBanHanh',
      message: 'Ngày ban hành bắt buộc nhập và phải đúng định dạng YYYY-MM-DD.',
    });
  }

  if (coQuanBanHanh.length > 255 || CONTROL_CHAR_REGEX.test(coQuanBanHanh)) {
    errors.push({
      field: 'CoQuanBanHanh',
      message: 'Cơ quan ban hành không được vượt quá 255 ký tự.',
    });
  }

  if (trichYeu.length < 5 || trichYeu.length > 2000) {
    errors.push({
      field: 'TrichYeu',
      message: 'Trích yếu nội dung bắt buộc nhập, dài từ 5 đến 2000 ký tự.',
    });
  }

  if (!maLoai) {
    errors.push({ field: 'MaLoai', message: 'Vui lòng chọn loại văn bản.' });
  }

  if (!VALID_STATUSES.includes(trangThaiXuLy)) {
    errors.push({
      field: 'TrangThaiXuLy',
      message: 'Trạng thái xử lý không hợp lệ.',
    });
  }

  if (errors.length > 0) {
    await cleanupTempFile(req.file?.path);
    return res.status(400).json({
      status: 'ERROR',
      message: 'Dữ liệu đầu vào không hợp lệ.',
      errors,
    });
  }

  req.validatedBody = {
    SoKyHieu: soKyHieu,
    NgayBanHanh: ngayBanHanh,
    CoQuanBanHanh: coQuanBanHanh || null,
    TrichYeu: trichYeu,
    MaLoai: maLoai,
    NoiDungFullText: noiDungFullText || null,
    TrangThaiXuLy: trangThaiXuLy,
  };

  return next();
}

/**
 * Kiểm tra dữ liệu cập nhật hồ sơ văn bản (PUT /api/van-ban/:id)
 * Hỗ trợ cập nhật từng phần hoặc toàn bộ, kèm hoặc không kèm tệp thay thế.
 */
async function validateUpdateVanBan(req, res, next) {
  const errors = [];
  const body = req.body || {};
  const validated = {};

  if (body.SoKyHieu !== undefined) {
    const soKyHieu = toTrimmedString(body.SoKyHieu);
    if (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu)) {
      errors.push({
        field: 'SoKyHieu',
        message: 'Số ký hiệu phải dài từ 2 đến 50 ký tự.',
      });
    } else {
      validated.SoKyHieu = soKyHieu;
    }
  }

  if (body.NgayBanHanh !== undefined) {
    const ngayBanHanh = toTrimmedString(body.NgayBanHanh);
    if (!isValidIsoDate(ngayBanHanh)) {
      errors.push({
        field: 'NgayBanHanh',
        message: 'Ngày ban hành phải đúng định dạng YYYY-MM-DD.',
      });
    } else {
      validated.NgayBanHanh = ngayBanHanh;
    }
  }

  if (body.CoQuanBanHanh !== undefined) {
    const coQuan = toTrimmedString(body.CoQuanBanHanh);
    if (coQuan.length > 255 || CONTROL_CHAR_REGEX.test(coQuan)) {
      errors.push({
        field: 'CoQuanBanHanh',
        message: 'Cơ quan ban hành không được vượt quá 255 ký tự.',
      });
    } else {
      validated.CoQuanBanHanh = coQuan || null;
    }
  }

  if (body.TrichYeu !== undefined) {
    const trichYeu = toTrimmedString(body.TrichYeu);
    if (trichYeu.length < 5 || trichYeu.length > 2000) {
      errors.push({
        field: 'TrichYeu',
        message: 'Trích yếu nội dung phải dài từ 5 đến 2000 ký tự.',
      });
    } else {
      validated.TrichYeu = trichYeu;
    }
  }

  if (body.MaLoai !== undefined) {
    const maLoai = toTrimmedString(body.MaLoai);
    if (!maLoai) {
      errors.push({ field: 'MaLoai', message: 'Loại văn bản không được để trống.' });
    } else {
      validated.MaLoai = maLoai;
    }
  }

  if (body.NoiDungFullText !== undefined) {
    const fullText = toTrimmedString(body.NoiDungFullText);
    validated.NoiDungFullText = fullText || null;
  }

  if (body.TrangThaiXuLy !== undefined) {
    const trangThai = toTrimmedString(body.TrangThaiXuLy);
    if (!VALID_STATUSES.includes(trangThai)) {
      errors.push({ field: 'TrangThaiXuLy', message: 'Trạng thái xử lý không hợp lệ.' });
    } else {
      validated.TrangThaiXuLy = trangThai;
    }
  }

  if (Object.keys(validated).length === 0 && !req.file) {
    errors.push({
      field: 'body',
      message: 'Vui lòng cung cấp ít nhất một thông tin hoặc tệp tin cần cập nhật.',
    });
  }

  if (errors.length > 0) {
    await cleanupTempFile(req.file?.path);
    return res.status(400).json({
      status: 'ERROR',
      message: 'Dữ liệu cập nhật không hợp lệ.',
      errors,
    });
  }

  req.validatedBody = validated;
  return next();
}

/**
 * [Chặng 3C] Kiểm tra dữ liệu Hậu kiểm văn bản (PUT /api/van-ban/:id/hau-kiem)
 * - action = 'approve' (mặc định): Phê duyệt & Lưu trữ (bắt buộc đủ 5 trường nghiệp vụ).
 * - action = 'draft': Lưu nháp (cho phép bỏ trống hoặc gửi từng phần, không xóa nhầm trường không truyền lên).
 */
function validateHauKiemVanBan(req, res, next) {
  const errors = [];
  const body = req.body || {};

  const action = toTrimmedString(body.action) || 'approve';
  if (!['approve', 'draft'].includes(action)) {
    errors.push({
      field: 'action',
      message: 'Hành động hậu kiểm không hợp lệ (chỉ chấp nhận "draft" hoặc "approve").',
    });
  }

  const isApprove = action === 'approve';

  const hasSoKyHieu = body.SoKyHieu !== undefined;
  const hasNgayBanHanh = body.NgayBanHanh !== undefined;
  const hasCoQuanBanHanh = body.CoQuanBanHanh !== undefined;
  const hasTrichYeu = body.TrichYeu !== undefined;
  const hasMaLoai = body.MaLoai !== undefined;
  const hasNoiDungFullText = body.NoiDungFullText !== undefined;

  const soKyHieu = toTrimmedString(body.SoKyHieu);
  const ngayBanHanh = toTrimmedString(body.NgayBanHanh);
  const coQuanBanHanh = toTrimmedString(body.CoQuanBanHanh);
  const trichYeu = toTrimmedString(body.TrichYeu);
  const maLoai = toTrimmedString(body.MaLoai);
  const noiDungFullText = toTrimmedString(body.NoiDungFullText);

  // 1. Số ký hiệu
  if (isApprove) {
    if (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu)) {
      errors.push({
        field: 'SoKyHieu',
        message: 'Số ký hiệu bắt buộc nhập, dài từ 2 đến 50 ký tự.',
      });
    }
  } else if (
    hasSoKyHieu &&
    soKyHieu &&
    (soKyHieu.length < 2 || soKyHieu.length > 50 || CONTROL_CHAR_REGEX.test(soKyHieu))
  ) {
    errors.push({
      field: 'SoKyHieu',
      message: 'Số ký hiệu phải dài từ 2 đến 50 ký tự.',
    });
  }

  // 2. Ngày ban hành (YYYY-MM-DD, xác thực ngày lịch thật qua Date.UTC)
  if (isApprove) {
    if (!isValidIsoDate(ngayBanHanh)) {
      errors.push({
        field: 'NgayBanHanh',
        message: 'Ngày ban hành bắt buộc nhập và phải đúng định dạng YYYY-MM-DD.',
      });
    }
  } else if (hasNgayBanHanh && ngayBanHanh && !isValidIsoDate(ngayBanHanh)) {
    errors.push({
      field: 'NgayBanHanh',
      message: 'Ngày ban hành phải đúng định dạng lịch hợp lệ YYYY-MM-DD.',
    });
  }

  // 3. Cơ quan ban hành
  if (isApprove) {
    if (
      coQuanBanHanh.length < 2 ||
      coQuanBanHanh.length > 255 ||
      CONTROL_CHAR_REGEX.test(coQuanBanHanh)
    ) {
      errors.push({
        field: 'CoQuanBanHanh',
        message: 'Cơ quan ban hành bắt buộc nhập, dài từ 2 đến 255 ký tự.',
      });
    }
  } else if (
    hasCoQuanBanHanh &&
    (coQuanBanHanh.length > 255 || CONTROL_CHAR_REGEX.test(coQuanBanHanh))
  ) {
    errors.push({
      field: 'CoQuanBanHanh',
      message: 'Cơ quan ban hành không được vượt quá 255 ký tự.',
    });
  }

  // 4. Trích yếu
  if (isApprove) {
    if (trichYeu.length < 5 || trichYeu.length > 2000) {
      errors.push({
        field: 'TrichYeu',
        message: 'Trích yếu nội dung bắt buộc nhập, dài từ 5 đến 2000 ký tự.',
      });
    }
  } else if (hasTrichYeu && trichYeu.length > 2000) {
    errors.push({
      field: 'TrichYeu',
      message: 'Trích yếu nội dung không được vượt quá 2000 ký tự.',
    });
  }

  // 5. Loại văn bản
  if (isApprove && !maLoai) {
    errors.push({
      field: 'MaLoai',
      message: 'Vui lòng chọn loại văn bản trước khi phê duyệt lưu trữ.',
    });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: 'ERROR',
      message: isApprove
        ? 'Vui lòng kiểm tra và điền đầy đủ thông tin bắt buộc trước khi lưu trữ.'
        : 'Dữ liệu lưu nháp không hợp lệ.',
      errors,
    });
  }

  // Giữ undefined cho trường không gửi lên ở chế độ draft (và NoiDungFullText)
  // để Controller giữ nguyên giá trị OCR sẵn có thay vì vô tình ghi đè NULL.
  req.validatedBody = {
    action,
    SoKyHieu: isApprove ? soKyHieu : hasSoKyHieu ? soKyHieu || null : undefined,
    NgayBanHanh: isApprove ? ngayBanHanh : hasNgayBanHanh ? ngayBanHanh || null : undefined,
    CoQuanBanHanh: isApprove
      ? coQuanBanHanh
      : hasCoQuanBanHanh
        ? coQuanBanHanh || null
        : undefined,
    TrichYeu: isApprove ? trichYeu : hasTrichYeu ? trichYeu || null : undefined,
    MaLoai: isApprove ? maLoai : hasMaLoai ? maLoai || null : undefined,
    NoiDungFullText: hasNoiDungFullText ? noiDungFullText || null : undefined,
  };

  return next();
}

module.exports = {
  VALID_STATUSES,
  validateListVanBanQuery,
  validateCreateVanBan,
  validateUpdateVanBan,
  validateHauKiemVanBan,
};