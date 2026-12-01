// Cắt sạch từ cụm Quốc hiệu / Tiêu ngữ tới hết dòng (chịu được lỗi OCR sai chữ VIỆT NAM hoặc Tự đo)
const NATIONAL_MOTTO_TAIL_REGEX =
  /C[ỘOÔÒÓỌỒỐỔỖƠỜỚỞỠỢ]NG\s*H[ÒÓOÔỌỒỐỔỖƠỜỚỞỠỢ]A\s+X[ÃAÁÀẠẢÂẦẤẨẪẬ]\s+H[ỘOÔÒÓỌỒỐỔỖ]I.*$/giu;
const SUB_MOTTO_TAIL_REGEX =
  /[ĐD][ộoôòóọỏõồốổỗơờớởỡợ]c\s*l[ậaâáàạảãầấẩẫ]p\s*[-–—~_.,\s]*T[ựưứừửữúùủũụu]\s*[dđDĐ][oòóỏõọôồốổỗộ].*$/giu;
const LONG_DATE_INLINE_REGEX =
  /[^,\n]{0,40},?\s*ng[àaáảãạ]y\s*[0-9OoIl|]{1,2}\s*th[áaàảãạ]ng\s*[0-9OoIl|]{1,2}\s*n[ăaâáàảãạ]m\s*[0-9OoIl|]{3,4}.*$/giu;

const DOC_TYPE_HEADINGS = [
  'NGHỊ ĐỊNH',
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
];

// Dùng biên từ Unicode thay cho \b (vì \b trong JS chỉ hiểu ASCII, làm trượt SỞ, BỘ, CHÍNH PHỦ...)
const AGENCY_KEYWORD_REGEX =
  /(?<![A-Za-zÀ-ỹĐđ0-9])(BỘ|SỞ|ỦY\s*BAN|UỶ\s*BAN|UBND|HĐND|TRƯỜNG|ĐẠI\s*HỌC|HỌC\s*VIỆN|VĂN\s*PHÒNG|CHI\s*CỤC|TỔNG\s*CỤC|CỤC|VIỆN|PHÒNG|BAN\s*QUẢN\s*LÝ|BAN|HỘI\s*ĐỒNG|CHÍNH\s*PHỦ|QUỐC\s*HỘI|TÒA\s*ÁN|THANH\s*TRA|TRUNG\s*TÂM|BỆNH\s*VIỆN|CÔNG\s*TY|TẬP\s*ĐOÀN)(?![A-Za-zÀ-ỹĐđ0-9])/iu;

const BODY_START_REGEX =
  /^(?:Kính\s+gửi|Căn\s+cứ|Thực\s+hiện|Xét\s+đề\s+nghị|Điều\s+1\b|1\.\s)/iu;

function fixOcrDigits(raw) {
  return String(raw || '')
    .replace(/[OoQq]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/\s+/g, '');
}

