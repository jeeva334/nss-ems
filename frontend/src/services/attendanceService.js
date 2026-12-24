import { api } from "./apiClient";

const clean = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== "" && value != null));

export const listAttendanceClients = () => api.get("/attendance/clients").then((response) => response.data);
export const getAttendanceReport = (params) => api.get("/attendance", { params: clean(params) }).then((response) => response.data);
export const applyAttendanceBulk = (body) => api.post("/attendance/bulk", body).then((response) => response.data);
export const updateAttendanceRecord = (body) => api.put("/attendance/records", body).then((response) => response.data);
