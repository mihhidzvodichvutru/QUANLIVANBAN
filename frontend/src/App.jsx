import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import ProtectedRoute from './components/ProtectedRoute';
import MainLayout from './layouts/MainLayout';
import LoginPage from './pages/LoginPage';
import HomePage from './pages/HomePage';
import ModulePlaceholder from './pages/ModulePlaceholder';
import ForbiddenPage from './pages/ForbiddenPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Tuyến công khai và báo lỗi quyền */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/403" element={<ForbiddenPage />} />

            {/* Tuyến yêu cầu đăng nhập hợp lệ */}
            <Route element={<ProtectedRoute allowedRoles={['Admin', 'VanThu', 'CanBo']} />}>
              <Route element={<MainLayout />}>
                <Route path="/" element={<HomePage />} />
                <Route
                  path="/tra-cuu"
                  element={
                    <ModulePlaceholder
                      title="Tra cứu văn bản"
                      description="Chức năng tìm kiếm, lọc và khai thác toàn văn bản hành chính đang được hoàn thiện và sẽ sớm kích hoạt."
                    />
                  }
                />

                {/* Tuyến riêng cho Nhân viên Văn thư */}
                <Route element={<ProtectedRoute allowedRoles={['VanThu']} />}>
                  <Route
                    path="/so-hoa"
                    element={
                      <ModulePlaceholder
                        title="Số hóa & Tải tệp OCR"
                        description="Chức năng tiếp nhận tệp văn bản gốc và tự động bóc tách thông tin đang được hoàn thiện và sẽ sớm kích hoạt."
                      />
                    }
                  />
                  <Route
                    path="/hau-kiem"
                    element={
                      <ModulePlaceholder
                        title="Hậu kiểm hồ sơ"
                        description="Không gian đối chiếu bản gốc song song với kết quả nhận dạng trước khi lưu trữ chính thức sẽ sớm được kích hoạt."
                      />
                    }
                  />
                </Route>

                {/* Tuyến cho Quản trị viên và Nhân viên Văn thư */}
                <Route element={<ProtectedRoute allowedRoles={['Admin', 'VanThu']} />}>
                  <Route
                    path="/loai-van-ban"
                    element={
                      <ModulePlaceholder
                        title="Danh mục loại văn bản"
                        description="Khu vực quản trị danh mục phân loại văn bản hành chính sẽ được mở khóa ở bản cập nhật kế tiếp."
                      />
                    }
                  />
                </Route>

                {/* Tuyến riêng cho Quản trị viên */}
                <Route element={<ProtectedRoute allowedRoles={['Admin']} />}>
                  <Route
                    path="/tai-khoan"
                    element={
                      <ModulePlaceholder
                        title="Quản lý tài khoản"
                        description="Khu vực cấp mới, cập nhật vai trò và quản trị tài khoản nội bộ sẽ được mở khóa ở bản cập nhật kế tiếp."
                      />
                    }
                  />
                  <Route
                    path="/nhat-ky"
                    element={
                      <ModulePlaceholder
                        title="Nhật ký hoạt động"
                        description="Khu vực tra cứu và giám sát lịch sử thao tác hệ thống sẽ được mở khóa ở bản cập nhật kế tiếp."
                      />
                    }
                  />
                </Route>
              </Route>
            </Route>

            {/* Tuyến bắt mọi đường dẫn không tồn tại */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}