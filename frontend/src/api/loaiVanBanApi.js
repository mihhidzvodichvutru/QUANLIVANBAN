import axiosClient from './axiosClient';

const loaiVanBanApi = {
  // GET /api/loai-van-ban
  getAll() {
    return axiosClient.get('/loai-van-ban');
  },

  // POST /api/loai-van-ban
  create(payload) {
    return axiosClient.post('/loai-van-ban', payload);
  },

  // PUT /api/loai-van-ban/:id
  update(id, payload) {
    return axiosClient.put(`/loai-van-ban/${id}`, payload);
  },

  // DELETE /api/loai-van-ban/:id
  remove(id) {
    return axiosClient.delete(`/loai-van-ban/${id}`);
  },
};

export default loaiVanBanApi;