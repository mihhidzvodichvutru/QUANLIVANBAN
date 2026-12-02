import axiosClient from './axiosClient';

const vanBanApi = {
  // GET /api/van-ban?q=...&maLoai=...&trangThai=...&fromDate=...&toDate=...&page=1&limit=20
  getList({
    q = '',
    maLoai = '',
    trangThai = '',
    fromDate = '',
    toDate = '',
    page = 1,
    limit = 20,
  } = {}) {
    const params = { page, limit };
    if (q) params.q = q;
    if (maLoai) params.maLoai = maLoai;
    if (trangThai) params.trangThai = trangThai;
    if (fromDate) params.fromDate = fromDate;
    if (toDate) params.toDate = toDate;

    return axiosClient.get('/van-ban', { params });
  },

  // GET /api/van-ban/:id
  getById(id) {
    return axiosClient.get(`/van-ban/${id}`);
  },

  // POST /api/van-ban (multipart/form-data - tạo đơn lẻ thủ công 2C)
  create(formData) {
    return axiosClient.post('/van-ban', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  // PUT /api/van-ban/:id (multipart/form-data - cập nhật hồ sơ 2C)
  update(id, formData) {
    return axiosClient.put(`/van-ban/${id}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  // DELETE /api/van-ban/:id
  remove(id) {
    return axiosClient.delete(`/van-ban/${id}`);
  },

  // GET /api/van-ban/:id/download (tải luồng tệp gốc dạng Blob)
  download(id) {
    return axiosClient.get(`/van-ban/${id}/download`, {
      responseType: 'blob',
      timeout: 60000,
    });
  },

  // [Chặng 3A] POST /api/van-ban/upload (multipart/form-data, key "files", tối đa 10 tệp)
  uploadBatch(formData, onUploadProgress) {
    return axiosClient.post('/van-ban/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
      onUploadProgress,
    });
  },

  // [Chặng 3A] GET /api/van-ban/hang-doi?status=...&page=1&limit=20
  getHangDoi({ status = '', page = 1, limit = 20 } = {}) {
    const params = { page, limit };
    if (status) params.status = status;

    return axiosClient.get('/van-ban/hang-doi', { params });
  },

  // [Chặng 3C] GET /api/van-ban/:id/hau-kiem (tải chi tiết hồ sơ đối chiếu hậu kiểm)
  getHauKiemById(id) {
    return axiosClient.get(`/van-ban/${id}/hau-kiem`);
  },

  // [Chặng 3C] PUT /api/van-ban/:id/hau-kiem (action: 'draft' | 'approve')
  hauKiem(id, payload) {
    return axiosClient.put(`/van-ban/${id}/hau-kiem`, payload);
  },

  // [Chặng 3C] POST /api/van-ban/:id/retry-ocr (đẩy lại hồ sơ vào hàng đợi OCR)
  retryOcr(id) {
    return axiosClient.post(`/van-ban/${id}/retry-ocr`);
  },
};

/**
 * Trích xuất tên tệp chuẩn từ header Content-Disposition do Backend trả về.
 */
export function extractDownloadFilename(headers, fallbackName = 'van-ban') {
  const disposition = headers?.['content-disposition'] || '';

  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      // Fallback sang tên ASCII bên dưới
    }
  }

  const asciiMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (asciiMatch?.[1]) {
    return asciiMatch[1].trim();
  }

  return fallbackName;
}

/**
 * Giải mã thông báo lỗi JSON khi request đặt responseType: 'blob' gặp lỗi 403/404/502.
 */
export async function parseBlobError(
  error,
  fallbackMessage = 'Không thể tải xuống tệp văn bản gốc.'
) {
  const blob = error?.response?.data;
  if (blob instanceof Blob && blob.type.includes('application/json')) {
    try {
      const text = await blob.text();
      const parsed = JSON.parse(text);
      if (parsed?.message) return parsed.message;
    } catch {
      return fallbackMessage;
    }
  }
  return error?.response?.data?.message || fallbackMessage;
}

export default vanBanApi;