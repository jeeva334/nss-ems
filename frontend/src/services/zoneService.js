import { api } from "./apiClient";

export const listZones = () => api.get("/zones").then((response) => response.data);
export const getZone = (id) => api.get(`/zones/${id}`).then((response) => response.data);
export const updateZoneWages = (id, body) => api.put(`/zones/${id}/wages`, body).then((response) => response.data);
