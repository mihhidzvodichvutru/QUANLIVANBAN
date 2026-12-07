'use strict';

// ---------------------------------------------------------------------------
// Tiện ích chuẩn hoá tiếng Việt
// ---------------------------------------------------------------------------

/** Bỏ dấu, đ→D, IN HOA: dùng để so khớp chịu lỗi mất dấu của bản fast. */
function foldVi(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase();
}

/** Levenshtein cho chuỗi ngắn (tên loại văn bản). */
function editDistance(a, b) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// ---------------------------------------------------------------------------
// Quốc hiệu / Tiêu ngữ
// ---------------------------------------------------------------------------

// Cắt sạch từ cụm Quốc hiệu / Tiêu ngữ tới hết dòng
const NATIONAL_MOTTO_TAIL_REGEX =
  /C[ỘOÔÒÓỌỒỐỔỖƠỜỚỞỠỢ]NG\s*H[ÒÓOÔỌỒỐỔỖƠỜỚỞỠỢ]A\s+X[ÃAÁÀẠẢÂẦẤẨẪẬ]\s+H[ỘOÔÒÓỌỒỐỔỖ]I.*$/giu;
const SUB_MOTTO_TAIL_REGEX =
  /[ĐD][ộoôòóọỏõồốổỗơờớởỡợ]c\s*l[ậaâáàạảãầấẩẫ]p\s*[-–—~_.,\s]*T[ựưứừửữúùủũụu]\s*[dđDĐ][oòóỏõọôồốổỗộ].*$/giu;

// Bản dùng với .test() trên VÙNG HEADER NHIỀU DÒNG:
//  - bỏ cờ `g` (tránh lỗi lastIndex của regex toàn cục)
//  - thêm cờ `m`: nếu thiếu, `.*$` chỉ khớp ở dòng cuối của chuỗi nên Quốc hiệu nằm ở dòng
//    đầu không bao giờ được nhận ra -> mẫu mất "Số:"/ngày/tên loại VB bị trả NULL toàn bộ.
const NATIONAL_MOTTO_PROBE_REGEX = new RegExp(NATIONAL_MOTTO_TAIL_REGEX.source, 'imu');
const SUB_MOTTO_PROBE_REGEX = new RegExp(SUB_MOTTO_TAIL_REGEX.source, 'imu');

// ---------------------------------------------------------------------------
// Địa danh - ngày tháng ban hành
// ---------------------------------------------------------------------------

const DATE_CORE_SOURCE = String.raw`ng[àaáảãạ]y\s*[0-9OoIl|]{1,2}\s*th[áaàảãạ]ng\s*[0-9OoIl|]{1,2}\s*n[ăaâáàảãạ]m\s*[0-9OoIl|]{3,4}[.,;]?`;

// Địa danh: mỗi từ phải VIẾT HOA CHỮ ĐẦU và có chữ thường theo sau (Hà Nội, Hồ Chí Minh...).
// Cố ý KHÔNG dùng cờ `i` và KHÔNG cho phép từ toàn hoa ("III", "EXIF") hay từ thường
// để địa danh không bao giờ "nuốt" chữ của trích yếu.
const PLACE_MIXED_SOURCE = String.raw`(?:(?:Thành\s+phố|Thị\s+xã|TP\.?|Tp\.?)\s+)?\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){0,3}`;
// Dùng khi cả dòng chỉ gồm "địa danh, ngày..." nên có thể nới (cho phép HÀ NỘI)
const PLACE_ANY_CASE_SOURCE = String.raw`\p{Lu}[\p{L}.]*(?:\s+\p{Lu}[\p{L}.]*){0,4}`;

