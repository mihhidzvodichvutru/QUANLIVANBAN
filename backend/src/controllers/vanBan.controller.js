const crypto = require('crypto');
const path = require('path');
const pool = require('../config/db');
const { uploadDocumentFile, deleteDocumentFileByUrl } = require('../config/cloudinary');
const {
  decodeOriginalFilename,
  cleanupTempFile,
  cleanupTempFiles,
} = require('../middlewares/upload.middleware');
const { enqueueOcrJob, isOcrQueueReady } = require('../queues/ocr.queue');
const { logActivity } = require('../services/auditLog.service');

const OCR_QUEUE_STATUSES = ['Đang chờ OCR', 'Đang xử lý', 'Chờ hậu kiểm', 'Lỗi'];

/**
 * Dựng chuỗi truy vấn an toàn cho MySQL FULLTEXT IN BOOLEAN MODE.
 * Chỉ đưa các từ >= 3 ký tự vào FULLTEXT (khớp innodb_ft_min_token_size = 3 mặc định của MySQL 8);
 * cụm từ ngắn tiếng Việt 2 ký tự được nhánh LIKE hỗ trợ song song.
 */
function buildBooleanFullTextQuery(rawKeyword) {
  const cleaned = rawKeyword
    .replace(/[+\-><()~*"@]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned
    .split(' ')
    .filter((token) => token.length >= 3)
    .slice(0, 10);

  if (tokens.length === 0) return '';
  return tokens.map((token) => `+${token}*`).join(' ');
}

/**
 * Cắt an toàn tên tệp gốc xuống tối đa 255 ký tự (khớp VARCHAR(255)) nhưng vẫn giữ nguyên phần mở rộng.
 */
function truncateFileName(fileName, maxLength = 255) {
  const clean = String(fileName || '').trim();
  if (!clean) return 'van-ban';
  if (clean.length <= maxLength) return clean;

  const ext = path.extname(clean);
  const baseLimit = Math.max(1, maxLength - ext.length);
  return `${clean.slice(0, baseLimit)}${ext}`;
}

/**
 * Tạo cặp tên tệp tải về (ASCII an toàn cho HTTP header + UTF-8 có dấu theo chuẩn RFC 5987).
 * Tránh lỗi ERR_INVALID_CHAR của Node.js khi SoKyHieu chứa chữ tiếng Việt như "NĐ-CP".
 */
function buildDownloadFileNames(baseLabel, secureUrl, contentType = '') {
  const rawBase = String(baseLabel || 'van-ban')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  const asciiBase = rawBase
    .replace(/Đ/g, 'D')
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  let ext = '';
  try {
    ext = path.extname(new URL(secureUrl).pathname).toLowerCase();
  } catch {
    ext = '';
  }

  if (!ext) {
    if (contentType.includes('pdf')) ext = '.pdf';
    else if (contentType.includes('png')) ext = '.png';
    else if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = '.jpg';
  }

  return {
    asciiFileName: `${asciiBase || 'van-ban'}${ext}`,
    utf8FileName: `${rawBase || 'van-ban'}${ext}`,
  };
}

/**
 * GET /api/van-ban
 * Tra cứu & tìm kiếm toàn văn kết hợp lọc loại văn bản, khoảng ngày, trạng thái và phân trang.
 */
exports.getVanBans = async (req, res) => {
  try {
    const { q, maLoai, trangThai, fromDate, toDate, page, limit } = req.validatedQuery;
    const isCanBo = req.user.VaiTro === 'CanBo';

    const whereClauses = [];
    const filterParams = [];

    // Bảo vệ RBAC: Cán bộ chỉ được khai thác văn bản đã lưu trữ chính thức
    if (isCanBo) {
      whereClauses.push('vb.TrangThaiXuLy = ?');
      filterParams.push('Đã lưu trữ');
    } else if (trangThai) {
      whereClauses.push('vb.TrangThaiXuLy = ?');
      filterParams.push(trangThai);
    }

    if (maLoai) {
      whereClauses.push('vb.MaLoai = ?');
      filterParams.push(maLoai);
    }

    if (fromDate) {
      whereClauses.push('vb.NgayBanHanh >= ?');
      filterParams.push(fromDate);
    }

    if (toDate) {
      whereClauses.push('vb.NgayBanHanh <= ?');
      filterParams.push(toDate);
    }

    const booleanQuery = q ? buildBooleanFullTextQuery(q) : '';
    let selectScoreSql = '0 AS relevanceScore';
    const selectScoreParams = [];

    if (q) {
      const likePattern = `%${q}%`;
      if (booleanQuery) {
        selectScoreSql =
          'MATCH(vb.SoKyHieu, vb.TrichYeu, vb.NoiDungFullText) AGAINST(? IN BOOLEAN MODE) AS relevanceScore';
        selectScoreParams.push(booleanQuery);

        whereClauses.push(
          '(MATCH(vb.SoKyHieu, vb.TrichYeu, vb.NoiDungFullText) AGAINST(? IN BOOLEAN MODE) OR vb.SoKyHieu LIKE ? OR vb.TrichYeu LIKE ? OR vb.CoQuanBanHanh LIKE ? OR vb.NoiDungFullText LIKE ?)'
        );
        filterParams.push(booleanQuery, likePattern, likePattern, likePattern, likePattern);
      } else {
        whereClauses.push(
          '(vb.SoKyHieu LIKE ? OR vb.TrichYeu LIKE ? OR vb.CoQuanBanHanh LIKE ? OR vb.NoiDungFullText LIKE ?)'
        );
        filterParams.push(likePattern, likePattern, likePattern, likePattern);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS totalItems FROM VanBan vb ${whereSql}`,
      filterParams
    );
    const totalItems = Number(countRows[0]?.totalItems || 0);
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);

    const orderBySql =
      q && booleanQuery
        ? 'ORDER BY relevanceScore DESC, vb.NgayBanHanh DESC, vb.NgayTao DESC'
        : 'ORDER BY vb.NgayBanHanh DESC, vb.NgayTao DESC';

    const listSql = `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        LEFT(vb.NoiDungFullText, 240) AS TrichDoan,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        nd.HoTen AS TenNguoiTao,
        vb.NgayTao,
        vb.NgayCapNhat,
        ${selectScoreSql}
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      LEFT JOIN NguoiDung nd ON vb.MaNguoiDungTao = nd.MaNguoiDung
      ${whereSql}
      ${orderBySql}
      LIMIT ? OFFSET ?
    `;

    const [rows] = await pool.query(listSql, [
      ...selectScoreParams,
      ...filterParams,
      limit,
      offset,
    ]);

    return res.status(200).json({
      status: 'OK',
      data: rows,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
      },
    });
  } catch (error) {
    console.error('[getVanBans Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tra cứu danh sách văn bản.',
    });
  }
};

/**
 * GET /api/van-ban/:id
 * Lấy đầy đủ siêu dữ liệu, nội dung toàn văn và đường dẫn bản gốc của 1 văn bản.
 */
exports.getVanBanById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.NoiDungFullText,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        nd.HoTen AS TenNguoiTao,
        nd.TenDangNhap AS TaiKhoanNguoiTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      LEFT JOIN NguoiDung nd ON vb.MaNguoiDungTao = nd.MaNguoiDung
      WHERE vb.MaVanBan = ?
      `,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }

    const doc = rows[0];
    if (req.user.VaiTro === 'CanBo' && doc.TrangThaiXuLy !== 'Đã lưu trữ') {
      return res.status(403).json({
        status: 'ERROR',
        message: 'Bạn chỉ được phép xem các văn bản ở trạng thái Đã lưu trữ.',
      });
    }

    return res.status(200).json({
      status: 'OK',
      data: doc,
    });
  } catch (error) {
    console.error('[getVanBanById Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tải chi tiết văn bản.',
    });
  }
};

/**
 * GET /api/van-ban/:id/download
 * Cấp luồng tải tệp gốc (PDF/Ảnh) từ Cloudinary về máy người dùng theo đúng quyền RBAC.
 */
exports.downloadVanBanFile = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      'SELECT MaVanBan, SoKyHieu, TenTepGoc, DuongDanTep, TrangThaiXuLy FROM VanBan WHERE MaVanBan = ?',
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }

    const doc = rows[0];
    if (req.user.VaiTro === 'CanBo' && doc.TrangThaiXuLy !== 'Đã lưu trữ') {
      return res.status(403).json({
        status: 'ERROR',
        message: 'Bạn không có quyền tải tệp của văn bản chưa được lưu trữ chính thức.',
      });
    }

    if (!doc.DuongDanTep) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Hồ sơ này chưa có tệp văn bản gốc đính kèm.',
      });
    }

    const upstream = await fetch(doc.DuongDanTep);
    if (!upstream.ok) {
      return res.status(502).json({
        status: 'ERROR',
        message: 'Không thể truy xuất tệp gốc từ hệ thống lưu trữ đám mây.',
      });
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const baseLabel =
      doc.SoKyHieu || (doc.TenTepGoc ? path.parse(doc.TenTepGoc).name : 'van-ban');
    const { asciiFileName, utf8FileName } = buildDownloadFileNames(
      baseLabel,
      doc.DuongDanTep,
      contentType
    );
    const fileBuffer = Buffer.from(await upstream.arrayBuffer());

    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFileName}"; filename*=UTF-8''${encodeURIComponent(utf8FileName)}`
    );
    res.setHeader('Content-Length', fileBuffer.length);

    return res.status(200).send(fileBuffer);
  } catch (error) {
    console.error('[downloadVanBanFile Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tải xuống tệp văn bản gốc.',
    });
  }
};