function cleanLine(line) {
  return String(line || '')
    .replace(/[ \t]+/g, ' ')
    .replace(/^[\s\-–—_=|:;,.“”"'`~*]+|[\s\-–—_=|“”"'`~*]+$/g, '')
    .trim();
}

function stripRightColumnNoise(line) {
  return cleanLine(
    String(line || '')
      .replace(NATIONAL_MOTTO_TAIL_REGEX, '')
      .replace(SUB_MOTTO_TAIL_REGEX, '')
      .replace(LONG_DATE_INLINE_REGEX, '')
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

/**
 * Phát hiện dòng nhiễu OCR (chứa nhiều chấm/gạch/ký tự lạ như ": - ĐhnnqặẶcẶcc..:._.").
 */
function isGarbageOcrLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return true;
  if (/[._-]{3,}/.test(trimmed)) return true;

  const nonSpace = trimmed.replace(/\s+/g, '');
  const letters = nonSpace.match(/[A-Za-zÀ-ỹĐđ0-9]/g) || [];
  if (letters.length < 4) return true;

  return letters.length / nonSpace.length < 0.65;
}

/**
 * Nhận diện dòng tên loại văn bản (THÔNG BÁO, QUYẾT ĐỊNH...), bỏ qua rác dấu ngoặc/chấm cuối dòng
 * nhưng vẫn loại trừ "QUYẾT ĐỊNH:" ở phần thân văn bản.
 */
function isDocTypeHeadingLine(line) {
  const rawTrimmed = String(line || '').trim();
  if (!rawTrimmed || rawTrimmed.endsWith(':')) return false;

  const stripped = rawTrimmed
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('vi-VN');

  return DOC_TYPE_HEADINGS.some((heading) => stripped === heading);
}

/**
 * Lấy riêng vùng đầu trang (trước khi vào nội dung thân văn bản) để không bắt nhầm ngày trong điều khoản.
 */
function extractTopHeaderZone(headerBlock) {
  const lines = headerBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const zoneLines = [];
  for (let i = 0; i < Math.min(lines.length, 12); i += 1) {
    if (BODY_START_REGEX.test(lines[i])) break;
    zoneLines.push(lines[i]);
  }
  return zoneLines.join('\n');
}

/**
 * 1. Bóc Số ký hiệu văn bản (VD: 128/CV-ĐHGTVT, 45/QĐ-STTTT, 89/TB-VP).
 * Bỏ qua dấu công văn đến (.../ĐẾN) và cắt an toàn <= 50 ký tự.
 */
function extractSoKyHieu(headerBlock) {
  const regex =
    /(?:^|[\s\n])(?:S[ốổôóòo06]|Số)\s*[:.;]?\s*([0-9OoIl|]{1,6})\s*\/\s*([A-Za-zÀ-ỹ0-9Đđ_-]{2,25}(?:\/[A-Za-zÀ-ỹ0-9Đđ_-]{1,15})?)/giu;

  let match;
  while ((match = regex.exec(headerBlock)) !== null) {
    const numPart = fixOcrDigits(match[1]);
    const codePart = String(match[2] || '')
      .replace(/\s+/g, '')
      .replace(/[.,;]+$/, '');

    if (!/^\d{1,6}$/.test(numPart) || !codePart) continue;
    // Bỏ qua dấu "VĂN BẢN ĐẾN - Số: 304 / ĐẾN"
    if (/^[ĐD][ẾÊEÉÈẸ]N$/iu.test(codePart)) continue;

    const candidate = `${numPart}/${codePart}`.slice(0, 50);
    if (candidate.length >= 3) {
      return candidate;
    }
  }

  return null;
}

/**
 * 2. Bóc Ngày ban hành CHỈ trong vùng tiêu đề đầu trang, xác thực lịch thật qua Date.UTC.
 */
function extractNgayBanHanh(topHeaderZone) {
  const regex =
    /ng[àaáảãạ]y\s*([0-9OoIl|]{1,2})\s*th[áaàảãạ]ng\s*([0-9OoIl|]{1,2})\s*n[ăaâáàảãạ]m\s*([0-9OoIl|]{4})/giu;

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

/**
 * 3. Bóc Cơ quan ban hành ở phần tiêu đề trên cùng bên trái (sau khi cắt sạch Quốc hiệu/Tiêu ngữ).
 */
function extractCoQuanBanHanh(headerBlock, hasAdminCues) {
  if (!hasAdminCues) return null;

  const lines = headerBlock
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const candidates = [];

  for (let i = 0; i < Math.min(lines.length, 10); i += 1) {
    const rawLine = lines[i];

    if (
      /^(?:S[ốổôóòo06]|Số)\s*[:.;]/iu.test(rawLine) ||
      /^(?:V\/v|Kính\s+gửi|Căn\s+cứ)/iu.test(rawLine) ||
      isDocTypeHeadingLine(rawLine)
    ) {
      break;
    }

    const cleaned = stripRightColumnNoise(rawLine);
    if (!cleaned || cleaned.length < 4) continue;
    if (/^(?:S[ốổôóòo06]|Số)\s*[:.;]/iu.test(cleaned)) break;

    if (isMostlyUppercase(cleaned) && AGENCY_KEYWORD_REGEX.test(cleaned)) {
      candidates.push(cleaned);
    }
  }

  if (candidates.length === 0) return null;

  // Theo NĐ 30/2020: dòng cuối cùng trong cụm cơ quan bên trái là cơ quan ban hành trực tiếp.
  const issuingAgency = candidates[candidates.length - 1];
  return issuingAgency.slice(0, 255);
}

/**
 * 4. Bóc Trích yếu nội dung:
 * - Nhánh 1 (Công văn): dòng bắt đầu bằng "V/v" ở phần đầu.
 * - Nhánh 2 (Quyết định / Thông báo / Nghị định...): 1–3 dòng ngay dưới tên loại văn bản.
 */
function extractTrichYeu(headerBlock, hasAdminCues) {
  if (!hasAdminCues) return null;

  const lines = headerBlock.split('\n').map((l) => l.trim());

  const stopLineRegex =
    /^(?:Kính\s+gửi|Căn\s+cứ|Thực\s+hiện|Xét\s+đề\s+nghị|Điều\s+1|1\.|GIÁM\s+ĐỐC|HIỆU\s+TRƯỞNG|CHỦ\s+TỊCH|BỘ\s+TRƯỞNG|THỦ\s+TƯỚNG|CHÁNH\s+VĂN\s+PHÒNG|KT\.)/iu;

  // Nhánh 1: Dòng "V/v ..."
  for (let i = 0; i < Math.min(lines.length, 15); i += 1) {
    const line = lines[i];
    const vvMatch = line.match(/^(?:V\/v|V\/V)\s*[:.;-]?\s*(.+)$/u);
    if (vvMatch) {
      const parts = [cleanLine(vvMatch[1])];
      for (let j = i + 1; j < Math.min(lines.length, i + 3); j += 1) {
        const nextLine = cleanLine(lines[j]);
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
      const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
      if (joined.length >= 8) {
        return `V/v ${joined}`.slice(0, 1000);
      }
    }
  }

  // Nhánh 2: Dòng ngay dưới tên loại văn bản (QUYẾT ĐỊNH, THÔNG BÁO, NGHỊ ĐỊNH...)
  for (let i = 0; i < Math.min(lines.length, 20); i += 1) {
    if (!isDocTypeHeadingLine(lines[i])) continue;

    const parts = [];
    for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
      const rawNext = lines[j];
      if (!rawNext) {
        if (parts.length > 0) break;
        continue;
      }
      if (isGarbageOcrLine(rawNext)) {
        if (parts.length > 0) break;
        continue;
      }

      const nextLine = cleanLine(rawNext);
      if (
        !nextLine ||
        stopLineRegex.test(nextLine) ||
        isDocTypeHeadingLine(nextLine) ||
        (parts.length > 0 && isMostlyUppercase(nextLine))
      ) {
        break;
      }

      const cleanedPart = nextLine
        .replace(/VĂN\s+BẢN\s+ĐẾN/giu, '')
        .replace(/Số:\s*\d+\s*\/\s*ĐẾN/giu, '')
        .replace(/Ngày:\s*\d{1,2}\/\d{1,2}\/\d{2,4}/giu, '')
        .replace(/[:;,]+$/, '')
        .trim();

      if (cleanedPart && !isGarbageOcrLine(cleanedPart)) {
        parts.push(cleanedPart);
      }
      if (parts.length >= 3) break;
    }

    const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (joined.length >= 8) {
      return joined.slice(0, 1000);
    }
  }

  return null;
}

/**
 * Hàm tổng hợp bóc tách 4 trường siêu dữ liệu hành chính theo NĐ 30/2020/NĐ-CP.
 * Luôn bọc try/catch trả về null cho trường không khớp — tuyệt đối không làm crash Worker.
 */
function parseMetadataFromOcrText(rawText) {
  const emptyResult = {
    SoKyHieu: null,
    NgayBanHanh: null,
    CoQuanBanHanh: null,
    TrichYeu: null,
  };

  try {
    const normalized = String(rawText || '').replace(/\r\n?/g, '\n').trim();
    if (!normalized) return emptyResult;

    const headerBlock = normalized.slice(0, 2200);
    const topHeaderZone = extractTopHeaderZone(headerBlock);

    const SoKyHieu = extractSoKyHieu(topHeaderZone) || extractSoKyHieu(headerBlock);
    const NgayBanHanh = extractNgayBanHanh(topHeaderZone);

    const hasMotto =
      NATIONAL_MOTTO_TAIL_REGEX.test(topHeaderZone) || SUB_MOTTO_TAIL_REGEX.test(topHeaderZone);
    NATIONAL_MOTTO_TAIL_REGEX.lastIndex = 0;
    SUB_MOTTO_TAIL_REGEX.lastIndex = 0;

    const hasAdminCues = Boolean(hasMotto || SoKyHieu || NgayBanHanh);
    const CoQuanBanHanh = extractCoQuanBanHanh(headerBlock, hasAdminCues);
    const TrichYeu = extractTrichYeu(headerBlock, hasAdminCues);

    return {
      SoKyHieu,
      NgayBanHanh,
      CoQuanBanHanh,
      TrichYeu,
    };
  } catch (err) {
    console.error('[metadataParser Error]:', err.message);
    return emptyResult;
  }
}

module.exports = {
  parseMetadataFromOcrText,
};