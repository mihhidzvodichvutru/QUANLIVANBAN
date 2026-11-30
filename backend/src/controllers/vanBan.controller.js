const crypto = require('crypto');
const path = require('path');
const pool = require('../config/db');
const { uploadDocumentFile, deleteDocumentFileByUrl } = require('../config/cloudinary');
const { cleanupTempFile } = require('../middlewares/upload.middleware');
const { logActivity } = require('../services/auditLog.service');

/**
 * Dựng chuỗi truy vấn an toàn cho MySQL FULLTEXT IN BOOLEAN MODE.
 * Loại bỏ các toán tử đặc biệt tránh lỗi cú pháp SQL và gắn tiền tố +...* cho từng từ khóa.
 */
function buildBooleanFullTextQuery(rawKeyword) {
  const cleaned = rawKeyword
    .replace(/[+\-><()~*"@]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned
    .split(' ')
    .filter((token) => token.length >= 2)
    .slice(0, 10);

  if (tokens.length === 0) return '';
  return tokens.map((token) => `+${token}*`).join(' ');
}

/**
 * Tạo cặp tên tệp tải về (ASCII an toàn cho HTTP header + UTF-8 có dấu theo chuẩn RFC 5987).
 * Tránh lỗi ERR_INVALID_CHAR của Node.js khi SoKyHieu chứa chữ tiếng Việt như "NĐ-CP".
 */
function buildDownloadFileNames(soKyHieu, secureUrl, contentType = '') {
  const rawBase = String(soKyHieu || 'van-ban')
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
          '(MATCH(vb.SoKyHieu, vb.TrichYeu, vb.NoiDungFullText) AGAINST(? IN BOOLEAN MODE) OR vb.SoKyHieu LIKE ? OR vb.TrichYeu LIKE ? OR vb.CoQuanBanHanh LIKE ?)'
        );
        filterParams.push(booleanQuery, likePattern, likePattern, likePattern);
      } else {
        whereClauses.push(
          '(vb.SoKyHieu LIKE ? OR vb.TrichYeu LIKE ? OR vb.CoQuanBanHanh LIKE ?)'
        );
        filterParams.push(likePattern, likePattern, likePattern);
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
        vb.TrangThaiXuLy,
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
        vb.TrangThaiXuLy,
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
      'SELECT MaVanBan, SoKyHieu, DuongDanTep, TrangThaiXuLy FROM VanBan WHERE MaVanBan = ?',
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
    const { asciiFileName, utf8FileName } = buildDownloadFileNames(
      doc.SoKyHieu,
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

    // 4. Lưu bản ghi vào bảng VanBan (cột MaNguoiDungTao)
    const maVanBan = crypto.randomUUID();
    await pool.query(
      `
      INSERT INTO VanBan (
        MaVanBan, SoKyHieu, NgayBanHanh, CoQuanBanHanh,
        TrichYeu, NoiDungFullText, DuongDanTep, TrangThaiXuLy,
        ThongBaoLoi, MaLoai, MaNguoiDungTao
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `,
      [
        maVanBan,
        SoKyHieu,
        NgayBanHanh,
        CoQuanBanHanh,
        TrichYeu,
        NoiDungFullText,
        uploadedSecureUrl,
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
        vb.TrangThaiXuLy,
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
    // Rollback tệp trên Cloudinary nếu lưu CSDL thất bại
    if (uploadedSecureUrl) {
      await deleteDocumentFileByUrl(uploadedSecureUrl);
    }
    console.error('[createVanBan Error]:', error);
    return res.status(500).json({
      status: 'ERROR',
      message: 'Lỗi máy chủ khi tạo hồ sơ văn bản.',
    });
  } finally {
    // Luôn dọn tệp tạm cục bộ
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
      'SELECT MaVanBan, SoKyHieu, DuongDanTep FROM VanBan WHERE MaVanBan = ?',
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
          `Cập nhật văn bản ${existingDoc.SoKyHieu || id} thất bại do trùng số ký hiệu: ${updates.SoKyHieu}`,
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

    // 4. Nếu có tệp thay thế, đẩy lên Cloudinary
    if (req.file) {
      const uploadResult = await uploadDocumentFile(req.file.path);
      newUploadedUrl = uploadResult.secureUrl;
      updates.DuongDanTep = newUploadedUrl;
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

    // Xóa tệp cũ trên Cloudinary nếu đã thay thế thành công
    if (newUploadedUrl && existingDoc.DuongDanTep && existingDoc.DuongDanTep !== newUploadedUrl) {
      await deleteDocumentFileByUrl(existingDoc.DuongDanTep);
    }

    const updatedSoKyHieu = updates.SoKyHieu || existingDoc.SoKyHieu || id;
    await logActivity(
      req.user.MaNguoiDung,
      `Cập nhật văn bản: ${updatedSoKyHieu}`,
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
        vb.TrangThaiXuLy,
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
      'SELECT MaVanBan, SoKyHieu, DuongDanTep FROM VanBan WHERE MaVanBan = ?',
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

    await logActivity(
      req.user.MaNguoiDung,
      `Xóa văn bản: ${target.SoKyHieu || target.MaVanBan}`,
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