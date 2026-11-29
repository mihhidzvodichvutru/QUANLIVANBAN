import { useCallback, useEffect, useState } from 'react';
import auditLogApi from '../api/auditLogApi';
import { parseApiError } from '../api/axiosClient';
import { ROLE_LABELS } from '../layouts/MainLayout';

const LIMIT_OPTIONS = [10, 20, 50, 100];

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  const pad = (n) => String(n).padStart(2, '0');
  const day = pad(date.getDate());
  const month = pad(date.getMonth() + 1);
  const year = date.getFullYear();
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());

  return `${day}/${month}/${year} ${hours}:${minutes}:${seconds}`;
}

export default function AuditLogPage() {
  // Giá trị đang nhập trên thanh lọc
  const [fromDateInput, setFromDateInput] = useState('');
  const [toDateInput, setToDateInput] = useState('');
  const [filterError, setFilterError] = useState('');

  // Tham số truy vấn đang áp dụng gọi API
  const [query, setQuery] = useState({
    page: 1,
    limit: 20,
    fromDate: '',
    toDate: '',
  });

  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const fetchLogs = useCallback(async (params) => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await auditLogApi.getLogs(params);
      setLogs(Array.isArray(res.data?.data) ? res.data.data : []);
      setPagination(
        res.data?.pagination || {
          page: params.page,
          limit: params.limit,
          totalItems: 0,
          totalPages: 0,
        }
      );
    } catch (err) {
      const parsed = parseApiError(err, 'Không thể tải nhật ký hoạt động.');
      const firstFieldError = Object.values(parsed.fieldErrors)[0];
      setLoadError(firstFieldError || parsed.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLogs(query);
  }, [fetchLogs, query]);

  const handleApplyFilter = (e) => {
    e.preventDefault();
    setFilterError('');

    if (fromDateInput && toDateInput && fromDateInput > toDateInput) {
      setFilterError('Ngày bắt đầu không được lớn hơn ngày kết thúc.');
      return;
    }

    setQuery((prev) => ({
      ...prev,
      page: 1,
      fromDate: fromDateInput,
      toDate: toDateInput,
    }));
  };

  const handleResetFilter = () => {
    setFromDateInput('');
    setToDateInput('');
    setFilterError('');
    setQuery((prev) => ({
      page: 1,
      limit: prev.limit,
      fromDate: '',
      toDate: '',
    }));
  };

  const handleLimitChange = (newLimit) => {
    setQuery((prev) => ({
      ...prev,
      page: 1,
      limit: Number(newLimit),
    }));
  };

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > pagination.totalPages || loading) return;
    setQuery((prev) => ({ ...prev, page: newPage }));
  };

  const startIndex =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endIndex = Math.min(pagination.page * pagination.limit, pagination.totalItems);
  const hasDateFilter = Boolean(query.fromDate || query.toDate);

  return (
    <div className="max-w-6xl space-y-6">
      {/* Tiêu đề trang & nút Làm mới thuần chữ */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Nhật ký hoạt động
          </h1>
          <p className="text-sm text-stone-600 mt-1">
            Lịch sử thao tác quản trị và thay đổi dữ liệu trên hệ thống, sắp xếp mới nhất trước.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchLogs(query)}
          disabled={loading}
          className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {loading ? 'Đang tải...' : 'Làm mới'}
        </button>
      </div>

      {/* Thanh bộ lọc ngày và số dòng hiển thị */}
      <form
        onSubmit={handleApplyFilter}
        className="bg-white border border-stone-200 rounded-[4px] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="audit-from-date"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Từ ngày
              </label>
              <input
                id="audit-from-date"
                type="date"
                value={fromDateInput}
                onChange={(e) => {
                  setFromDateInput(e.target.value);
                  if (filterError) setFilterError('');
                }}
                className="h-9 px-3 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              />
            </div>

            <div>
              <label
                htmlFor="audit-to-date"
                className="block text-[13px] font-medium text-stone-700 mb-1.5"
              >
                Đến ngày
              </label>
              <input
                id="audit-to-date"
                type="date"
                value={toDateInput}
                onChange={(e) => {
                  setToDateInput(e.target.value);
                  if (filterError) setFilterError('');
                }}
                className="h-9 px-3 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={loading}
                className="h-9 px-4 bg-[#14532D] hover:bg-[#166534] text-white text-sm font-medium rounded-[2px] border border-[#14532D] transition-colors disabled:opacity-50 cursor-pointer"
              >
                Lọc nhật ký
              </button>

              {(fromDateInput || toDateInput || hasDateFilter) && (
                <button
                  type="button"
                  onClick={handleResetFilter}
                  disabled={loading}
                  className="h-9 px-3.5 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
                >
                  Đặt lại
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="audit-limit" className="text-xs font-medium text-stone-600">
              Hiển thị
            </label>
            <select
              id="audit-limit"
              value={query.limit}
              onChange={(e) => handleLimitChange(e.target.value)}
              className="h-9 px-2.5 bg-white font-mono text-[13px] text-stone-900 border border-stone-300 rounded-[2px] focus:outline-none focus:border-[#14532D] focus:ring-1 focus:ring-[#14532D]"
            >
              {LIMIT_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size} dòng
                </option>
              ))}
            </select>
          </div>
        </div>

        {filterError && (
          <p className="text-xs font-medium text-[#991B1B]">{filterError}</p>
        )}
      </form>

      {/* Bảng dữ liệu nhật ký + phân trang */}
      <div className="bg-white border border-stone-200 rounded-[4px] overflow-hidden">
        {loadError ? (
          <div className="p-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-medium text-[#991B1B]">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchLogs(query)}
              className="h-9 px-4 bg-white hover:bg-stone-100 text-stone-800 text-sm font-medium rounded-[2px] border border-stone-300 transition-colors cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-stone-500">
            Đang tải dữ liệu nhật ký hoạt động...
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-stone-800">
              {hasDateFilter
                ? 'Không có bản ghi nhật ký nào trong khoảng thời gian đã chọn.'
                : 'Chưa có bản ghi nhật ký hoạt động nào.'}
            </p>
            {hasDateFilter && (
              <p className="text-xs text-stone-500">
                Hãy mở rộng khoảng ngày hoặc nhấn "Đặt lại" để xem toàn bộ lịch sử.
              </p>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse text-left">
                <thead>
                  <tr className="bg-stone-100 border-b border-stone-200">
                    <th className="py-3 px-4 w-48 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Thời gian
                    </th>
                    <th className="py-3 px-4 w-60 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Người thực hiện
                    </th>
                    <th className="py-3 px-4 text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Nội dung thao tác
                    </th>
                    <th className="py-3 px-4 w-32 text-right text-xs font-semibold uppercase tracking-wider text-stone-600">
                      Trạng thái
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((item) => {
                    const isFailed = item.TrangThai === 'Thất bại';
                    return (
                      <tr
                        key={item.MaNhatKy}
                        className="border-b border-stone-200 last:border-b-0 hover:bg-stone-50 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono text-[13px] text-stone-700 whitespace-nowrap">
                          {formatDateTime(item.ThoiGian)}
                        </td>
                        <td className="py-3 px-4">
                          {item.HoTen || item.TenDangNhap ? (
                            <div className="leading-snug">
                              <p className="font-medium text-stone-900">
                                {item.HoTen || item.TenDangNhap}
                              </p>
                              <p className="text-xs text-stone-500 mt-0.5">
                                <span className="font-mono">{item.TenDangNhap}</span>
                                {item.VaiTro && (
                                  <span> · {ROLE_LABELS[item.VaiTro] || item.VaiTro}</span>
                                )}
                              </p>
                            </div>
                          ) : (
                            <span className="text-xs text-stone-400">Tài khoản đã xóa</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-stone-800 leading-relaxed">
                          {item.ThaoTac}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span
                            className={`inline-block text-xs font-medium px-2 py-0.5 border rounded-[2px] ${
                              isFailed
                                ? 'bg-red-50 text-[#991B1B] border-red-200'
                                : 'bg-[#F0FDF4] text-[#166534] border-green-200'
                            }`}
                          >
                            {item.TrangThai}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Chân bảng phân trang */}
            <div className="px-4 py-3 bg-stone-50 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-stone-600">
                Hiển thị{' '}
                <span className="font-mono font-medium text-stone-900">
                  {startIndex}–{endIndex}
                </span>{' '}
                trên tổng số{' '}
                <span className="font-mono font-medium text-stone-900">
                  {pagination.totalItems}
                </span>{' '}
                bản ghi
              </p>

              <div className="flex items-center gap-2">
                <span className="text-xs text-stone-600 mr-2">
                  Trang{' '}
                  <span className="font-mono font-medium text-stone-900">
                    {pagination.page}
                  </span>{' '}
                  /{' '}
                  <span className="font-mono font-medium text-stone-900">
                    {Math.max(pagination.totalPages, 1)}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page - 1)}
                  disabled={pagination.page <= 1 || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  onClick={() => handlePageChange(pagination.page + 1)}
                  disabled={pagination.page >= pagination.totalPages || loading}
                  className="h-8 px-3 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium rounded-[2px] border border-stone-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Trang sau
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}