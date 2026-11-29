import axiosClient from './axiosClient';

const userApi = {
  // GET /api/users
  getAll() {
    return axiosClient.get('/users');
  },

  // POST /api/users
  create(payload) {
    return axiosClient.post('/users', payload);
  },

  // PUT /api/users/:id
  update(id, payload) {
    return axiosClient.put(`/users/${id}`, payload);
  },

  // DELETE /api/users/:id
  remove(id) {
    return axiosClient.delete(`/users/${id}`);
  },
};

export default userApi;