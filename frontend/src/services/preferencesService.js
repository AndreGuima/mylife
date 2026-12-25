import api from "./api";

const preferencesService = {
  async get(category) {
    return api.get(`/preferences/${category}`);
  },

  async update(category, preferences) {
    return api.put(`/preferences/${category}`, {
      preferences,
    });
  },

  // Envia agora um Daily Digest atualizado, mesmo que o do dia já tenha saído.
  async sendDailyDigest() {
    return api.post("/preferences/daily-digest/send");
  },
};

export default preferencesService;