/**
 * POST /api/van-ban
 * Nhân viên Văn thư tạo mới hồ sơ văn bản kèm tải tệp gốc lên Cloudinary.
 */
exports.createVanBan = async (req, res) => {
  let uploadedSecureUrl = null;

  try {
    const {
      SoKyHieu,
      NgayBanHanh,
      CoQuanBanHanh,
      TrichYeu,
      MaLoai,
      NoiDungFullText,
      TrangThaiXuLy,
    } = req.validatedBody;

    // 1. Kiểm tra danh mục loại văn bản có tồn tại không
    const [loaiRows] = await pool.query(
      'SELECT MaLoai, TenLoaiVanBan FROM LoaiVanBan WHERE MaLoai = ?',
      [MaLoai]
    );
    if (loaiRows.length === 0) {
      await logActivity(
        req.user.MaNguoiDung,
        `Tạo văn bản thất bại (loại văn bản không tồn tại): ${SoKyHieu}`,
        'Thất bại'
      );
      return res.status(400).json({
        status: 'ERROR',
        message: 'Dữ liệu đầu vào không hợp lệ.',
        errors: [{ field: 'MaLoai', message: 'Loại văn bản đã chọn không tồn tại.' }],
      });
    }

    // 2. Kiểm tra trùng số ký hiệu (không phân biệt hoa/thường)
    const [dupRows] = await pool.query(
      'SELECT MaVanBan FROM VanBan WHERE LOWER(SoKyHieu) = LOWER(?)',
      [SoKyHieu]
    );
    if (dupRows.length > 0) {
      await logActivity(
        req.user.MaNguoiDung,
        `Tạo văn bản thất bại do trùng số ký hiệu: ${SoKyHieu}`,
        'Thất bại'
      );
      return res.status(409).json({
        status: 'ERROR',
        message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
      });
    }

    // 3. Đẩy tệp gốc từ thư mục tạm lên Cloudinary
    const uploadResult = await uploadDocumentFile(req.file.path);
    uploadedSecureUrl = uploadResult.secureUrl;

    const rawOriginalName =
      req.file.originalNameUtf8 || decodeOriginalFilename(req.file.originalname || 'van-ban');
    const tenTepGoc = truncateFileName(rawOriginalName, 255);

    // 4. Lưu bản ghi vào bảng VanBan (cột MaNguoiDungTao)
    const maVanBan = crypto.randomUUID();
    await pool.query(
      `
      INSERT INTO VanBan (
        MaVanBan, SoKyHieu, NgayBanHanh, CoQuanBanHanh,
        TrichYeu, NoiDungFullText, DuongDanTep, TenTepGoc,
        TrangThaiXuLy, DoTinCayOCR, ThongBaoLoi, MaLoai, MaNguoiDungTao
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
      `,
      [
        maVanBan,
        SoKyHieu,
        NgayBanHanh,
        CoQuanBanHanh,
        TrichYeu,
        NoiDungFullText,
        uploadedSecureUrl,
        tenTepGoc,
        TrangThaiXuLy,
        MaLoai,
        req.user.MaNguoiDung,
      ]
    );

    await logActivity(
      req.user.MaNguoiDung,
      `Thêm mới văn bản: ${SoKyHieu} (${loaiRows[0].TenLoaiVanBan})`,
      'Thành công'
    );

    const [createdRows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.NoiDungFullText,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      WHERE vb.MaVanBan = ?
      `,
      [maVanBan]
    );

    return res.status(201).json({
      status: 'OK',
      message: 'Đã lưu hồ sơ văn bản thành công.',
      data: createdRows[0],
    });
  } catch (error) {
    if (uploadedSecureUrl) {
      await deleteDocumentFileByUrl(uploadedSecureUrl);
    }
    console.error('[createVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tạo hồ sơ văn bản.',
    });
  } finally {
    await cleanupTempFile(req.file?.path);
  }
};

/**
 * PUT /api/van-ban/:id
 * Nhân viên Văn thư cập nhật siêu dữ liệu, nội dung toàn văn hoặc thay thế tệp gốc.
 */
exports.updateVanBan = async (req, res) => {
  let newUploadedUrl = null;

  try {
    const { id } = req.params;
    const updates = { ...req.validatedBody };

    // 1. Kiểm tra văn bản tồn tại
    const [existingRows] = await pool.query(
      'SELECT MaVanBan, SoKyHieu, TenTepGoc, DuongDanTep FROM VanBan WHERE MaVanBan = ?',
      [id]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }
    const existingDoc = existingRows[0];

    // 2. Nếu đổi MaLoai, kiểm tra loại văn bản mới có tồn tại không
    if (updates.MaLoai !== undefined) {
      const [loaiRows] = await pool.query(
        'SELECT MaLoai FROM LoaiVanBan WHERE MaLoai = ?',
        [updates.MaLoai]
      );
      if (loaiRows.length === 0) {
        return res.status(400).json({
          status: 'ERROR',
          message: 'Dữ liệu cập nhật không hợp lệ.',
          errors: [{ field: 'MaLoai', message: 'Loại văn bản đã chọn không tồn tại.' }],
        });
      }
    }

    // 3. Nếu đổi SoKyHieu, kiểm tra trùng với bản ghi khác
    if (updates.SoKyHieu !== undefined) {
      const [dupRows] = await pool.query(
        'SELECT MaVanBan FROM VanBan WHERE LOWER(SoKyHieu) = LOWER(?) AND MaVanBan != ?',
        [updates.SoKyHieu, id]
      );
      if (dupRows.length > 0) {
        await logActivity(
          req.user.MaNguoiDung,
          `Cập nhật văn bản ${existingDoc.SoKyHieu || existingDoc.TenTepGoc || id} thất bại do trùng số ký hiệu: ${updates.SoKyHieu}`,
          'Thất bại'
        );
        return res.status(409).json({
          status: 'ERROR',
          message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
        });
      }
    }

    // Tự động xóa ThongBaoLoi nếu trạng thái đã chuyển ra khỏi 'Lỗi'
    if (updates.TrangThaiXuLy !== undefined && updates.TrangThaiXuLy !== 'Lỗi') {
      updates.ThongBaoLoi = null;
    }

    // 4. Nếu có tệp thay thế, đẩy lên Cloudinary và cập nhật TenTepGoc
    if (req.file) {
      const uploadResult = await uploadDocumentFile(req.file.path);
      newUploadedUrl = uploadResult.secureUrl;
      updates.DuongDanTep = newUploadedUrl;

      const rawOriginalName =
        req.file.originalNameUtf8 || decodeOriginalFilename(req.file.originalname || 'van-ban');
      updates.TenTepGoc = truncateFileName(rawOriginalName, 255);
    }

    const setClauses = [];
    const params = [];
    for (const [col, val] of Object.entries(updates)) {
      setClauses.push(`${col} = ?`);
      params.push(val);
    }
    params.push(id);

    await pool.query(
      `UPDATE VanBan SET ${setClauses.join(', ')} WHERE MaVanBan = ?`,
      params
    );

    if (newUploadedUrl && existingDoc.DuongDanTep && existingDoc.DuongDanTep !== newUploadedUrl) {
      await deleteDocumentFileByUrl(existingDoc.DuongDanTep);
    }

    const updatedLabel = updates.SoKyHieu || existingDoc.SoKyHieu || existingDoc.TenTepGoc || id;
    await logActivity(
      req.user.MaNguoiDung,
      `Cập nhật văn bản: ${updatedLabel}`,
      'Thành công'
    );

    const [updatedRows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.NoiDungFullText,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      WHERE vb.MaVanBan = ?
      `,
      [id]
    );

    return res.status(200).json({
      status: 'OK',
      message: 'Đã cập nhật hồ sơ văn bản thành công.',
      data: updatedRows[0],
    });
  } catch (error) {
    if (newUploadedUrl) {
      await deleteDocumentFileByUrl(newUploadedUrl);
    }
    console.error('[updateVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi cập nhật hồ sơ văn bản.',
    });
  } finally {
    await cleanupTempFile(req.file?.path);
  }
};

