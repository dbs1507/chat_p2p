/**
 * Messaging — PubSub for chat and identity announcements.
 * Phase 3–4.
 */

export const DEFAULT_CHAT_TOPIC = "chat-p2p/default";
export const DEFAULT_IDENTITY_TOPIC = "chat-p2p/identity";
export const DEFAULT_TOPIC = DEFAULT_CHAT_TOPIC;

export type ChatMessage = {
  from: string;
  displayName?: string;
  text: string;
  ts: number;
};

export type IdentityAnnouncement = {
  peerId: string;
  displayName: string;
  ts: number;
};

export type DirectMessage = {
  kind: "direct-message";
  id: string;
  conversationId: string;
  from: string;
  fromDisplayName: string;
  to: string;
  text: string;
  ts: number;
};

export type PresenceAnnouncementMessage = {
  kind: "presence";
  peerId: string;
  displayName: string;
  ts: number;
};

export type HistorySyncMessage = {
  kind: "history-sync";
  peerId: string;
  messages: DirectMessage[];
  ts: number;
};

export type BrowserPeerMessage =
  | DirectMessage
  | PresenceAnnouncementMessage
  | HistorySyncMessage;

export function encodeMessage<T>(msg: T): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(msg));
}

export function decodeMessage<T>(data: Uint8Array): T | null {
  try {
    return JSON.parse(new TextDecoder().decode(data)) as T;
  } catch {
    return null;
  }
}
