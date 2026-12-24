import { api } from "./apiClient";

export const listMessageContacts = (q = "") =>
  api.get("/messages/contacts", { params: q ? { q } : {} }).then((response) => response.data);

export const listConversations = () => api.get("/messages/conversations").then((response) => response.data);

export const getUnreadMessageCount = () => api.get("/messages/unread-count").then((response) => response.data);

export const createOrOpenConversation = (recipient_user_id) =>
  api.post("/messages/conversations", { recipient_user_id }).then((response) => response.data);

export const listMessages = (conversationId, params = {}) =>
  api.get(`/messages/conversations/${conversationId}/messages`, { params }).then((response) => response.data);

export const sendMessage = (conversationId, { content, files, client_nonce }) => {
  const form = new FormData();
  form.append("content", content);
  form.append("client_nonce", client_nonce);
  files.forEach((file) => form.append("files", file));
  return api.post(`/messages/conversations/${conversationId}/messages`, form).then((response) => response.data);
};

export const markConversationRead = (conversationId, through_message_id) =>
  api.post(`/messages/conversations/${conversationId}/read`, { through_message_id }).then((response) => response.data);

export const listConversationAttachments = (conversationId, kind = "all") =>
  api.get(`/messages/conversations/${conversationId}/attachments`, { params: { kind } }).then((response) => response.data);

export const downloadMessageAttachment = (downloadUrl) =>
  api.get(downloadUrl, { responseType: "blob" }).then((response) => response.data);