/**
 * DELETE /api/van-ban/:id
 * Nhân viên Văn thư xóa hồ sơ văn bản và dọn tệp gốc trên Cloudinary.
 */
exports.deleteVanBan = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query(
      'SELECT MaVanBan, SoKyHieu, TenTepGoc, DuongDanTep FROM VanBan WHERE MaVanBan = ?',
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }

    const target = rows[0];
    await pool.query('DELETE FROM VanBan WHERE MaVanBan = ?', [id]);

    if (target.DuongDanTep) {
      await deleteDocumentFileByUrl(target.DuongDanTep);
    }

    const displayLabel = target.SoKyHieu || target.TenTepGoc || target.MaVanBan;
    await logActivity(
      req.user.MaNguoiDung,
      `Xóa văn bản: ${displayLabel}`,
      'Thành công'
    );

    return res.status(200).json({
      status: 'OK',
      message: 'Đã xóa hồ sơ văn bản thành công.',
    });
  } catch (error) {
    console.error('[deleteVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi xóa hồ sơ văn bản.',
    });
  }
};

/**
 * POST /api/van-ban/upload
 * [Chặng 3A] Tiếp nhận đồng thời 1–10 tệp (PDF/PNG/JPG <= 15MB), đẩy Cloudinary,
 * tạo bản ghi 'Đang chờ OCR', xếp vào hàng đợi BullMQ và trả ngay HTTP 202 Accepted.
 */
