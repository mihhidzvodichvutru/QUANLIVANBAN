const { v2: cloudinary } = require('cloudinary');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const CLOUDINARY_FOLDER = 'qlvb-ocr/documents';

/**
 * Đẩy tệp tạm từ máy chủ Backend lên Cloudinary và trả về Secure URL.
 */
async function uploadDocumentFile(localFilePath) {
  if (
    !process.env.CLOUDINARY_CLOUD_NAME ||
    !process.env.CLOUDINARY_API_KEY ||
    !process.env.CLOUDINARY_API_SECRET
  ) {
    throw new Error('Thiếu cấu hình biến môi trường Cloudinary trên máy chủ.');
  }

  const result = await cloudinary.uploader.upload(localFilePath, {
    folder: CLOUDINARY_FOLDER,
    resource_type: 'auto',
    use_filename: false,
    unique_filename: true,
  });

  return {
    secureUrl: result.secure_url,
    publicId: result.public_id,
    resourceType: result.resource_type,
  };
}

/**
 * Tách public_id và resource_type từ Secure URL để phục vụ xóa tệp (best-effort).
 */
function parseCloudinaryUrl(secureUrl) {
  if (!secureUrl || typeof secureUrl !== 'string') return null;

  try {
    const parsed = new URL(secureUrl);
    if (!parsed.hostname.includes('cloudinary.com')) return null;

    // Dạng chuẩn: /<cloud_name>/<resource_type>/upload/v<version>/<public_id>.<ext>
    const match = parsed.pathname.match(/\/(image|raw|video)\/upload\/(?:v\d+\/)?(.+)$/);
    if (!match) return null;

    const resourceType = match[1];
    const pathWithExt = decodeURIComponent(match[2]);
    // Cloudinary giữ phần mở rộng trong public_id với resource_type 'raw', bỏ với 'image'
    const publicId =
      resourceType === 'raw' ? pathWithExt : pathWithExt.replace(/\.[^/.]+$/, '');

    return { resourceType, publicId };
  } catch {
    return null;
  }
}

/**
 * Xóa tệp trên Cloudinary an toàn (bọc try/catch không làm gián đoạn API chính).
 */
async function deleteDocumentFileByUrl(secureUrl) {
  const info = parseCloudinaryUrl(secureUrl);
  if (!info) return;

  try {
    await cloudinary.uploader.destroy(info.publicId, {
      resource_type: info.resourceType,
      invalidate: true,
    });
  } catch (err) {
    console.error('[Cloudinary Cleanup Error]:', err.message);
  }
}

module.exports = {
  cloudinary,
  uploadDocumentFile,
  deleteDocumentFileByUrl,
};