const DATE_SEARCH_REGEX = new RegExp(`${DATE_CORE_SOURCE}\\s*`, 'iu');
const DATE_TAIL_LINE_REGEX = new RegExp(`^(.*?)${DATE_CORE_SOURCE}\\s*$`, 'iu');
const PLACE_BEFORE_DATE_REGEX = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(${PLACE_MIXED_SOURCE})\s*,\s*$`,
  'u'
);
const PLACE_ONLY_REGEX = new RegExp(String.raw`^${PLACE_ANY_CASE_SOURCE}\s*,?$`, 'u');

/** Dòng chỉ gồm "Địa danh, ngày .. tháng .. năm ..". */
function isIssuanceDateLine(line) {
  const text = String(line || '').trim();
  const m = DATE_TAIL_LINE_REGEX.exec(text);
  if (!m) return false;
  const before = m[1].trim();
  return before === '' || PLACE_ONLY_REGEX.test(before);
}

/**
 * Xác định vị trí cắt trong `before` khi gặp cụm "ngày..tháng..năm.." đứng sau nó.
 * Trả về chỉ số cần cắt, hoặc -1 nếu cụm ngày đó là NỘI DUNG (vd "họp ngày 12 tháng 11
 * năm 2026" trong trích yếu) và phải giữ nguyên.
 */
function locateIssuancePrefix(before) {
  const trimmed = before.replace(/\s+$/, '');
  if (!trimmed) return 0;

  const placeMatch = PLACE_BEFORE_DATE_REGEX.exec(trimmed);
  if (placeMatch) return placeMatch.index;

  // Mất địa danh nhưng còn dấu phẩy: "..., ngày 5 tháng 12 năm 2026"
  if (/[,;]$/.test(trimmed)) return trimmed.replace(/[\s,;]+$/, '').length;

  // Dòng tên cơ quan IN HOA dính ngày tháng ở cuối
  if (isMostlyUppercase(trimmed)) return trimmed.length;

  return -1;
}

/** Gỡ cụm "địa danh, ngày..tháng..năm.." xen ngang dòng khi PSM=3 ghép cột. */
function stripInlineIssuanceDate(line) {
  let text = String(line || '');
  let searchFrom = 0;

  for (let guard = 0; guard < 4; guard += 1) {
    const m = DATE_SEARCH_REGEX.exec(text.slice(searchFrom));
    if (!m) break;

    const start = searchFrom + m.index;
    const end = start + m[0].length;
    const before = text.slice(0, start);
    const after = text.slice(end);

    const cut = locateIssuancePrefix(before);
    if (cut < 0) {
      searchFrom = end;
      continue;
    }

    const head = before.slice(0, cut).trimEnd();
    text = head ? `${head} ${after}` : after;
    searchFrom = head.length;
  }

  return text.trim();
}

// ---------------------------------------------------------------------------
// Dấu "Công văn đến" đóng khung ở góc đầu trang (HO-2A2B-03)
// ---------------------------------------------------------------------------
// Dấu đóng khung luôn IN HOA nên các regex bên dưới phân biệt hoa/thường:
// trước đây cờ `i` làm cụm "công văn đến" nằm trong trích yếu bị xoá mất (OCR-B-02).
const INCOMING_STAMP_TITLE_REGEX = /(?<![\p{L}\p{N}])(?:CÔNG\s+VĂN\s+ĐẾN|VĂN\s+BẢN\s+ĐẾN)(?![\p{L}\p{N}])/gu;
const INCOMING_STAMP_NUMBER_REGEX =
  /(?<![\p{L}\p{N}])S[ốổôóòoỐỔÔÓÒO06]\s*[:.;]?\s*[0-9OoIl|]{1,6}\s*\/\s*[ĐDđd][ẾÊEÉÈẸếêeéèẹ][Nn](?![\p{L}])/gu;
const INCOMING_STAMP_DATE_REGEX =
  /(?<![\p{L}\p{N}])Ng[àaáảãạ]y\s*[:.;]?\s*\d{1,2}\/\d{1,2}\/\d{2,4}/gu;

// ---------------------------------------------------------------------------
// Loại văn bản, cơ quan, thân văn bản
// ---------------------------------------------------------------------------

// Bổ sung NGHỊ QUYẾT và VĂN BẢN HỢP NHẤT (HO-2A2B-01)
const DOC_TYPE_HEADINGS = [
  'NGHỊ ĐỊNH',
  'NGHỊ QUYẾT',
  'QUYẾT ĐỊNH',
  'THÔNG TƯ',
  'THÔNG BÁO',
  'CHỈ THỊ',
  'KẾ HOẠCH',
  'BÁO CÁO',
  'TỜ TRÌNH',
  'CÔNG ĐIỆN',
  'CÔNG VĂN',
  'HƯỚNG DẪN',
  'QUY CHẾ',
  'BIÊN BẢN',
  'VĂN BẢN HỢP NHẤT',
];
const DOC_TYPE_HEADINGS_FOLDED = DOC_TYPE_HEADINGS.map(foldVi);

// Dùng biên từ Unicode, nới dung sai dấu nhẹ bản fast (HO-2A2B-02)
const AGENCY_KEYWORD_REGEX =
  /(?<![A-Za-zÀ-ỹĐđ0-9])(BỘ|SỞ|[ỦUƯ][ỶY]\s*B[AẠÁÀẢÃ]N|UBND|HĐND|TRƯỜNG|ĐẠI\s*HỌC|HỌC\s*VIỆN|VĂN\s*PHÒNG|CHI\s*CỤC|TỔNG\s*CỤC|CỤC|VIỆN|PHÒNG|BAN\s*QUẢN\s*LÝ|BAN\s*CHỈ\s*ĐẠO|BAN|HỘI\s*ĐỒNG|CHÍNH\s*PHỦ|QUỐC\s*HỘI|TÒA\s*ÁN|THANH\s*TRA|TRUNG\s*TÂM|BỆNH\s*VIỆN|CÔNG\s*TY|TẬP\s*ĐOÀN)(?![A-Za-zÀ-ỹĐđ0-9])/iu;

// Chỉ nối các từ bổ nghĩa địa danh/tên gọi, KHÔNG nối các đơn vị độc lập như CỤC/PHÒNG/BAN
// Lưu ý: dùng (?![\p{L}\p{N}]) thay cho \b — \b của JS không coi chữ có dấu (Ố, Ã, Ơ...) là
// ký tự từ nên "THÀNH PHỐ", "THỊ XÃ", "XÃ", "CẦN THƠ" trước đây không bao giờ khớp.
const AGENCY_CONTINUATION_REGEX =
  /^(?:THÀNH\s+PHỐ|TỈNH|QUẬN|HUYỆN|THỊ\s+XÃ|PHƯỜNG|XÃ|HỘI\s+ĐỒNG|NHÂN\s+DÂN|QUỐC\s+GIA|VIỆT\s+NAM|HÀ\s+NỘI|HỒ\s+CHÍ\s+MINH|ĐÀ\s+NẴNG|HẢI\s+PHÒNG|CẦN\s+THƠ)(?![\p{L}\p{N}])/iu;

const BODY_START_REGEX =
  /^(?:Kính\s+gửi|Căn\s+cứ|Thực\s+hiện|Xét\s+đề\s+nghị|Xét\s+Tờ\s+trình|Theo\s+đề\s+nghị|Tại\s+phiên\s+họp|Điều\s+\d+\b|1\.\s|Nơi\s+nhận)/iu;

const SO_LINE_REGEX = /^(?:S[ốổôóòo06]|SỐ|Số)\s*[:.;]/iu;

// ---------------------------------------------------------------------------
// Tiền tố "V/v"
// ---------------------------------------------------------------------------

// Tiền tố "V/v" chịu lỗi dấu thanh/ký tự. Phải kết thúc bằng khoảng trắng, dấu câu hoặc
// chữ hoa dính liền để không bắt nhầm các dòng bắt đầu bằng "Vung", "Vua"...
const VV_STRONG_REGEX =
  /^\s*(?:[Vv]\s*[\/\\|1lI7\-_.;:'’~!]\s*[vVwWuUyY]|[Vv][iIl1|]?[vwu]|V[ƒfF][vwuyY])(?=[\s:.;-]|\p{Lu}|$)\s*[:.;-]?\s*(\S.*)$/u;

// Dạng bị rụng một ký tự: "V/ Đề nghị", "Ví Phối hợp", "Vl Đề nghị".
// Chỉ nhận khi phần còn lại bắt đầu bằng chữ HOA (loại "Vì vậy...", "Ví dụ...") và
// dòng không phải toàn chữ hoa (loại tên cơ quan như "VIỆN ...").
const VV_WEAK_REGEX =
  /^\s*(?:V\s*[\/\\|]\s*|V[íìỉĩịiIl1|!]\s+)[:.;-]?\s*(\p{Lu}.*)$/u;

/** Trả về { kind, rest } nếu dòng bắt đầu bằng tiền tố V/v, ngược lại null. */
function matchVVPrefix(line, { allowWeak = true } = {}) {
  const text = String(line || '');
  const strong = text.match(VV_STRONG_REGEX);
  if (strong) return { kind: 'strong', rest: strong[1] };

  if (allowWeak && !isMostlyUppercase(text)) {
    const weak = text.match(VV_WEAK_REGEX);
    if (weak) return { kind: 'weak', rest: weak[1] };
  }
  return null;
}

/** Bỏ tiền tố V/v (kể cả dạng méo) ở đầu một đoạn trích yếu. */
function stripLeadingVV(text) {
  const m = matchVVPrefix(text);
  return m ? cleanLine(m.rest) : text;
}

// ---------------------------------------------------------------------------
// Làm sạch dòng
// ---------------------------------------------------------------------------

function fixOcrDigits(raw) {
  return String(raw || '')
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/\s+/g, '');
}

function cleanLine(line) {
  return String(line || '')
    .replace(/\p{Cf}/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/^[\s\-–—_=|:;,.“”"'`~*]+|[\s\-–—_=|“”"'`~*]+$/g, '')
    .trim();
}

