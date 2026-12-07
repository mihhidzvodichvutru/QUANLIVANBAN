'use strict';

// Đặt file này ở backend/src/scripts/ (hoặc cạnh parser trong backend/src/services/), rồi chạy:
//   node --test metadataParser.service.test.js
// So với bản parser khác:
//   PARSER_PATH=../services/metadataParser.old.js node --test metadataParser.service.test.js   (bash)
//   $env:PARSER_PATH="../services/metadataParser.old.js"; node --test metadataParser.service.test.js   (PowerShell)
//
// LƯU Ý: các mẫu OCR-A-03 / B-02 / C-02 / C-01 là văn bản OCR DỰNG LẠI từ output trong báo cáo
// metadata_tuning_2b-patched-v4.json, trừ test ghi "raw thật" (lấy từ chạy OCR thật trên split tuning).
// Chỉ dùng mẫu split `tuning`; KHÔNG đưa raw OCR của holdout vào đây trước khi Code Freeze (QĐ-03).

const test = require('node:test');
const assert = require('node:assert/strict');

// Tự tìm parser: cùng thư mục (đặt test cạnh parser) hoặc ../services (đặt test trong src/scripts).
// Có thể chỉ định thẳng bằng biến môi trường PARSER_PATH.
function loadParser() {
  const path = require('node:path');
  const candidates = [
    process.env.PARSER_PATH,
    path.join(__dirname, 'metadataParser.service.js'),
    path.join(__dirname, '..', 'services', 'metadataParser.service.js'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      return require(path.resolve(candidate));
    } catch (err) {
      if (err.code !== 'MODULE_NOT_FOUND') throw err; // lỗi cú pháp/thực thi trong parser: báo luôn
    }
  }
  throw new Error(`Không tìm thấy metadataParser.service.js. Đã thử:\n  - ${candidates.join('\n  - ')}`);
}

const parser = loadParser();
const { parseMetadataFromOcrText } = parser;

const MOTTO = 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM';
const SUB_MOTTO = 'Độc lập - Tự do - Hạnh phúc';
const header = (...rest) =>
  [`UBND THÀNH PHỐ HÀ NỘI ${MOTTO}`, `SỞ THÔNG TIN VÀ TRUYỀN THÔNG ${SUB_MOTTO}`, ...rest].join('\n');

function check(name, text, expected) {
  test(name, () => {
    const got = parseMetadataFromOcrText(text);
    for (const [field, value] of Object.entries(expected)) {
      assert.equal(got[field], value, `${field}`);
    }
  });
}

// ---- Các lỗi TrichYeu trong báo cáo 2B -----------------------------------

check(
  'OCR-A-03: ngày tháng PSM=3 ghép giữa dòng không được nuốt chữ của trích yếu',
  header(
    'Số: 12/HD-STTTT',
    'V/v Hướng dẫn triển khai số hóa hàng loạt văn Hà Nội, ngày 5 tháng 12 năm 2026',
    'bản hành chính năm 2026',
    'Kính gửi: Các phòng ban'
  ),
  {
    SoKyHieu: '12/HD-STTTT',
    NgayBanHanh: '2026-12-05',
    TrichYeu: 'Hướng dẫn triển khai số hóa hàng loạt văn bản hành chính năm 2026',
  }
);

check(
  'OCR-C-02: tiền tố "V/" (rụng chữ v) + ngày ghép giữa dòng',
  header(
    'Số: 31/CV-STTTT',
    'V/ Đề nghị bổ sung tài liệu mẫu kiểm chứng khả Hà Nội, ngày 5 tháng 12 năm 2026',
    'năng tự động xoay ảnh theo EXIF',
    'Kính gửi: Phòng Kỹ thuật'
  ),
  { TrichYeu: 'Đề nghị bổ sung tài liệu mẫu kiểm chứng khả năng tự động xoay ảnh theo EXIF' }
);

check(
  'OCR-B-02: "V/v" bị đọc thành "Ví" + trích yếu chứa cụm "công văn đến"',
  header(
    'Số: 22/CV-STTTT',
    'Hà Nội, ngày 5 tháng 12 năm 2026',
    'Ví Phối hợp đối chiếu danh mục công văn đến và chuẩn hóa dữ liệu lưu trữ quý III',
    'Kính gửi: Phòng Lưu trữ'
  ),
  {
    TrichYeu: 'Phối hợp đối chiếu danh mục công văn đến và chuẩn hóa dữ liệu lưu trữ quý III',
  }
);

