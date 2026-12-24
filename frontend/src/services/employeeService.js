import { api } from "./apiClient";

const clean = (params) => Object.fromEntries(
  Object.entries(params).filter(([, value]) => value !== "" && value != null)
);

export const listEmployees = (params) => api.get("/employees", { params: clean(params) }).then((r) => r.data);
export const getEmployee = (id) => api.get("/employees/" + id).then((r) => r.data);
export const createEmployee = (body) => api.post("/employees", body).then((r) => r.data);
export const updateEmployee = (id, body) => api.patch("/employees/" + id, body).then((r) => r.data);
export const getEmployeeOptions = (clientId) =>
  api.get("/employees/options", { params: clean({ client_id: clientId }) }).then((r) => r.data);