/**
 * [Nhóm 1B - BUG-1B-UX-01] Ánh xạ lỗi nội dung tệp (http_code 400) từ Cloudinary
 * sang thông báo tiếng Việt thân thiện.
 * Trả về null nếu là lỗi hạ tầng/xác thực (401, 5xx, mất mạng...) để rollback cả lô.
 */
function mapCloudinaryFileError(error) {
  if (Number(error?.http_code) !== 400) {
    return null;
  }

  const rawMessage = String(error?.message || '');

  if (/password-protected/i.test(rawMessage)) {
    return 'Tệp PDF đang bị khóa mật khẩu, vui lòng gỡ mật khẩu trước khi tải lên số hóa.';
  }

  if (/empty file/i.test(rawMessage)) {
    return 'Tệp tải lên đang bị rỗng (0 byte), không thể số hóa.';
  }

  if (/invalid pdf|invalid image|corrupt|unsupported/i.test(rawMessage)) {
    return 'Tệp tải lên bị hỏng cấu trúc hoặc không đúng định dạng hợp lệ, vui lòng kiểm tra lại.';
  }

  if (/file size too large|too large/i.test(rawMessage)) {
    return 'Dung lượng tệp vượt quá giới hạn cho phép của hệ thống lưu trữ.';
  }

  return 'Tệp tải lên không hợp lệ, vui lòng kiểm tra lại định dạng và nội dung tệp.';
}

/**
 * POST /api/van-ban/upload
 * [Chặng 3A / Nhóm 1B] Tiếp nhận đồng thời 1–10 tệp (PDF/PNG/JPG <= 15MB),
 * cô lập tệp lỗi (0 byte, PDF khóa mật khẩu, PDF/ảnh hỏng cấu trúc) để không làm
 * gián đoạn các tệp hợp lệ trong cùng lô, đẩy Cloudinary, tạo bản ghi 'Đang chờ OCR',
 * xếp vào hàng đợi BullMQ và trả ngay HTTP 202 Accepted.
 */
