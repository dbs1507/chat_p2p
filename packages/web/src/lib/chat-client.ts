import type { SharedFile } from "./daemon-api";

export type TransportMode = "daemon" | "browser";
export type ConnectionStatus = "connecting" | "online" | "offline";

export type ChatPeer = {
  peerId: string;
  displayName: string;
  online: boolean;
  transport: TransportMode;
};

export type ChatConversation = {
  id: string;
  title: string;
  type: "room" | "dm";
  peerId?: string;
  lastMessageText?: string;
  lastMessageTs?: number;
  unreadCount: number;
  online?: boolean;
};

export type ChatMessageRecord = {
  id: string;
  conversationId: string;
  fromPeerId: string;
  fromDisplayName: string;
  toPeerId?: string;
  text: string;
  ts: number;
  outgoing: boolean;
  deliveryStatus?: "pending" | "sent";
};

export type ChatClientState = {
  mode: TransportMode;
  status: ConnectionStatus;
  self: ChatPeer | null;
  peers: ChatPeer[];
  conversations: ChatConversation[];
  selectedConversationId: string | null;
  messages: ChatMessageRecord[];
  files: SharedFile[];
  supportsFiles: boolean;
  supportsDirectMessages: boolean;
  connectionLabel: string;
  error: string | null;
};

export type ChatConnectionSettings = {
  daemonUrl: string;
  signalingUrl: string;
};

export interface ChatClient {
  start(): Promise<void> | void;
  stop(): void;
  subscribe(listener: (state: ChatClientState) => void): () => void;
  getState(): ChatClientState;
  setDisplayName(name: string): Promise<void>;
  selectConversation(conversationId: string): void;
  startConversation(peerId: string): void;
  sendMessage(text: string): Promise<void>;
  uploadFile?(file: File): Promise<void>;
}

export const GLOBAL_ROOM_ID = "global-room";

export function directConversationId(a: string, b: string): string {
  return ["dm", ...[a, b].sort()].join(":");
}

export function createEmptyState(
  mode: TransportMode,
  connectionLabel: string
): ChatClientState {
  return {
    mode,
    status: "connecting",
    self: null,
    peers: [],
    conversations: [],
    selectedConversationId: null,
    messages: [],
    files: [],
    supportsFiles: mode === "daemon",
    supportsDirectMessages: mode === "browser",
    connectionLabel,
    error: null,
  };
}
