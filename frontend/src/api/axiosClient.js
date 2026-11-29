import axios from 'axios';

export const TOKEN_STORAGE_KEY = 'qlvb_token';

const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
});

// Request Interceptor: tự động lấy JWT từ localStorage gắn vào header Authorization
axiosClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: tự động xóa phiên và chuyển hướng khi nhận mã 401 (trừ lúc đang đăng nhập)
axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const requestUrl = error.config?.url || '';
    const isLoginRequest = requestUrl.includes('/auth/login');

    if (status === 401 && !isLoginRequest) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      if (window.location.pathname !== '/login') {
        window.location.href = '/login?expired=1';
      }
    }

    return Promise.reject(error);
  }
);

/**
 * Chuẩn hóa dữ liệu lỗi từ Backend thành đối tượng thống nhất cho giao diện.
 * - message: thông báo lỗi chung hiển thị trên banner/toast
 * - fieldErrors: bản đồ { TenTruong: "Nội dung lỗi" } để tô viền đỏ đúng ô nhập liệu
 */
export function parseApiError(
  error,
  fallbackMessage = 'Không thể kết nối đến hệ thống. Vui lòng thử lại sau.'
) {
  const data = error?.response?.data;
  const fieldErrors = {};

  if (Array.isArray(data?.errors)) {
    for (const item of data.errors) {
      if (item?.field && item?.message && !fieldErrors[item.field]) {
        fieldErrors[item.field] = item.message;
      }
    }
  }

  return {
    status: error?.response?.status || 0,
    message: data?.message || fallbackMessage,
    fieldErrors,
  };
}

export default axiosClient;