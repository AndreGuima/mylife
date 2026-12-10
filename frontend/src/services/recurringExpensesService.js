import api from "./api";

const recurringExpensesService = {
  list() {
    return api.get("/recurring-expenses");
  },

  create(payload) {
    return api.post("/recurring-expenses", payload);
  },

  update(id, payload) {
    return api.patch(`/recurring-expenses/${id}`, payload);
  },

  remove(id) {
    return api.delete(`/recurring-expenses/${id}`);
  },

  launch(id, payload) {
    return api.post(`/recurring-expenses/${id}/launch`, payload);
  },
};

export default recurringExpensesService;