function stripRightColumnNoise(line) {
  const text = stripInlineIssuanceDate(
    String(line || '').replace(NATIONAL_MOTTO_TAIL_REGEX, '').replace(SUB_MOTTO_TAIL_REGEX, '')
  );

  return cleanLine(
    text
      .replace(INCOMING_STAMP_TITLE_REGEX, ' ')
      .replace(INCOMING_STAMP_NUMBER_REGEX, ' ')
      .replace(INCOMING_STAMP_DATE_REGEX, ' ')
  );
}

function isMostlyUppercase(text) {
  const letters = String(text || '').match(/[A-Za-zÀ-ỹĐđ]/g) || [];
  if (letters.length < 4) return false;
  const upperCount = letters.filter(
    (ch) => ch === ch.toLocaleUpperCase('vi-VN') && ch !== ch.toLocaleLowerCase('vi-VN')
  ).length;
  return upperCount / letters.length >= 0.78;
}

function isGarbageOcrLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return true;
  if (/[._-]{3,}/.test(trimmed)) return true;

  const nonSpace = trimmed.replace(/\s+/g, '');
  const letters = nonSpace.match(/[A-Za-zÀ-ỹĐđ0-9]/g) || [];
  if (letters.length < 4) return true;

  // Rác OCR từ con dấu đỏ / nền nhiễu: toàn mảnh 1-3 ký tự ("¬ h z : b xyy z"), không có từ thật nào
  const tokens = trimmed.split(/\s+/);
  if (
    tokens.length >= 4 &&
    tokens.every((t) => (t.match(/[A-Za-zÀ-ỹĐđ0-9]/g) || []).length <= 3)
  ) {
    return true;
  }

  return letters.length / nonSpace.length < 0.65;
}