// Raw OCR THẬT (tesseract.js 7, vie fast, PSM=3, 300 DPI) của OCR-B-02 trong split tuning:
// dấu "CÔNG VĂN ĐẾN" + dòng rác từ con dấu đỏ + "V/v" bị đọc thành "Vƒv".
// Lỗi "quý II" (đúng là "quý III") là lỗi OCR ký tự, parser không sửa được -> test khoá đúng output hiện tại.
check(
  'OCR-B-02 (raw thật): "Vƒv" + dòng rác "h z : b xyy z" không lọt vào trích yếu',
  [
    'CÔNG VĂN ĐẾN',
    'SỐ: 999/ĐẾN',
    '',
    '¬ h z : b xyy z Ngày: 25/11/2026',
    'BỘ GIAO THÔNG VẬN TẢI CỘNG HÒA XÃ HỘI CHỦ NGHĨA-VIỆT NAM',
    'CỤC ĐƯỜNG BỘ VIỆT NAM Độc lập - Tự do - Hạnh phúc',
    'Số: 3104/CĐBVN-VP Hà Nội, ngày 03 tháng 08 năm 2026',
    '',
    'Vƒv Phối hợp đối chiếu danh mục công văn đến',
    'và chuẩn hóa dữ liệu lưu trữ quý II',
    '',
    'Kính gửi: Các Khu Quản lý đường bộ và đơn vị trực thuộc',
  ].join('\n'),
  {
    SoKyHieu: '3104/CĐBVN-VP',
    NgayBanHanh: '2026-08-03',
    CoQuanBanHanh: 'CỤC ĐƯỜNG BỘ VIỆT NAM',
    TrichYeu: 'Phối hợp đối chiếu danh mục công văn đến và chuẩn hóa dữ liệu lưu trữ quý II',
  }
);

// Các giả thuyết cho OCR-C-01 (parser trả NULL). Chưa có raw OCR thật nên dựng 3 kịch bản:
const C01_TITLE = 'Về lịch họp giao ban nghiệm thu tiến độ số hóa văn bản hành chính tháng 11';

check(
  'OCR-C-01 (giả thuyết 1): tên loại văn bản mất dấu "THONG BAO"',
  header('Số: 09/TB-VP', 'THONG BAO', C01_TITLE),
  { TrichYeu: C01_TITLE }
);

check(
  'OCR-C-01 (giả thuyết 2): tên loại văn bản dính "Hà Nội, ngày ..."',
  header('Số: 09/TB-VP', 'THÔNG BÁO Hà Nội, ngày 5 tháng 12 năm 2026', C01_TITLE),
  { TrichYeu: C01_TITLE }
);

check(
  'OCR-C-01 (giả thuyết 3): không còn dòng tên loại văn bản, chỉ có dòng "Về ..."',
  header('Số: 09/TB-VP', C01_TITLE, 'Kính gửi: Các phòng ban'),
  { TrichYeu: C01_TITLE }
);

check(
  'OCR-C-01 (giả thuyết 4): chỉ còn Quốc hiệu + dòng "Về ..." (mất Số, ngày, tên loại VB)',
  [`VĂN PHÒNG ${MOTTO}`, `UBND THÀNH PHỐ HÀ NỘI ${SUB_MOTTO}`, C01_TITLE].join('\n'),
  { TrichYeu: C01_TITLE }
);

// ---- Hành vi cũ phải giữ nguyên ------------------------------------------

check(
  'Quyết định: giữ nguyên "văn bản đến" trong trích yếu, các trường khác không đổi',
  [
    `ỦY BAN NHÂN DÂN ${MOTTO}`,
    `THÀNH PHỐ HÀ NỘI ${SUB_MOTTO}`,
    'Số: 123/QĐ-UBND Hà Nội, ngày 05 tháng 03 năm 2025',
    'QUYẾT ĐỊNH',
    'Về việc ban hành quy chế quản lý văn bản đi, văn bản đến',
    'ỦY BAN NHÂN DÂN THÀNH PHỐ HÀ NỘI',
    'Căn cứ Luật Tổ chức chính quyền địa phương;',
  ].join('\n'),
  {
    SoKyHieu: '123/QĐ-UBND',
    NgayBanHanh: '2025-03-05',
    CoQuanBanHanh: 'ỦY BAN NHÂN DÂN THÀNH PHỐ HÀ NỘI',
    TrichYeu: 'Về việc ban hành quy chế quản lý văn bản đi, văn bản đến',
  }
);

