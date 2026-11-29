import axiosClient from './axiosClient';

const auditLogApi = {
  // GET /api/nhat-ky?page=1&limit=20&fromDate=YYYY-MM-DD&toDate=YYYY-MM-DD
  getLogs({ page = 1, limit = 20, fromDate = '', toDate = '' } = {}) {
    const params = { page, limit };
    if (fromDate) params.fromDate = fromDate;
    if (toDate) params.toDate = toDate;

    return axiosClient.get('/nhat-ky', { params });
  },
};

export default auditLogApi;