function matchesDocTypeHeading(text) {
  const stripped = String(text || '')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ');
  if (!stripped) return false;

  // So khớp không dấu để chịu lỗi mất dấu ("THONG BAO"); với tên đủ dài cho phép sai 1 ký tự.
  const folded = foldVi(stripped);
  return DOC_TYPE_HEADINGS_FOLDED.some(
    (heading) =>
      folded === heading ||
      (heading.length >= 8 &&
        Math.abs(folded.length - heading.length) <= 1 &&
        editDistance(folded, heading) <= 1)
  );
}

function isDocTypeHeadingLine(line) {
  const rawTrimmed = String(line || '').trim();
  if (!rawTrimmed || rawTrimmed.endsWith(':')) return false;

  // Thử cả dòng gốc lẫn dòng đã gỡ nhiễu cột phải (tên loại VB hay bị ghép với "Hà Nội, ngày ...")
  return matchesDocTypeHeading(rawTrimmed) || matchesDocTypeHeading(stripRightColumnNoise(rawTrimmed));
}

function hasWeakAdminCue(headerBlock) {
  const lines = headerBlock.split('\n').slice(0, 30);
  const folded = foldVi(lines.join('\n'));

  if (
    /CONG\s*HOA\s*XA\s*HOI|DOC\s*LAP\s*[-–—~_.,\s]*TU\s*DO|HANH\s*PHUC/.test(folded) ||
    /(?:^|\n)\s*(?:KINH\s+GUI|NOI\s+NHAN)\b/.test(folded)
  ) {
    return true;
  }

  return lines.some((l) => matchVVPrefix(stripRightColumnNoise(l), { allowWeak: false }) !== null);
}