exports.uploadBatchVanBan = async (req, res) => {
  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({
      status: 'ERROR',
      message: 'Dữ liệu đầu vào không hợp lệ.',
      errors: [{ field: 'files', message: 'Vui lòng chọn ít nhất 1 tệp để tải lên.' }],
    });
  }

  const uploadedUrls = [];
  const createdRecords = [];
  const jobsToEnqueue = [];
  const rejectedFiles = [];

  try {
    // 0. Kiểm tra sớm kết nối Redis tránh treo request và tránh upload rác lên Cloudinary
    if (!isOcrQueueReady()) {
      await logActivity(
        req.user.MaNguoiDung,
        `Tải lên ${files.length} tệp số hóa thất bại (hàng đợi Redis tạm gián đoạn)`,
        'Thất bại'
      );
      return res.status(503).json({
        status: 'ERROR',
        message: 'Hệ thống hàng đợi xử lý OCR đang tạm gián đoạn. Vui lòng thử lại sau.',
      });
    }

    // 1. Upload Cloudinary & INSERT bản ghi trạng thái 'Đang chờ OCR' (cô lập từng tệp lỗi)
    for (const file of files) {
      const rawOriginalName =
        file.originalNameUtf8 || decodeOriginalFilename(file.originalname || 'van-ban');
      const tenTepGoc = truncateFileName(rawOriginalName, 255);

      // Chặn tệp rỗng 0 byte ngay tại đây (xử lý BUG-1B-01 không cần đụng upload.middleware.js)
      if (!file.size || file.size === 0) {
        rejectedFiles.push({
          fileName: tenTepGoc,
          reason: 'Tệp tải lên đang bị rỗng (0 byte), không thể số hóa.',
        });
        continue;
      }

      let uploadResult;
      try {
        uploadResult = await uploadDocumentFile(file.path);
      } catch (uploadErr) {
        const friendlyReason = mapCloudinaryFileError(uploadErr);
        if (friendlyReason) {
          rejectedFiles.push({
            fileName: tenTepGoc,
            reason: friendlyReason,
          });
          continue;
        }
        // Lỗi hạ tầng / sai API secret / mất mạng -> ném ra ngoài để rollback toàn bộ lô
        throw uploadErr;
      }

      uploadedUrls.push(uploadResult.secureUrl);

      const maVanBan = crypto.randomUUID();
      await pool.query(
        `
        INSERT INTO VanBan (
          MaVanBan, SoKyHieu, NgayBanHanh, CoQuanBanHanh,
          TrichYeu, NoiDungFullText, DuongDanTep, TenTepGoc,
          TrangThaiXuLy, DoTinCayOCR, ThongBaoLoi, MaLoai, MaNguoiDungTao
        )
        VALUES (?, NULL, NULL, NULL, NULL, NULL, ?, ?, 'Đang chờ OCR', NULL, NULL, NULL, ?)
        `,
        [maVanBan, uploadResult.secureUrl, tenTepGoc, req.user.MaNguoiDung]
      );

      jobsToEnqueue.push({
        maVanBan,
        fileUrl: uploadResult.secureUrl,
        mimeType: file.mimetype,
        tenTepGoc,
      });

      createdRecords.push({
        MaVanBan: maVanBan,
        TenTepGoc: tenTepGoc,
        DuongDanTep: uploadResult.secureUrl,
        TrangThaiXuLy: 'Đang chờ OCR',
      });
    }

    // Nếu 100% tệp trong lô bị từ chối (0 byte / PDF khóa mật khẩu / PDF hỏng) -> trả HTTP 400
    if (createdRecords.length === 0) {
      const rejectedSummary = rejectedFiles
        .map((item) => item.fileName)
        .join(', ')
        .slice(0, 160);

      await logActivity(
        req.user.MaNguoiDung,
        `Tải lên ${rejectedFiles.length} tệp số hóa bị từ chối: ${rejectedSummary}`.slice(0, 250),
        'Thất bại'
      );

      return res.status(400).json({
        status: 'ERROR',
        message:
          rejectedFiles.length === 1
            ? rejectedFiles[0].reason
            : `Không thể tiếp nhận ${rejectedFiles.length} tệp do tệp bị lỗi hoặc không hợp lệ.`,
        errors: rejectedFiles.map((item) => ({
          field: 'files',
          fileName: item.fileName,
          message: `"${item.fileName}": ${item.reason}`,
        })),
        rejectedFiles,
      });
    }

    // 2. Đẩy toàn bộ job hợp lệ vào hàng đợi BullMQ sau khi đã lưu an toàn vào DB
    for (const jobPayload of jobsToEnqueue) {
      await enqueueOcrJob(jobPayload);
    }

    // 3. Ghi Audit Log Fail-safe (dùng TenTepGoc, tuyệt đối không in UUID thô)
    const summaryNames = createdRecords
      .map((item) => item.TenTepGoc)
      .join(', ')
      .slice(0, 150);
    const auditAction =
      rejectedFiles.length > 0
        ? `Tải lên ${createdRecords.length} tệp số hóa OCR (bỏ qua ${rejectedFiles.length} tệp lỗi): ${summaryNames}`
        : `Tải lên ${createdRecords.length} tệp số hóa OCR: ${summaryNames}`;

    await logActivity(req.user.MaNguoiDung, auditAction.slice(0, 250), 'Thành công');

    return res.status(202).json({
      status: 'OK',
      message:
        rejectedFiles.length > 0
          ? `Đã tiếp nhận ${createdRecords.length} tệp vào hàng đợi OCR và bỏ qua ${rejectedFiles.length} tệp không hợp lệ.`
          : `Đã tiếp nhận ${createdRecords.length} tệp và đưa vào hàng đợi xử lý OCR.`,
      data: createdRecords,
      rejectedFiles,
    });
  } catch (error) {
    // Rollback toàn bộ tệp đã đẩy Cloudinary & bản ghi DB nếu lỗi hạ tầng giữa chừng
    await Promise.all(uploadedUrls.map((url) => deleteDocumentFileByUrl(url)));
    if (createdRecords.length > 0) {
      const ids = createdRecords.map((r) => r.MaVanBan);
      await pool
        .query('DELETE FROM VanBan WHERE MaVanBan IN (?)', [ids])
        .catch((rbErr) =>
          console.error('[uploadBatchVanBan Rollback DB Error]:', rbErr.message)
        );
    }

    await logActivity(
      req.user.MaNguoiDung,
      `Tải lên lô tệp số hóa thất bại: ${error.message}`.slice(0, 250),
      'Thất bại'
    );

    console.error('[uploadBatchVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tiếp nhận tệp vào hàng đợi OCR.',
    });
  } finally {
    // Stateless: Luôn xóa sạch tệp tạm trong backend/uploads/tmp/
    await cleanupTempFiles(files);
  }
};

/**
 * GET /api/van-ban/hang-doi
 * [Chặng 3A] Lấy danh sách hồ sơ hàng đợi OCR (mặc định 4 trạng thái chưa lưu trữ,
 * hỗ trợ ?status=..., ?page=1, ?limit=20) kèm bộ đếm tổng hợp counts theo từng trạng thái.
 */