check(
  'Công văn chuẩn có V/v',
  [
    `BỘ GIÁO DỤC VÀ ĐÀO TẠO ${MOTTO}`,
    `TRƯỜNG ĐẠI HỌC BÁCH KHOA ${SUB_MOTTO}`,
    'Số: 45/CV-ĐHBK Hà Nội, ngày 20 tháng 11 năm 2026',
    'V/v đề nghị cung cấp số liệu tuyển sinh',
    'Kính gửi: Vụ Kế hoạch - Tài chính',
  ].join('\n'),
  {
    SoKyHieu: '45/CV-ĐHBK',
    NgayBanHanh: '2026-11-20',
    CoQuanBanHanh: 'TRƯỜNG ĐẠI HỌC BÁCH KHOA',
    TrichYeu: 'đề nghị cung cấp số liệu tuyển sinh',
  }
);

check(
  'Dấu "CÔNG VĂN ĐẾN" in hoa ở góc trang vẫn bị gỡ',
  [
    'CÔNG VĂN ĐẾN Số: 88/ĐẾN',
    `SỞ NỘI VỤ TỈNH BẮC NINH ${MOTTO}`,
    'Số: 17/SNV-VP Bắc Ninh, ngày 3 tháng 12 năm 2026',
    'V/v Báo cáo tình hình số hóa hồ sơ',
    'Kính gửi: UBND tỉnh',
  ].join('\n'),
  {
    SoKyHieu: '17/SNV-VP',
    CoQuanBanHanh: 'SỞ NỘI VỤ TỈNH BẮC NINH',
    TrichYeu: 'Báo cáo tình hình số hóa hồ sơ',
  }
);

check(
  'Ngày tháng nằm trong nội dung trích yếu (không có địa danh) phải được giữ',
  header(
    'Số: 50/CV-STTTT',
    'V/v Họp giao ban ngày 12 tháng 11 năm 2026',
    'Kính gửi: Các phòng ban'
  ),
  { TrichYeu: 'Họp giao ban ngày 12 tháng 11 năm 2026' }
);

check(
  'Đầu vào dạng NFD (dấu tổ hợp) vẫn parse được',
  header('Số: 12/HD-STTTT', 'V/v Hướng dẫn số hóa hồ sơ điện tử', 'Kính gửi: Các phòng ban').normalize(
    'NFD'
  ),
  { SoKyHieu: '12/HD-STTTT', TrichYeu: 'Hướng dẫn số hóa hồ sơ điện tử' }
);

check('Chuỗi rỗng trả về toàn null', '', {
  SoKyHieu: null,
  NgayBanHanh: null,
  CoQuanBanHanh: null,
  TrichYeu: null,
});

// ---- Unit test các hàm nội bộ (bỏ qua nếu chạy với bản cũ) ---------------

const internals = parser.__internals;
if (internals) {
  test('địa danh không nuốt quá 4 từ viết hoa và không nuốt từ thường', () => {
    assert.equal(
      internals.stripInlineIssuanceDate('Hướng dẫn triển khai số hóa hàng loạt văn Hà Nội, ngày 5 tháng 12 năm 2026'),
      'Hướng dẫn triển khai số hóa hàng loạt văn'
    );
    assert.equal(
      internals.stripInlineIssuanceDate('lưu trữ quý III Thành phố Hồ Chí Minh, ngày 5 tháng 12 năm 2026 tiếp'),
      'lưu trữ quý III tiếp'
    );
  });

  test('"Vì vậy", "Ví dụ", "Vung Tàu", "VIỆN ..." không bị coi là tiền tố V/v', () => {
    for (const s of ['Vì vậy cần xem xét', 'Ví dụ như sau', 'Vung Tàu năm 2026', 'VIỆN KIỂM SÁT NHÂN DÂN']) {
      assert.equal(internals.matchVVPrefix(s), null, s);
    }
  });

  test('các dạng V/v méo đều nhận diện được', () => {
    for (const s of ['V/v Đề nghị', 'Vv Đề nghị', 'V/ Đề nghị', 'Ví Phối hợp', 'Vl Phối hợp', 'V/y Đề nghị']) {
      assert.notEqual(internals.matchVVPrefix(s), null, s);
    }
  });
}