// ---------------------------------------------------------------------------
// Trích xuất từng trường
// ---------------------------------------------------------------------------

function extractTopHeaderZone(headerBlock) {
  const lines = headerBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const zoneLines = [];
  for (let i = 0; i < Math.min(lines.length, 16); i += 1) {
    if (BODY_START_REGEX.test(lines[i])) break;
    zoneLines.push(lines[i]);
  }
  return zoneLines.join('\n');
}

function extractSoKyHieu(headerBlock) {
  const regex =
    /(?:^|[\s\n])(?:S[ốổôóòo06]|SỐ|Số)\s*[:.;]?\s*([0-9OoIl|]{1,6})\s*\/\s*([A-Za-zÀ-ỹ0-9Đđ_-]{2,25}(?:\/[A-Za-zÀ-ỹ0-9Đđ_-]{1,15})?)/giu;

  let match;
  while ((match = regex.exec(headerBlock)) !== null) {
    const numPart = fixOcrDigits(match[1]);
    const codePart = String(match[2] || '')
      .replace(/\s+/g, '')
      .replace(/[.,;]+$/, '');

    if (!/^\d{1,6}$/.test(numPart) || !codePart) continue;
    if (/^[ĐD][ẾÊEÉÈẸ]N$/iu.test(codePart)) continue;

    const candidate = `${numPart}/${codePart}`.slice(0, 50);
    if (candidate.length >= 3) {
      return candidate;
    }
  }

  return null;
}

function extractNgayBanHanh(topHeaderZone) {
  const regex =
    /(?:^|\n|,\s*)ng[àaáảãạ]y\s*([0-9OoIl|]{1,2})\s*th[áaàảãạ]ng\s*([0-9OoIl|]{1,2})\s*n[ăaâáàảãạ]m\s*([0-9OoIl|]{4})/giu;

  let match;
  while ((match = regex.exec(topHeaderZone)) !== null) {
    const day = Number(fixOcrDigits(match[1]));
    const month = Number(fixOcrDigits(match[2]));
    const year = Number(fixOcrDigits(match[3]));

    if (
      !Number.isInteger(day) ||
      !Number.isInteger(month) ||
      !Number.isInteger(year) ||
      year < 1945 ||
      year > 2100 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      continue;
    }

    const utcDate = new Date(Date.UTC(year, month - 1, day));
    if (
      utcDate.getUTCFullYear() === year &&
      utcDate.getUTCMonth() === month - 1 &&
      utcDate.getUTCDate() === day
    ) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return `${year}-${mm}-${dd}`;
    }
  }

  return null;
}