exports.getHangDoiOcr = async (req, res) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const rawPage = req.query.page !== undefined ? Number(req.query.page) : 1;
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 20;

    const errors = [];
    if (rawStatus && !OCR_QUEUE_STATUSES.includes(rawStatus)) {
      errors.push({
        field: 'status',
        message: `Trạng thái lọc phải thuộc: ${OCR_QUEUE_STATUSES.join(', ')}.`,
      });
    }
    if (!Number.isInteger(rawPage) || rawPage < 1) {
      errors.push({ field: 'page', message: 'Tham số page phải là số nguyên >= 1.' });
    }
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
      errors.push({ field: 'limit', message: 'Tham số limit phải là số nguyên từ 1 đến 100.' });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Tham số truy vấn không hợp lệ.',
        errors,
      });
    }

    const page = rawPage;
    const limit = rawLimit;
    const offset = (page - 1) * limit;

    // 1. Lấy bộ đếm tổng hợp cho cả 4 trạng thái hàng đợi
    const [countRows] = await pool.query(
      `
      SELECT TrangThaiXuLy, COUNT(*) AS total
      FROM VanBan
      WHERE TrangThaiXuLy IN (?)
      GROUP BY TrangThaiXuLy
      `,
      [OCR_QUEUE_STATUSES]
    );

    const counts = {
      total: 0,
      'Đang chờ OCR': 0,
      'Đang xử lý': 0,
      'Chờ hậu kiểm': 0,
      Lỗi: 0,
    };

    for (const row of countRows) {
      if (Object.prototype.hasOwnProperty.call(counts, row.TrangThaiXuLy)) {
        counts[row.TrangThaiXuLy] = Number(row.total) || 0;
        counts.total += Number(row.total) || 0;
      }
    }

    // 2. Truy vấn danh sách theo trạng thái lọc (mặc định cả 4 trạng thái)
    const whereSql = rawStatus ? 'WHERE vb.TrangThaiXuLy = ?' : 'WHERE vb.TrangThaiXuLy IN (?)';
    const whereParams = rawStatus ? [rawStatus] : [OCR_QUEUE_STATUSES];

    const [[totalFilteredRow]] = await pool.query(
      `SELECT COUNT(*) AS totalItems FROM VanBan vb ${whereSql}`,
      whereParams
    );
    const totalItems = Number(totalFilteredRow?.totalItems) || 0;
    const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit);

    const [rows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.TenTepGoc,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.DuongDanTep,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        nd.HoTen AS TenNguoiTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      LEFT JOIN NguoiDung nd ON vb.MaNguoiDungTao = nd.MaNguoiDung
      ${whereSql}
      ORDER BY vb.NgayTao DESC
      LIMIT ? OFFSET ?
      `,
      [...whereParams, limit, offset]
    );

    return res.status(200).json({
      status: 'OK',
      data: rows,
      counts,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
      },
    });
  } catch (error) {
    console.error('[getHangDoiOcr Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tải danh sách hàng đợi OCR.',
    });
  }
};

/**
 * [Chặng 3C] Tạo nhãn định danh an toàn cho Nhật ký hoạt động (tuyệt đối không in UUID thô).
 */
function buildAuditDocLabel(soKyHieu, tenTepGoc) {
  return soKyHieu || tenTepGoc || 'Hồ sơ văn bản chưa đặt tên';
}

/**
 * GET /api/van-ban/:id/hau-kiem
 * [Chặng 3C] Lấy chi tiết 1 hồ sơ phục vụ màn hình đối chiếu hậu kiểm (chỉ VanThu).
 */
exports.getHauKiemById = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.NoiDungFullText,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        nd.HoTen AS TenNguoiTao,
        nd.TenDangNhap AS TaiKhoanNguoiTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      LEFT JOIN NguoiDung nd ON vb.MaNguoiDungTao = nd.MaNguoiDung
      WHERE vb.MaVanBan = ?
      `,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản cần hậu kiểm.',
      });
    }

    return res.status(200).json({
      status: 'OK',
      data: rows[0],
    });
  } catch (error) {
    console.error('[getHauKiemById Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tải hồ sơ hậu kiểm.',
    });
  }
};

/**
 * PUT /api/van-ban/:id/hau-kiem
 * [Chặng 3C] Lưu nháp hiệu đính (action='draft') hoặc Phê duyệt & Lưu trữ chính thức (action='approve').
 */
