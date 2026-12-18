import api from "./api";

const investmentTypesService = {
  list() {
    return api.get("/investment-types");
  },

  create(payload) {
    return api.post("/investment-types", payload);
  },

  update(id, payload) {
    return api.patch(`/investment-types/${id}`, payload);
  },

  remove(id) {
    return api.delete(`/investment-types/${id}`);
  },
};

export default investmentTypesService;