function extractCoQuanBanHanh(headerBlock, hasAdminCues) {
  if (!hasAdminCues) return null;

  const lines = headerBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const candidates = [];

  for (let i = 0; i < Math.min(lines.length, 14); i += 1) {
    const rawLine = lines[i];

    if (
      BODY_START_REGEX.test(rawLine) ||
      matchVVPrefix(rawLine, { allowWeak: false }) ||
      isDocTypeHeadingLine(rawLine)
    ) {
      break;
    }

    if (SO_LINE_REGEX.test(rawLine) || isIssuanceDateLine(rawLine)) {
      continue;
    }

    const cleaned = stripRightColumnNoise(rawLine);
    if (!cleaned || cleaned.length < 4 || isGarbageOcrLine(cleaned)) continue;
    if (SO_LINE_REGEX.test(cleaned)) continue;

    if (isMostlyUppercase(cleaned) && AGENCY_KEYWORD_REGEX.test(cleaned)) {
      let fullAgency = cleaned;

      if (i + 1 < Math.min(lines.length, 14)) {
        const nextRaw = lines[i + 1];
        if (
          !BODY_START_REGEX.test(nextRaw) &&
          !isDocTypeHeadingLine(nextRaw) &&
          !SO_LINE_REGEX.test(nextRaw)
        ) {
          const nextCleaned = stripRightColumnNoise(nextRaw);
          if (
            nextCleaned &&
            nextCleaned.length >= 4 &&
            !isGarbageOcrLine(nextCleaned) &&
            isMostlyUppercase(nextCleaned) &&
            AGENCY_CONTINUATION_REGEX.test(nextCleaned)
          ) {
            fullAgency = `${cleaned} ${nextCleaned}`.replace(/\s+/g, ' ').trim();
            i += 1;
          }
        }
      }

      candidates.push(fullAgency);
    }
  }

  if (candidates.length === 0) return null;
  return candidates[candidates.length - 1].slice(0, 255);
}

const TRICH_YEU_STOP_LINE_REGEX =
  /^(?:Kính\s+gửi|Căn\s+cứ|Thực\s+hiện|Xét\s+đề\s+nghị|Xét\s+Tờ\s+trình|Theo\s+đề\s+nghị|Tại\s+phiên\s+họp|Điều\s+\d+\b|1\.|Nơi\s+nhận|(?:Chính\s+phủ|Bộ\s+trưởng|Thủ\s+tướng|Chủ\s+tịch|Giám\s+đốc|Hiệu\s+trưởng|Phòng\s+[^\n]{2,40}|Sở\s+[^\n]{2,40}|Cục\s+[^\n]{2,40}|Ủy\s+ban\s+[^\n]{2,40})\s+(?:ban\s+hành|thông\s+báo|hướng\s+dẫn|đề\s+nghị|quyết\s+định)(?![\p{L}\p{N}])|GIÁM\s+ĐỐC|HIỆU\s+TRƯỞNG|CHỦ\s+TỊCH|BỘ\s+TRƯỞNG|THỦ\s+TƯỚNG|CHÁNH\s+VĂN\s+PHÒNG|KT\.)/iu;

const joinParts = (parts) => parts.join(' ').replace(/\s+/g, ' ').trim();

