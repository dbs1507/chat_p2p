/**
 * @chat-p2p/core
 *
 * Core P2P logic: libp2p node, discovery, messaging, storage.
 * Phase 1: Basic node creation and connection.
 */

export const VERSION = "0.1.0";
export { createP2PNode, type P2PNodeConfig } from "./p2p-node.js";
export {
  DEFAULT_CHAT_TOPIC,
  DEFAULT_IDENTITY_TOPIC,
  DEFAULT_TOPIC,
  encodeMessage,
  decodeMessage,
  type ChatMessage,
  type DirectMessage,
  type PresenceAnnouncementMessage,
  type HistorySyncMessage,
  type BrowserPeerMessage,
  type IdentityAnnouncement,
} from "./messaging.js";
export {
  DEFAULT_FILE_TOPIC,
  FILE_TRANSFER_PROTOCOL,
  DEFAULT_BLOCK_SIZE,
  type FileBlock,
  type FileManifest,
  type SharedFile,
  type FileAnnouncement,
  type FileTransferRequest,
  type FileTransferResponse,
} from "./storage.js";
export {
  loadOrCreateStoredIdentity,
  updateStoredIdentityDisplayName,
  sanitizeDisplayName,
  type Identity,
  type StoredIdentity,
} from "./identity.js";
