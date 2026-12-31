import { api } from "./apiClient";

export const listZones = () =>
  api.get("/zones").then((response) => response.data);

export const getZone = (id) =>
  api.get(`/zones/${id}`).then((response) => response.data);

export const createZone = (body) =>
  api.post("/zones", body).then((response) => response.data);

export const updateZone = (id, body) =>
  api.patch(`/zones/${id}`, body).then((response) => response.data);

export const updateZoneStatus = (id, is_active) =>
  api.patch(`/zones/${id}/status`, { is_active }).then(
    (response) => response.data
  );

export const updateZoneWages = (id, body) =>
  api.put(`/zones/${id}/wages`, body).then((response) => response.data);