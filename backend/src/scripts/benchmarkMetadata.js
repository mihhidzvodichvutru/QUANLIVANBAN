require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const { runOcrPipeline } = require('../services/ocr.service');
const { parseMetadataFromOcrText } = require('../services/metadataParser.service');

function parseArgs(argv) {
  const args = {
    split: 'tuning',
    tag: '2b-meta-eval',
    datasetDir: path.resolve(__dirname, '../../../ocr-dataset'),
    confirmCodeFreeze: false,
  };
  for (const raw of argv.slice(2)) {
    if (raw.startsWith('--split=')) args.split = raw.split('=')[1].trim().toLowerCase();
    else if (raw.startsWith('--tag=')) args.tag = raw.split('=')[1].trim();
    else if (raw.startsWith('--dataset=')) args.datasetDir = path.resolve(raw.split('=')[1].trim());
    else if (raw === '--confirm-code-freeze') args.confirmCodeFreeze = true;
  }
  return args;
}

function normalizeField(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('vi-VN');
}

function verifyHoldoutSeal(datasetDir) {
  const sealPath = path.join(datasetDir, 'holdout.sha256');
  if (!fs.existsSync(sealPath)) {
    throw new Error('Không tìm thấy tệp niêm phong ocr-dataset/holdout.sha256!');
  }
  const lines = fs
    .readFileSync(sealPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const [expectedHash, ...rest] = line.split(/\s+/);
    const relPath = rest.join(' ');
    const absPath = path.join(datasetDir, relPath);
    if (!fs.existsSync(absPath)) throw new Error(`Tệp holdout bị thiếu: ${relPath}`);
    const actualHash = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
    if (actualHash !== expectedHash) {
      throw new Error(`VI PHẠM NIÊM PHONG SHA-256 tại: ${relPath}`);
    }
  }
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

function startLocalDatasetServer(datasetDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const rel = decodeURIComponent((req.url || '/').replace(/^\/+/, ''));
        const abs = path.resolve(datasetDir, rel);
        if (!abs.startsWith(path.resolve(datasetDir)) || !fs.existsSync(abs)) {
          res.writeHead(404);
          return res.end('Not Found');
        }
        res.writeHead(200, { 'Content-Type': getMimeType(abs) });
        fs.createReadStream(abs).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(err.message);
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function toCsvValue(val) {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function saveCsv(filePath, headers, rows) {
  const lines = [headers.map(toCsvValue).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => toCsvValue(r[h])).join(','));
  }
  fs.writeFileSync(filePath, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
}

async function main() {
  const args = parseArgs(process.argv);

  if (args.split === 'holdout') {
    if (!args.confirmCodeFreeze) {
      console.error('CHẶN THEO QĐ-03: Chỉ chạy holdout ở Nhịp 3 với --confirm-code-freeze!');
      process.exit(1);
    }
    verifyHoldoutSeal(args.datasetDir);
  }

  const manifestPath = path.join(args.datasetDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const targets = manifest.samples.filter((s) => s.split === args.split);

  if (targets.length === 0) {
    throw new Error(`Không có mẫu nào thuộc split="${args.split}" trong manifest.json`);
  }

  const { server, baseUrl } = await startLocalDatasetServer(args.datasetDir);
  const rows = [];
  const fields = ['SoKyHieu', 'NgayBanHanh', 'CoQuanBanHanh', 'TrichYeu'];
  const stats = {
    SoKyHieu: { pass: 0, total: 0 },
    NgayBanHanh: { pass: 0, total: 0 },
    CoQuanBanHanh: { pass: 0, total: 0 },
    TrichYeu: { pass: 0, total: 0 },
  };

  try {
    for (let i = 0; i < targets.length; i++) {
      const sample = targets[i];
      const absFile = path.join(args.datasetDir, sample.filePath);
      const localUrl = `${baseUrl}/${sample.filePath.split(path.sep).join('/')}`;
      const mimeType = getMimeType(absFile);
      const fileName = path.basename(absFile);

      console.log(`[${i + 1}/${targets.length}] Đo metadata: ${sample.id} (${sample.group}) — ${fileName}`);
      const expected = sample.expectedMetadata;

      try {
        const ocrRes = await runOcrPipeline({ fileUrl: localUrl, mimeType, tenTepGoc: fileName });
        const predicted = parseMetadataFromOcrText(ocrRes.firstPageText);

        const matchFlags = {};
        for (const f of fields) {
          if (expected && Object.prototype.hasOwnProperty.call(expected, f)) {
            stats[f].total += 1;
            const isExact = normalizeField(predicted[f]) === normalizeField(expected[f]);
            if (isExact) stats[f].pass += 1;
            matchFlags[f] = isExact ? 'PASS' : 'FAIL';
          } else if (expected === null && sample.id === 'OCR-D-05') {
            stats[f].total += 1;
            const isNull = predicted[f] === null;
            if (isNull) stats[f].pass += 1;
            matchFlags[f] = isNull ? 'PASS_NULL' : 'FAIL_NOT_NULL';
          } else {
            matchFlags[f] = 'N/A';
          }
        }

        rows.push({
          id: sample.id,
          group: sample.group,
          docType: sample.docType || '',
          doTinCayOCR: ocrRes.doTinCayOCR,
          pred_SoKyHieu: predicted.SoKyHieu ?? 'NULL',
          gt_SoKyHieu: expected?.SoKyHieu ?? 'NULL',
          match_SoKyHieu: matchFlags.SoKyHieu,
          pred_NgayBanHanh: predicted.NgayBanHanh ?? 'NULL',
          gt_NgayBanHanh: expected?.NgayBanHanh ?? 'NULL',
          match_NgayBanHanh: matchFlags.NgayBanHanh,
          pred_CoQuanBanHanh: predicted.CoQuanBanHanh ?? 'NULL',
          gt_CoQuanBanHanh: expected?.CoQuanBanHanh ?? 'NULL',
          match_CoQuanBanHanh: matchFlags.CoQuanBanHanh,
          pred_TrichYeu: predicted.TrichYeu ?? 'NULL',
          gt_TrichYeu: expected?.TrichYeu ?? 'NULL',
          match_TrichYeu: matchFlags.TrichYeu,
        });

        console.log(
          `    -> SoKyHieu=${matchFlags.SoKyHieu} (${predicted.SoKyHieu}) | Ngay=${matchFlags.NgayBanHanh} (${predicted.NgayBanHanh}) | CoQuan=${matchFlags.CoQuanBanHanh} | TrichYeu=${matchFlags.TrichYeu}`
        );
      } catch (err) {
        console.log(`    -> ERROR (tệp lỗi biên): ${err.message}`);
        rows.push({
          id: sample.id,
          group: sample.group,
          docType: sample.docType || '',
          doTinCayOCR: 'ERROR',
          pred_SoKyHieu: err.message,
          gt_SoKyHieu: '',
          match_SoKyHieu: 'ERROR',
          pred_NgayBanHanh: '',
          gt_NgayBanHanh: '',
          match_NgayBanHanh: 'ERROR',
          pred_CoQuanBanHanh: '',
          gt_CoQuanBanHanh: '',
          match_CoQuanBanHanh: 'ERROR',
          pred_TrichYeu: '',
          gt_TrichYeu: '',
          match_TrichYeu: 'ERROR',
        });
      }
    }
  } finally {
    server.close();
  }

  const summaryTable = fields.map((f) => ({
    TruongDuLieu: f,
    SoMauDat: `${stats[f].pass}/${stats[f].total}`,
    FieldAccuracy: stats[f].total > 0 ? `${((stats[f].pass / stats[f].total) * 100).toFixed(2)}%` : 'N/A',
  }));

  console.log('\n=== TỔNG HỢP FIELD ACCURACY (EXACT MATCH) — NHÁNH 2B ===');
  console.table(summaryTable);

  const reportsDir = path.join(args.datasetDir, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const safeTag = args.tag.replace(/[^a-zA-Z0-9_-]/g, '_');
  const csvPath = path.join(reportsDir, `metadata_${args.split}_${safeTag}.csv`);
  const jsonPath = path.join(reportsDir, `metadata_${args.split}_${safeTag}.json`);

  if (rows.length > 0) {
    saveCsv(csvPath, Object.keys(rows[0]), rows);
  }
  fs.writeFileSync(jsonPath, JSON.stringify({ split: args.split, tag: args.tag, summaryTable, rows }, null, 2), 'utf8');
  console.log(`\nĐã xuất báo cáo Field Accuracy:\n  - CSV : ${csvPath}\n  - JSON: ${jsonPath}\n`);
}

main().catch((err) => {
  console.error('METADATA BENCHMARK ERROR:', err);
  process.exit(1);
});