exports.hauKiemVanBan = async (req, res) => {
  const { id } = req.params;
  const {
    action,
    SoKyHieu,
    NgayBanHanh,
    CoQuanBanHanh,
    TrichYeu,
    MaLoai,
    NoiDungFullText,
  } = req.validatedBody;
  const isApprove = action === 'approve';

  try {
    // 1. Lấy bản ghi hiện tại (đủ các cột để bảo toàn trường không truyền lên khi lưu nháp)
    const [existingRows] = await pool.query(
      `
      SELECT
        MaVanBan,
        SoKyHieu,
        DATE_FORMAT(NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        CoQuanBanHanh,
        TrichYeu,
        MaLoai,
        NoiDungFullText,
        TenTepGoc,
        TrangThaiXuLy,
        ThongBaoLoi
      FROM VanBan
      WHERE MaVanBan = ?
      `,
      [id]
    );
    if (existingRows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }

    const existingDoc = existingRows[0];

    // 2. Kiểm soát máy trạng thái: chỉ hậu kiểm hồ sơ đang 'Chờ hậu kiểm' hoặc 'Lỗi'
    if (
      existingDoc.TrangThaiXuLy === 'Đang chờ OCR' ||
      existingDoc.TrangThaiXuLy === 'Đang xử lý'
    ) {
      return res.status(409).json({
        status: 'ERROR',
        message:
          'Hồ sơ đang được hệ thống nhận dạng OCR, vui lòng chờ hoàn tất trước khi hậu kiểm.',
      });
    }

    if (existingDoc.TrangThaiXuLy === 'Đã lưu trữ') {
      return res.status(409).json({
        status: 'ERROR',
        message: isApprove
          ? 'Hồ sơ này đã được phê duyệt lưu trữ chính thức. Nếu cần chỉnh sửa, vui lòng thao tác tại mục Tra cứu văn bản.'
          : 'Hồ sơ đã được phê duyệt lưu trữ chính thức, không thể lưu dưới dạng nháp.',
      });
    }

    // Ghép an toàn: giữ lại giá trị cũ nếu trường không truyền lên (undefined)
    const nextSoKyHieu = SoKyHieu !== undefined ? SoKyHieu : existingDoc.SoKyHieu;
    const nextNgayBanHanh = NgayBanHanh !== undefined ? NgayBanHanh : existingDoc.NgayBanHanh;
    const nextCoQuanBanHanh =
      CoQuanBanHanh !== undefined ? CoQuanBanHanh : existingDoc.CoQuanBanHanh;
    const nextTrichYeu = TrichYeu !== undefined ? TrichYeu : existingDoc.TrichYeu;
    const nextMaLoai = MaLoai !== undefined ? MaLoai : existingDoc.MaLoai;
    const nextNoiDungFullText =
      NoiDungFullText !== undefined ? NoiDungFullText : existingDoc.NoiDungFullText;

    // 3. Kiểm tra danh mục Loại văn bản nếu có chọn
    let tenLoaiVanBan = null;
    if (nextMaLoai) {
      const [loaiRows] = await pool.query(
        'SELECT MaLoai, TenLoaiVanBan FROM LoaiVanBan WHERE MaLoai = ?',
        [nextMaLoai]
      );
      if (loaiRows.length === 0) {
        return res.status(400).json({
          status: 'ERROR',
          message: 'Dữ liệu hậu kiểm không hợp lệ.',
          errors: [{ field: 'MaLoai', message: 'Loại văn bản đã chọn không tồn tại.' }],
        });
      }
      tenLoaiVanBan = loaiRows[0].TenLoaiVanBan;
    }

    // 4. Chống trùng Số ký hiệu với hồ sơ khác (không phân biệt hoa/thường)
    if (nextSoKyHieu) {
      const [dupRows] = await pool.query(
        'SELECT MaVanBan FROM VanBan WHERE LOWER(SoKyHieu) = LOWER(?) AND MaVanBan != ? LIMIT 1',
        [nextSoKyHieu, id]
      );
      if (dupRows.length > 0) {
        await logActivity(
          req.user.MaNguoiDung,
          `${isApprove ? 'Phê duyệt lưu trữ' : 'Lưu nháp hậu kiểm'} văn bản thất bại do trùng số ký hiệu: ${nextSoKyHieu}`,
          'Thất bại'
        );
        return res.status(409).json({
          status: 'ERROR',
          message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
          errors: [
            {
              field: 'SoKyHieu',
              message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
            },
          ],
        });
      }
    }

    // 5. Xác định trạng thái sau khi lưu & cập nhật nguyên tử (chống xung đột song song)
    const nextStatus = isApprove
      ? 'Đã lưu trữ'
      : existingDoc.TrangThaiXuLy === 'Lỗi'
        ? 'Lỗi'
        : 'Chờ hậu kiểm';
    const nextThongBaoLoi = isApprove ? null : existingDoc.ThongBaoLoi;

    const [updateResult] = await pool.query(
      `
      UPDATE VanBan
      SET
        SoKyHieu = ?,
        NgayBanHanh = ?,
        CoQuanBanHanh = ?,
        TrichYeu = ?,
        MaLoai = ?,
        NoiDungFullText = ?,
        TrangThaiXuLy = ?,
        ThongBaoLoi = ?
      WHERE MaVanBan = ? AND TrangThaiXuLy IN ('Chờ hậu kiểm', 'Lỗi')
      `,
      [
        nextSoKyHieu,
        nextNgayBanHanh,
        nextCoQuanBanHanh,
        nextTrichYeu,
        nextMaLoai,
        nextNoiDungFullText,
        nextStatus,
        nextThongBaoLoi,
        id,
      ]
    );

    if (updateResult.affectedRows === 0) {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Trạng thái hồ sơ vừa thay đổi bởi thao tác khác, vui lòng tải lại trang.',
      });
    }

    // 6. Ghi Nhật ký hoạt động (dùng SoKyHieu hoặc TenTepGoc, không dùng UUID thô)
    const docLabel = buildAuditDocLabel(
      nextSoKyHieu || existingDoc.SoKyHieu,
      existingDoc.TenTepGoc
    );
    const auditMessage = isApprove
      ? `Phê duyệt hậu kiểm và lưu trữ văn bản: ${docLabel}${tenLoaiVanBan ? ` (${tenLoaiVanBan})` : ''}`
      : `Lưu nháp hậu kiểm văn bản: ${docLabel}`;

    await logActivity(req.user.MaNguoiDung, auditMessage, 'Thành công');

    const [updatedRows] = await pool.query(
      `
      SELECT
        vb.MaVanBan,
        vb.SoKyHieu,
        DATE_FORMAT(vb.NgayBanHanh, '%Y-%m-%d') AS NgayBanHanh,
        vb.CoQuanBanHanh,
        vb.TrichYeu,
        vb.NoiDungFullText,
        vb.DuongDanTep,
        vb.TenTepGoc,
        vb.TrangThaiXuLy,
        vb.DoTinCayOCR,
        vb.ThongBaoLoi,
        vb.MaLoai,
        lvb.TenLoaiVanBan,
        vb.MaNguoiDungTao,
        nd.HoTen AS TenNguoiTao,
        vb.NgayTao,
        vb.NgayCapNhat
      FROM VanBan vb
      LEFT JOIN LoaiVanBan lvb ON vb.MaLoai = lvb.MaLoai
      LEFT JOIN NguoiDung nd ON vb.MaNguoiDungTao = nd.MaNguoiDung
      WHERE vb.MaVanBan = ?
      `,
      [id]
    );

    return res.status(200).json({
      status: 'OK',
      message: isApprove
        ? 'Đã phê duyệt hậu kiểm và lưu trữ văn bản chính thức.'
        : 'Đã lưu nháp thông tin hậu kiểm thành công.',
      data: updatedRows[0],
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      await logActivity(
        req.user.MaNguoiDung,
        `${isApprove ? 'Phê duyệt lưu trữ' : 'Lưu nháp hậu kiểm'} văn bản thất bại do trùng số ký hiệu: ${SoKyHieu || 'N/A'}`,
        'Thất bại'
      );
      return res.status(409).json({
        status: 'ERROR',
        message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
        errors: [
          {
            field: 'SoKyHieu',
            message: 'Số ký hiệu văn bản này đã tồn tại trong hệ thống.',
          },
        ],
      });
    }
    console.error('[hauKiemVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi lưu kết quả hậu kiểm văn bản.',
    });
  }
};

