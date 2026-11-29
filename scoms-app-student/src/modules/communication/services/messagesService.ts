import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

/** GET /messages/teachers — teachers of the student's class, each with our latest message. */
export interface ChatTeacher {
  userId: string;
  name: string;
  designation: string | null;
  subject: string;
  lastMessage: { content: string; createdAt: string; fromMe: boolean } | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  receiverId: string;
  content: string;
  createdAt: string;
}

export async function fetchChatTeachers(): Promise<ChatTeacher[]> {
  const { data } = await apiClient.get<ApiEnvelope<ChatTeacher[]>>('/messages/teachers');
  return data.data ?? [];
}

/** Latest 200 messages with one teacher, oldest first — or, with `after` (ISO date), only the newer ones. */
export async function fetchConversation(withUserId: string, after?: string): Promise<ChatMessage[]> {
  const { data } = await apiClient.get<ApiEnvelope<ChatMessage[]>>('/messages/conversation', { params: { withUserId, ...(after ? { after } : {}) } });
  return data.data ?? [];
}

export async function sendChatMessage(receiverId: string, content: string): Promise<ChatMessage> {
  const { data } = await apiClient.post<ApiEnvelope<ChatMessage>>('/messages', { receiverId, content });
  return data.data;
}
