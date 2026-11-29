import axiosClient from './axiosClient';

const authApi = {
  // Đăng nhập hệ thống
  login(credentials) {
    return axiosClient.post('/auth/login', credentials);
  },

  // Lấy thông tin tài khoản theo JWT hiện tại
  getMe() {
    return axiosClient.get('/auth/me');
  },

  // Tự đổi mật khẩu cá nhân (áp dụng cho cả Admin, VanThu, CanBo)
  changePassword(payload) {
    return axiosClient.patch('/users/change-password', payload);
  },
};

export default authApi;