function extractTrichYeu(headerBlock, hasAdminCues, trace) {
  if (!hasAdminCues) return null;

  const lines = headerBlock.split('\n').map((l) => l.trim());
  const stopLineRegex = TRICH_YEU_STOP_LINE_REGEX;
  const done = (branch, joined) => {
    if (trace) trace.branch = branch;
    return joined.slice(0, 1000);
  };

  // Nhánh 1: Dòng "V/v ..." (kể cả dạng méo "V/", "Ví")
  for (let i = 0; i < Math.min(lines.length, 18); i += 1) {
    if (BODY_START_REGEX.test(lines[i])) break;

    const cleanedCandidate = stripRightColumnNoise(lines[i]);
    if (!cleanedCandidate) continue;

    const vvMatch = matchVVPrefix(cleanedCandidate);
    if (vvMatch) {
      const firstPart = cleanLine(vvMatch.rest);
      const parts = firstPart ? [firstPart] : [];

      for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
        const rawNext = lines[j];
        if (!rawNext || rawNext.trim().endsWith(':')) break;
        if (isIssuanceDateLine(rawNext)) continue;

        const nextLine = stripRightColumnNoise(rawNext);
        if (
          !nextLine ||
          isGarbageOcrLine(nextLine) ||
          stopLineRegex.test(nextLine) ||
          isDocTypeHeadingLine(nextLine) ||
          isMostlyUppercase(nextLine)
        ) {
          break;
        }
        parts.push(nextLine);
      }

      const joined = joinParts(parts);
      if (joined.length >= 8) return done('vv', joined);
    }
  }

  // Nhánh 2: Dòng ngay dưới tên loại văn bản
  for (let i = 0; i < Math.min(lines.length, 24); i += 1) {
    if (!isDocTypeHeadingLine(lines[i])) continue;

    const parts = [];
    for (let j = i + 1; j < Math.min(lines.length, i + 7); j += 1) {
      const rawNext = lines[j];
      if (!rawNext) {
        if (parts.length > 0) break;
        continue;
      }

      if (isIssuanceDateLine(rawNext)) continue;
      if (rawNext.trim().endsWith(':')) break;

      let cleanedPart = stripRightColumnNoise(rawNext).replace(/[:;,]+$/, '').trim();
      if (parts.length === 0) cleanedPart = stripLeadingVV(cleanedPart);
      if (!cleanedPart) {
        if (parts.length > 0) break;
        continue;
      }

      if (
        isGarbageOcrLine(cleanedPart) ||
        stopLineRegex.test(cleanedPart) ||
        isDocTypeHeadingLine(cleanedPart) ||
        (parts.length > 0 && isMostlyUppercase(cleanedPart))
      ) {
        break;
      }

      parts.push(cleanedPart);
      if (parts.length >= 3) break;
    }

    const joined = joinParts(parts);
    if (joined.length >= 8) return done('heading', joined);
  }

  // Nhánh 3 (Dự phòng Công văn): Khi có "Kính gửi:" nhưng tiền tố "V/v" bị mờ/mất
  const kinhGuiIdx = lines.findIndex((l) => /^Kính\s+gửi\b/iu.test(l));
  if (kinhGuiIdx > 0) {
    const soIdx = lines.findIndex((l) => SO_LINE_REGEX.test(l));
    const startIdx = soIdx >= 0 && soIdx < kinhGuiIdx ? soIdx + 1 : 0;
    const parts = [];

    for (let j = startIdx; j < kinhGuiIdx; j += 1) {
      const rawNext = lines[j];
      if (!rawNext || isIssuanceDateLine(rawNext)) continue;
      if (SO_LINE_REGEX.test(rawNext)) continue;

      let cleanedPart = stripRightColumnNoise(rawNext)
        .replace(/^[^\p{L}\p{N}]{1,4}\s*/u, '')
        .trim();
      if (parts.length === 0) cleanedPart = stripLeadingVV(cleanedPart);

      if (
        !cleanedPart ||
        isGarbageOcrLine(cleanedPart) ||
        isMostlyUppercase(cleanedPart) ||
        isDocTypeHeadingLine(cleanedPart) ||
        stopLineRegex.test(cleanedPart)
      ) {
        continue;
      }

      parts.push(cleanedPart);
      if (parts.length >= 3) break;
    }

    const joined = joinParts(parts);
    if (joined.length >= 8) return done('kinh-gui', joined);
  }

  // Nhánh 4 (Dự phòng): dòng mở đầu bằng "Về ..." khi tên loại VB bị hỏng/mất
  // (Nghị quyết, Thông báo... thường ghi "Về việc ...", "Về lịch họp ...")
  for (let i = 0; i < Math.min(lines.length, 20); i += 1) {
    if (BODY_START_REGEX.test(lines[i])) break;

    const cleanedStart = stripRightColumnNoise(lines[i]);
    if (!/^Về\s+\S/u.test(cleanedStart) || isMostlyUppercase(cleanedStart)) continue;

    const parts = [cleanedStart];
    for (let j = i + 1; j < Math.min(lines.length, i + 3); j += 1) {
      const rawNext = lines[j];
      if (!rawNext || rawNext.trim().endsWith(':') || isIssuanceDateLine(rawNext)) break;

      const nextLine = stripRightColumnNoise(rawNext);
      if (
        !nextLine ||
        isGarbageOcrLine(nextLine) ||
        stopLineRegex.test(nextLine) ||
        isDocTypeHeadingLine(nextLine) ||
        isMostlyUppercase(nextLine)
      ) {
        break;
      }
      parts.push(nextLine);
    }

    const joined = joinParts(parts);
    if (joined.length >= 8) return done('ve', joined);
  }

  return null;
}