/**
 * POST /api/van-ban/:id/retry-ocr
 * [Chặng 3C] Đẩy lại hồ sơ ở trạng thái 'Chờ hậu kiểm' hoặc 'Lỗi' vào hàng đợi OCR.
 */
exports.retryOcr = async (req, res) => {
  try {
    const { id } = req.params;

    const [rows] = await pool.query(
      `
      SELECT
        MaVanBan, SoKyHieu, TenTepGoc, DuongDanTep,
        TrangThaiXuLy, DoTinCayOCR, ThongBaoLoi
      FROM VanBan
      WHERE MaVanBan = ?
      `,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        status: 'ERROR',
        message: 'Không tìm thấy hồ sơ văn bản.',
      });
    }

    const doc = rows[0];
    const docLabel = buildAuditDocLabel(doc.SoKyHieu, doc.TenTepGoc);

    // 1. Chặn đẩy trùng tác vụ khi đang chờ/đang xử lý OCR hoặc đã lưu trữ
    if (doc.TrangThaiXuLy === 'Đang chờ OCR' || doc.TrangThaiXuLy === 'Đang xử lý') {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Hồ sơ này đang nằm trong hàng đợi hoặc đang được xử lý OCR.',
      });
    }

    if (doc.TrangThaiXuLy === 'Đã lưu trữ') {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Không thể quét lại OCR cho hồ sơ đã được phê duyệt lưu trữ chính thức.',
      });
    }

    if (!doc.DuongDanTep) {
      return res.status(400).json({
        status: 'ERROR',
        message: 'Hồ sơ không có tệp văn bản gốc để thực hiện quét lại OCR.',
      });
    }

    // 2. Kiểm tra kết nối Redis trước khi cập nhật trạng thái
    if (!isOcrQueueReady()) {
      await logActivity(
        req.user.MaNguoiDung,
        `Quét lại OCR thất bại (hàng đợi Redis tạm gián đoạn): ${docLabel}`,
        'Thất bại'
      );
      return res.status(503).json({
        status: 'ERROR',
        message: 'Hệ thống hàng đợi xử lý OCR đang tạm gián đoạn. Vui lòng thử lại sau.',
      });
    }

    // 3. Reset nguyên tử về 'Đang chờ OCR' (chống bấm đúp đẩy 2 job trùng vào BullMQ)
    const [updateResult] = await pool.query(
      `
      UPDATE VanBan
      SET
        TrangThaiXuLy = 'Đang chờ OCR',
        ThongBaoLoi = NULL,
        DoTinCayOCR = NULL
      WHERE MaVanBan = ? AND TrangThaiXuLy IN ('Chờ hậu kiểm', 'Lỗi')
      `,
      [id]
    );

    if (updateResult.affectedRows === 0) {
      return res.status(409).json({
        status: 'ERROR',
        message: 'Hồ sơ vừa được đưa vào hàng đợi OCR bởi thao tác khác.',
      });
    }

    // 4. Đẩy lại tác vụ vào BullMQ (rollback trạng thái cũ nếu đẩy hàng đợi thất bại)
    try {
      await enqueueOcrJob({
        maVanBan: doc.MaVanBan,
        fileUrl: doc.DuongDanTep,
        mimeType: '',
        tenTepGoc: doc.TenTepGoc || doc.SoKyHieu || 'van-ban',
      });
    } catch (queueErr) {
      await pool
        .query(
          `
          UPDATE VanBan
          SET TrangThaiXuLy = ?, ThongBaoLoi = ?, DoTinCayOCR = ?
          WHERE MaVanBan = ?
          `,
          [doc.TrangThaiXuLy, doc.ThongBaoLoi, doc.DoTinCayOCR, id]
        )
        .catch((rbErr) =>
          console.error('[retryOcr Rollback DB Error]:', rbErr.message)
        );
      throw queueErr;
    }

    await logActivity(
      req.user.MaNguoiDung,
      `Quét lại OCR văn bản: ${docLabel}`,
      'Thành công'
    );

    return res.status(202).json({
      status: 'OK',
      message: 'Đã đưa hồ sơ trở lại hàng đợi nhận dạng OCR.',
      data: {
        MaVanBan: doc.MaVanBan,
        TenTepGoc: doc.TenTepGoc,
        TrangThaiXuLy: 'Đang chờ OCR',
        DoTinCayOCR: null,
        ThongBaoLoi: null,
      },
    });
  } catch (error) {
    console.error('[retryOcr Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi gửi yêu cầu quét lại OCR.',
    });
  }
};