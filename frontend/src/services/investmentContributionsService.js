import api from "./api";

const investmentContributionsService = {
  list() {
    return api.get("/investment-contributions");
  },

  // Retorna uma lista: com repeat_months > 1 cria uma série mensal.
  create(payload) {
    return api.post("/investment-contributions", payload);
  },

  update(id, payload) {
    return api.patch(`/investment-contributions/${id}`, payload);
  },

  complete(id, payload) {
    return api.post(`/investment-contributions/${id}/complete`, payload);
  },

  remove(id) {
    return api.delete(`/investment-contributions/${id}`);
  },
};

export default investmentContributionsService;