// ---------------------------------------------------------------------------
// Điểm vào
// ---------------------------------------------------------------------------

/**
 * @param {string} rawText  Văn bản OCR thô.
 * @param {{debug?: boolean}} [options]  debug=true: thêm `_debug` (các tín hiệu nhận diện,
 *   nhánh trích yếu đã dùng) vào kết quả để dò lỗi trên mẫu cụ thể.
 */
function parseMetadataFromOcrText(rawText, options = {}) {
  const emptyResult = {
    SoKyHieu: null,
    NgayBanHanh: null,
    CoQuanBanHanh: null,
    TrichYeu: null,
  };

  try {
    // NFC: các regex bên dưới dùng ký tự dựng sẵn; OCR đôi khi trả về dạng tổ hợp (NFD)
    const normalized = String(rawText || '').normalize('NFC').replace(/\r\n?/g, '\n').trim();
    if (!normalized) return emptyResult;

    const headerBlock = normalized.slice(0, 2200);
    const topHeaderZone = extractTopHeaderZone(headerBlock);

    const SoKyHieu = extractSoKyHieu(topHeaderZone) || extractSoKyHieu(headerBlock);
    const NgayBanHanh = extractNgayBanHanh(topHeaderZone);

    const hasMotto =
      NATIONAL_MOTTO_PROBE_REGEX.test(topHeaderZone) || SUB_MOTTO_PROBE_REGEX.test(topHeaderZone);

    const hasDocHeading = headerBlock
      .split('\n')
      .slice(0, 24)
      .some((line) => isDocTypeHeadingLine(line));

    const strongCues = Boolean(hasMotto || SoKyHieu || NgayBanHanh || hasDocHeading);
    const hasAdminCues = strongCues || hasWeakAdminCue(headerBlock);

    const trace = options.debug ? {} : null;
    const CoQuanBanHanh = extractCoQuanBanHanh(headerBlock, hasAdminCues);
    const TrichYeu = extractTrichYeu(headerBlock, hasAdminCues, trace);

    const result = {
      SoKyHieu,
      NgayBanHanh,
      CoQuanBanHanh,
      TrichYeu,
    };

    if (options.debug) {
      result._debug = {
        hasMotto,
        hasDocHeading,
        hasAdminCues,
        adminCueSource: strongCues ? 'strong' : hasAdminCues ? 'weak' : 'none',
        trichYeuBranch: trace.branch || null,
      };
    }

    return result;
  } catch (err) {
    console.error('[metadataParser Error]:', err.message);
    return emptyResult;
  }
}

module.exports = {
  parseMetadataFromOcrText,
  // Chỉ để test / dò lỗi
  __internals: {
    stripRightColumnNoise,
    stripInlineIssuanceDate,
    isIssuanceDateLine,
    matchVVPrefix,
    isDocTypeHeadingLine,
  },
};