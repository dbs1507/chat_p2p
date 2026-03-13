import {
  directConversationId,
  type ChatConversation,
  type ChatMessageRecord,
  type ChatPeer,
} from "./chat-client";

export type MessageStore = Record<string, ChatMessageRecord[]>;
export type KnownPeerMap = Record<string, { displayName: string; lastSeenTs: number }>;

export function appendConversationMessage(
  store: MessageStore,
  message: ChatMessageRecord,
  maxMessagesPerConversation = Number.POSITIVE_INFINITY
): MessageStore {
  const currentMessages = store[message.conversationId] ?? [];
  const nextMessages = [
    ...currentMessages.filter((entry) => entry.id !== message.id),
    message,
  ]
    .sort((a, b) => a.ts - b.ts)
    .slice(-maxMessagesPerConversation);

  return {
    ...store,
    [message.conversationId]: nextMessages,
  };
}

export function getConversationMessages(
  store: MessageStore,
  conversationId: string | null
): ChatMessageRecord[] {
  if (conversationId == null) {
    return [];
  }

  return store[conversationId] ?? [];
}

export function buildDirectConversations(
  peers: ChatPeer[],
  store: MessageStore,
  selfPeerId: string,
  knownPeers: KnownPeerMap = {}
): ChatConversation[] {
  const peerMap = new Map<string, ChatPeer>(peers.map((peer) => [peer.peerId, peer]));
  const conversationPeerIds = new Set<string>();

  for (const conversationId of Object.keys(store)) {
    const parts = conversationId.split(":");

    if (parts[0] !== "dm" || parts.length < 3) {
      continue;
    }

    const peerId = parts[1] === selfPeerId ? parts[2] : parts[1];
    conversationPeerIds.add(peerId);
  }

  for (const peerId of Object.keys(knownPeers)) {
    conversationPeerIds.add(peerId);
  }

  for (const peer of peers) {
    conversationPeerIds.add(peer.peerId);
  }

  return Array.from(conversationPeerIds)
    .map((peerId) => {
      const livePeer = peerMap.get(peerId);
      const conversationId = directConversationId(selfPeerId, peerId);
      const messages = store[conversationId] ?? [];
      const lastMessage = messages[messages.length - 1];
      const knownPeer = knownPeers[peerId];
      const fallbackTitle =
        knownPeer?.displayName ??
        (lastMessage != null
          ? lastMessage.outgoing
            ? peerId
            : lastMessage.fromDisplayName
          : peerId);

      return {
        id: conversationId,
        title: livePeer?.displayName ?? fallbackTitle,
        type: "dm" as const,
        peerId,
        unreadCount: 0,
        online: livePeer?.online ?? false,
        lastMessageText: lastMessage?.text,
        lastMessageTs: lastMessage?.ts,
      };
    })
    .sort((a, b) => (b.lastMessageTs ?? 0) - (a.lastMessageTs ?? 0) || a.title.localeCompare(b.title));
}
