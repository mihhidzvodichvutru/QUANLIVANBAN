require('dotenv').config();
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const ocrService = require('../services/ocr.service');
const imagePreprocessService = require('../services/imagePreprocess.service');

// ============================================================================
// 1. PARSE CLI ARGS
// ============================================================================
function parseArgs(argv) {
  const args = {
    split: 'tuning',
    tag: 'baseline',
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

// ============================================================================
// 2. CHUẨN HÓA VĂN BẢN & TÍNH CER / WER (LEVENSHTEIN CHÍNH XÁC 2 HÀNG)
// ============================================================================
function normalizeForEval(text) {
  return String(text || '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/\n+/g, ' ')
    .trim();
}

function levenshtein(seqA, seqB) {
  const n = seqA.length;
  const m = seqB.length;
  if (n === 0) return m;
  if (m === 0) return n;

  let prev = new Int32Array(m + 1);
  let curr = new Int32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;

  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const ai = seqA[i - 1];
    for (let j = 1; j <= m; j++) {
      const cost = ai === seqB[j - 1] ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : (ins < sub ? ins : sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}

function computeCerWer(groundTruthRaw, predictedRaw) {
  const gtNorm = normalizeForEval(groundTruthRaw);
  const predNorm = normalizeForEval(predictedRaw);

  const gtChars = Array.from(gtNorm);
  const predChars = Array.from(predNorm);
  const charDist = levenshtein(gtChars, predChars);
  const cer = gtChars.length > 0 ? (charDist / gtChars.length) * 100 : 0;

  const gtWords = gtNorm ? gtNorm.split(' ') : [];
  const predWords = predNorm ? predNorm.split(' ') : [];
  const wordDist = levenshtein(gtWords, predWords);
  const wer = gtWords.length > 0 ? (wordDist / gtWords.length) * 100 : 0;

  return {
    gtChars: gtChars.length,
    predChars: predChars.length,
    cer: Number(cer.toFixed(2)),
    charAcc: Number(Math.max(0, 100 - cer).toFixed(2)),
    wer: Number(wer.toFixed(2)),
    wordAcc: Number(Math.max(0, 100 - wer).toFixed(2)),
  };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

// ============================================================================
// 3. LOCAL HTTP SERVER TẠM (PHỤC VỤ PIPELINE NHẬN fileUrl NHƯ CLOUDINARY)
// ============================================================================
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

// ============================================================================
// 4. GỌI ĐÚNG HÀM runOcrPipeline THẬT CỦA DỰ ÁN (TỰ KHỚP CHỮ KÝ THAM SỐ)
// ============================================================================
async function invokeProjectOcr(absFilePath, localUrl, mimeType, fileName) {
  const fn = ocrService.runOcrPipeline || ocrService.runOcrOnDocument || ocrService.processDocumentOcr;
  if (typeof fn !== 'function') {
    throw new Error(
      `Không tìm thấy hàm OCR chính trong ocr.service.js (exports hiện có: ${Object.keys(ocrService).join(', ')})`
    );
  }

  const buffer = fs.readFileSync(absFilePath);
  const sig = fn.toString().slice(0, 220).replace(/\s+/g, ' ');
  const paramMatch = sig.match(/\(([^)]*)\)/);
  const rawParams = paramMatch ? paramMatch[1].trim() : '';

  if (rawParams.startsWith('{')) {
    return fn({ fileUrl: localUrl, fileBuffer: buffer, buffer, mimeType, fileName });
  }
  const params = rawParams.split(',').map((p) => p.split('=')[0].trim().toLowerCase());
  const first = params[0] || '';
  const second = params[1] || '';

  if (first.includes('url') || first.includes('duongdan')) {
    if (second.includes('opt') || second.startsWith('{')) {
      return fn(localUrl, { mimeType, fileName });
    }
    return fn(localUrl, mimeType);
  }
  if (second.includes('opt') || second.startsWith('{')) {
    return fn(buffer, { mimeType, fileUrl: localUrl, fileName });
  }
  return fn(buffer, mimeType);
}

// ============================================================================
// 5. KIỂM TRA NIÊM PHONG HOLDOUT (QĐ-03)
// ============================================================================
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
    if (!fs.existsSync(absPath)) {
      throw new Error(`Tệp holdout bị thiếu: ${relPath}`);
    }
    const actualHash = crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
    if (actualHash !== expectedHash) {
      throw new Error(`CẢNH BÁO VI PHẠM NIÊM PHONG SHA-256 tại: ${relPath}`);
    }
  }
  console.log(`[SEAL OK] Đã xác minh toàn vẹn ${lines.length} tệp trong holdout.sha256.`);
}

// ============================================================================
// 6. XUẤT CSV (UTF-8 BOM CHO EXCEL)
// ============================================================================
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

// ============================================================================
// 7. CHẠY BENCHMARK CHÍNH
// ============================================================================
async function main() {
  const args = parseArgs(process.argv);

  if (args.split === 'holdout') {
    if (!args.confirmCodeFreeze) {
      console.error(
        'CHẶN THEO QĐ-03: Không được chạy Hold-out Test Set trước khi chốt Code Freeze!\n' +
          'Chỉ chạy ở Nhịp 3 với cờ bắt buộc: --split=holdout --confirm-code-freeze'
      );
      process.exit(1);
    }
    verifyHoldoutSeal(args.datasetDir);
  }

  const manifestPath = path.join(args.datasetDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Không tìm thấy manifest.json tại ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const targets = manifest.samples.filter((s) => s.split === args.split);

  if (targets.length === 0) {
    throw new Error(`Không có mẫu nào thuộc split="${args.split}" trong manifest.json`);
  }

  const tessPath = path.resolve(__dirname, '../assets/tessdata/vie.traineddata');
  const tessSizeKB = fs.existsSync(tessPath)
    ? Number((fs.statSync(tessPath).size / 1024).toFixed(1))
    : null;

  const envMeta = {
    runAt: new Date().toISOString(),
    split: args.split,
    tag: args.tag,
    cpu: os.cpus()[0]?.model || 'unknown',
    cores: os.cpus().length,
    totalRamGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    nodeVersion: process.version,
    vieTraineddataKB: tessSizeKB,
    OCR_MAX_PAGES: Number(process.env.OCR_MAX_PAGES || 30),
    OCR_CONFIDENCE_THRESHOLD: Number(process.env.OCR_CONFIDENCE_THRESHOLD || 80),
    ENABLE_GOOGLE_VISION: String(process.env.ENABLE_GOOGLE_VISION || 'false'),
    preprocessExports: Object.keys(imagePreprocessService),
  };

  console.log('\n======================================================================');
  console.log(`  QLVB-OCR BENCHMARK 2A  |  split=${args.split.toUpperCase()}  |  tag=${args.tag}`);
  console.log(`  CPU: ${envMeta.cpu} (${envMeta.cores}T) | RAM: ${envMeta.totalRamGB} GB | Node: ${envMeta.nodeVersion}`);
  console.log(`  vie.traineddata: ${tessSizeKB} KB | MAX_PAGES=${envMeta.OCR_MAX_PAGES} | VISION=${envMeta.ENABLE_GOOGLE_VISION}`);
  console.log('======================================================================\n');

  const { server, baseUrl } = await startLocalDatasetServer(args.datasetDir);
  const results = [];
  const rawOutputs = [];

  try {
    for (let i = 0; i < targets.length; i++) {
      const sample = targets[i];
      const absFile = path.join(args.datasetDir, sample.filePath);
      const mimeType = getMimeType(absFile);
      const fileName = path.basename(absFile);
      const localUrl = `${baseUrl}/${sample.filePath.split(path.sep).join('/')}`;

      const rssBeforeMB = Number((process.memoryUsage().rss / 1024 ** 2).toFixed(1));
      const t0 = process.hrtime.bigint();
      console.log(`[${i + 1}/${targets.length}] Đang chạy ${sample.id} (${sample.group}) — ${fileName}...`);

      try {
        const ocrRes = await invokeProjectOcr(absFile, localUrl, mimeType, fileName);
        const durationSec = Number((Number(process.hrtime.bigint() - t0) / 1e9).toFixed(2));
        const rssAfterMB = Number((process.memoryUsage().rss / 1024 ** 2).toFixed(1));

        const fullText = ocrRes?.fullText ?? ocrRes?.text ?? '';
        const pageCount = Number(ocrRes?.pageCount || sample.pageCount || 1);
        const doTinCay = ocrRes?.doTinCayOCR ?? ocrRes?.confidence ?? null;
        const secPerPage = Number((durationSec / Math.max(1, pageCount)).toFixed(2));

        let evalMetrics = {
          cer: null,
          charAcc: null,
          wer: null,
          wordAcc: null,
          gtChars: 0,
          predChars: Array.from(normalizeForEval(fullText)).length,
        };

        if (sample.groundTruthTextPath) {
          const gtAbs = path.join(args.datasetDir, sample.groundTruthTextPath);
          if (fs.existsSync(gtAbs)) {
            const gtText = fs.readFileSync(gtAbs, 'utf8').trim();
            if (gtText.length > 0) {
              evalMetrics = computeCerWer(gtText, fullText);
            }
          }
        }

        const row = {
          id: sample.id,
          group: sample.group,
          docType: sample.docType || '',
          status: 'OK',
          pagesProcessed: pageCount,
          doTinCayOCR: doTinCay !== null ? Number(Number(doTinCay).toFixed(2)) : '',
          cerPct: evalMetrics.cer !== null ? evalMetrics.cer : '',
          charAccPct: evalMetrics.charAcc !== null ? evalMetrics.charAcc : '',
          werPct: evalMetrics.wer !== null ? evalMetrics.wer : '',
          wordAccPct: evalMetrics.wordAcc !== null ? evalMetrics.wordAcc : '',
          durationSec,
          secPerPage,
          rssBeforeMB,
          rssAfterMB,
          note: sample.edgeCaseExpectation || (doTinCay !== null && doTinCay < 80 ? 'Cảnh báo <80%' : ''),
        };
        results.push(row);
        rawOutputs.push({
          ...row,
          filePath: sample.filePath,
          firstPagePreview: String(ocrRes?.firstPageText || fullText).slice(0, 500),
        });

        console.log(
          `    -> OK | trang=${pageCount} | DoTinCay=${row.doTinCayOCR}% | CharAcc=${row.charAccPct}% (CER=${row.cerPct}%) | WordAcc=${row.wordAccPct}% | ${secPerPage}s/trang | RAM=${rssAfterMB}MB`
        );
      } catch (err) {
        const durationSec = Number((Number(process.hrtime.bigint() - t0) / 1e9).toFixed(2));
        const rssAfterMB = Number((process.memoryUsage().rss / 1024 ** 2).toFixed(1));
        const row = {
          id: sample.id,
          group: sample.group,
          docType: sample.docType || '',
          status: 'ERROR',
          pagesProcessed: 0,
          doTinCayOCR: '',
          cerPct: '',
          charAccPct: '',
          werPct: '',
          wordAccPct: '',
          durationSec,
          secPerPage: '',
          rssBeforeMB,
          rssAfterMB,
          note: err.message,
        };
        results.push(row);
        rawOutputs.push({ ...row, filePath: sample.filePath, errorMessage: err.message });
        console.log(`    -> ERROR (${durationSec}s): ${err.message}`);
      }
    }
  } finally {
    server.close();
  }

  // --- TỔNG HỢP THEO PHÂN NHÓM ---
  const groupSummary = [];
  for (const grp of ['A', 'B', 'C', 'D']) {
    const sub = results.filter((r) => r.group === grp && r.status === 'OK');
    if (sub.length === 0) continue;
    const cers = sub.map((r) => r.cerPct).filter((v) => typeof v === 'number');
    const wers = sub.map((r) => r.werPct).filter((v) => typeof v === 'number');
    const confs = sub.map((r) => r.doTinCayOCR).filter((v) => typeof v === 'number');
    const spps = sub.map((r) => r.secPerPage).filter((v) => typeof v === 'number');

    groupSummary.push({
      Group: `Nhóm ${grp}`,
      FilesOK: `${sub.length}/${results.filter((r) => r.group === grp).length}`,
      MeanDoTinCay: confs.length ? `${mean(confs).toFixed(2)}%` : 'N/A',
      MeanCharAcc: cers.length ? `${(100 - mean(cers)).toFixed(2)}%` : 'N/A',
      MeanCER: cers.length ? `${mean(cers).toFixed(2)}%` : 'N/A',
      MeanWordAcc: wers.length ? `${(100 - mean(wers)).toFixed(2)}%` : 'N/A',
      MeanWER: wers.length ? `${mean(wers).toFixed(2)}%` : 'N/A',
      MeanSecPerPage: spps.length ? `${mean(spps).toFixed(2)}s` : 'N/A',
      P95SecPerPage: spps.length ? `${percentile(spps, 95).toFixed(2)}s` : 'N/A',
    });
  }

  console.log('\n=== BẢNG TỔNG HỢP KẾT QUẢ THEO PHÂN NHÓM ===');
  console.table(groupSummary);

  const allSpps = results
    .filter((r) => r.status === 'OK' && typeof r.secPerPage === 'number' && r.group !== 'D')
    .map((r) => r.secPerPage);
  if (allSpps.length > 0) {
    const meanSpp = mean(allSpps).toFixed(2);
    const p95Spp = percentile(allSpps, 95).toFixed(2);
    console.log(
      `[HIỆU NĂNG CHUNG A+B+C] Mean = ${meanSpp} s/trang | P95 = ${p95Spp} s/trang | Ngưỡng mục tiêu < 5.00 s/trang: ${
        Number(meanSpp) < 5 ? 'ĐẠT' : 'CHƯA ĐẠT'
      }`
    );
  }

  // --- LƯU BÁO CÁO RA ocr-dataset/reports/ ---
  const reportsDir = path.join(args.datasetDir, 'reports');
  fs.mkdirSync(reportsDir, { recursive: true });
  const safeTag = args.tag.replace(/[^a-zA-Z0-9_-]/g, '_');
  const csvPath = path.join(reportsDir, `benchmark_${args.split}_${safeTag}.csv`);
  const jsonPath = path.join(reportsDir, `benchmark_${args.split}_${safeTag}.json`);

  const headers = [
    'id',
    'group',
    'docType',
    'status',
    'pagesProcessed',
    'doTinCayOCR',
    'cerPct',
    'charAccPct',
    'werPct',
    'wordAccPct',
    'durationSec',
    'secPerPage',
    'rssBeforeMB',
    'rssAfterMB',
    'note',
  ];
  saveCsv(csvPath, headers, results);
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ meta: envMeta, groupSummary, details: rawOutputs }, null, 2),
    'utf8'
  );

  console.log(`\nĐã xuất báo cáo chi tiết:\n  - CSV : ${csvPath}\n  - JSON: ${jsonPath}\n`);
}

main().catch((err) => {
  console.error('BENCHMARK ERROR:', err);
  process.exit(1);
});