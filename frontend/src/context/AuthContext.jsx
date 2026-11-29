import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import authApi from '../api/authApi';
import { TOKEN_STORAGE_KEY } from '../api/axiosClient';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  // Hàm gọi /api/auth/me để lấy lại hồ sơ tài khoản từ Token đang lưu
  const fetchCurrentUser = useCallback(async () => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setUser(null);
      return;
    }

    try {
      const res = await authApi.getMe();
      const userData = res.data?.user || res.data?.data || res.data;
      setUser(userData);
    } catch {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      setUser(null);
    }
  }, []);

  // Chạy 1 lần duy nhất khi mở ứng dụng hoặc bấm F5
  useEffect(() => {
    let active = true;
    const init = async () => {
      await fetchCurrentUser();
      if (active) setInitializing(false);
    };
    init();
    return () => {
      active = false;
    };
  }, [fetchCurrentUser]);

  // Đồng bộ trạng thái Đăng nhập / Đăng xuất theo thời gian thực giữa các tab trình duyệt
  useEffect(() => {
    const handleStorageChange = (event) => {
      if (event.key !== TOKEN_STORAGE_KEY) return;
      if (!event.newValue) {
        setUser(null);
      } else {
        fetchCurrentUser();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [fetchCurrentUser]);

  const login = async (TenDangNhap, MatKhau) => {
    const res = await authApi.login({ TenDangNhap, MatKhau });
    const token = res.data?.token || res.data?.data?.token;
    const userData = res.data?.user || res.data?.data?.user;

    if (!token || !userData) {
      throw new Error('Phản hồi xác thực không hợp lệ.');
    }

    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    setUser(userData);
    return userData;
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        initializing,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth phải được sử dụng bên trong AuthProvider.');
  }
  return context;
}