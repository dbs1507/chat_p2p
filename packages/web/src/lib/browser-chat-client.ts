import type { DirectMessage } from "@chat-p2p/core";
import {
  loadOrCreateBrowserIdentity,
  updateBrowserIdentityDisplayName,
  type BrowserIdentity,
} from "./browser-identity";
import {
  BrowserPeer,
  createDirectMessagePacket,
} from "./browser-peer";
import {
  createEmptyState,
  directConversationId,
  type ChatClient,
  type ChatClientState,
  type ChatMessageRecord,
  type ChatPeer,
} from "./chat-client";
import {
  appendConversationMessage,
  buildDirectConversations,
  getConversationMessages,
  type KnownPeerMap,
  type MessageStore,
} from "./chat-store";

const STORAGE_PREFIX = "chat-p2p.browser-history";
const MAX_STORED_MESSAGES_PER_CONVERSATION = 100;
const RECENT_SYNC_LIMIT = 20;

export class BrowserChatClient implements ChatClient {
  private listeners = new Set<(state: ChatClientState) => void>();
  private browserPeer: BrowserPeer | null = null;
  private identity: BrowserIdentity = loadOrCreateBrowserIdentity();
  private messagesByConversation: MessageStore = {};
  private knownPeers: KnownPeerMap = {};
  private selectedConversationId: string | null = null;
  private peers: ChatPeer[] = [];
  private status: ChatClientState["status"] = "connecting";
  private error: string | null = null;
  private state: ChatClientState;
  private flushingPeers = new Set<string>();

  constructor(private signalingUrl: string) {
    const persisted = loadBrowserHistory(this.identity.peerId);
    this.messagesByConversation = persisted.messagesByConversation;
    this.knownPeers = persisted.knownPeers;
    this.state = createEmptyState("browser", signalingUrl);
  }

  start(): void {
    this.browserPeer = new BrowserPeer({
      signalingUrl: this.signalingUrl,
      identity: this.identity,
      getRecentMessagesForPeer: (peerId) => this.getRecentMessagesForPeer(peerId),
      onSnapshot: (snapshot) => {
        this.status = snapshot.status;
        this.error = snapshot.error;
        this.peers = snapshot.peers.map((peer) => ({
          peerId: peer.peerId,
          displayName: peer.displayName,
          online: peer.online,
          transport: "browser",
        }));

        for (const message of snapshot.messages) {
          this.addDirectMessage(message);
        }

        this.syncState();
        this.persistHistory();
        void this.flushPendingMessagesForOnlinePeers();
      },
    });

    this.browserPeer.start();
    this.syncState();
  }

  stop(): void {
    this.browserPeer?.stop();
    this.browserPeer = null;
    this.status = "offline";
    this.syncState();
  }

  subscribe(listener: (state: ChatClientState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);

    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): ChatClientState {
    return this.state;
  }

  async setDisplayName(name: string): Promise<void> {
    this.identity = updateBrowserIdentityDisplayName(this.identity, name);
    this.browserPeer?.updateIdentity(this.identity);
    this.persistHistory();
    this.syncState();
  }

  selectConversation(conversationId: string): void {
    this.selectedConversationId = conversationId;
    this.syncState();
  }

  startConversation(peerId: string): void {
    this.selectedConversationId = directConversationId(this.identity.peerId, peerId);
    this.syncState();
  }

  async sendMessage(text: string): Promise<void> {
    const conversation = this.getSelectedConversation();

    if (conversation?.peerId == null) {
      throw new Error("Conversa inválida");
    }

    const message = createDirectMessagePacket(this.identity, conversation.peerId, text);
    this.addDirectMessage(message, "pending");
    this.persistHistory();
    this.syncState();
    void this.flushPendingMessagesForPeer(conversation.peerId);
  }

  private addDirectMessage(
    message: DirectMessage,
    deliveryStatus: "pending" | "sent" = "sent"
  ): void {
    const record: ChatMessageRecord = {
      id: message.id,
      conversationId: message.conversationId,
      fromPeerId: message.from,
      fromDisplayName: message.fromDisplayName,
      toPeerId: message.to,
      text: message.text,
      ts: message.ts,
      outgoing: message.from === this.identity.peerId,
      deliveryStatus: message.from === this.identity.peerId ? deliveryStatus : "sent",
    };

    const peerId =
      message.from === this.identity.peerId ? message.to : message.from;
    const peerDisplayName =
      message.from === this.identity.peerId ? this.knownPeers[peerId]?.displayName ?? peerId : message.fromDisplayName;

    this.knownPeers[peerId] = {
      displayName: peerDisplayName,
      lastSeenTs: message.ts,
    };

    this.messagesByConversation = appendConversationMessage(
      this.messagesByConversation,
      record,
      MAX_STORED_MESSAGES_PER_CONVERSATION
    );
  }

  private getSelectedConversation() {
    const conversationId =
      this.selectedConversationId ??
      (this.peers[0] != null
        ? directConversationId(this.identity.peerId, this.peers[0].peerId)
        : null);

    if (conversationId == null) {
      throw new Error("Seleciona um peer para iniciar uma conversa");
    }

    return buildDirectConversations(
      this.peers,
      this.messagesByConversation,
      this.identity.peerId,
      this.knownPeers
    ).find((entry) => entry.id === conversationId);
  }

  private syncState(): void {
    for (const peer of this.peers) {
      this.knownPeers[peer.peerId] = {
        displayName: peer.displayName,
        lastSeenTs: Date.now(),
      };
    }

    const conversations = buildDirectConversations(
      this.peers,
      this.messagesByConversation,
      this.identity.peerId,
      this.knownPeers
    );

    const selectedConversationId =
      conversations.some((conversation) => conversation.id === this.selectedConversationId)
        ? this.selectedConversationId
        : conversations[0]?.id ?? null;

    this.selectedConversationId = selectedConversationId;

    this.state = {
      mode: "browser",
      status: this.status,
      self: {
        peerId: this.identity.peerId,
        displayName: this.identity.displayName,
        online: this.status === "online",
        transport: "browser",
      },
      peers: this.peers,
      conversations,
      selectedConversationId,
      messages: getConversationMessages(
        this.messagesByConversation,
        selectedConversationId
      ),
      files: [],
      supportsFiles: false,
      supportsDirectMessages: true,
      connectionLabel: this.signalingUrl,
      error: this.error,
    };

    this.emit();
  }

  private getRecentMessagesForPeer(peerId: string): DirectMessage[] {
    const conversationId = directConversationId(this.identity.peerId, peerId);
    const messages = this.messagesByConversation[conversationId] ?? [];

    return messages
      .filter((message) => message.deliveryStatus !== "pending")
      .slice(-RECENT_SYNC_LIMIT)
      .map((message) => ({
      kind: "direct-message",
      id: message.id,
      conversationId,
      from: message.fromPeerId,
      fromDisplayName: message.fromDisplayName,
      to: message.toPeerId ?? (message.outgoing ? peerId : this.identity.peerId),
      text: message.text,
      ts: message.ts,
      }));
  }

  private persistHistory(): void {
    saveBrowserHistory(this.identity.peerId, {
      messagesByConversation: this.messagesByConversation,
      knownPeers: this.knownPeers,
    });
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private async flushPendingMessagesForOnlinePeers(): Promise<void> {
    const onlinePeerIds = this.peers
      .filter((peer) => peer.online)
      .map((peer) => peer.peerId);

    await Promise.all(onlinePeerIds.map((peerId) => this.flushPendingMessagesForPeer(peerId)));
  }

  private async flushPendingMessagesForPeer(peerId: string): Promise<void> {
    if (this.browserPeer == null || this.flushingPeers.has(peerId)) {
      return;
    }

    const conversationId = directConversationId(this.identity.peerId, peerId);
    const pendingMessages = (this.messagesByConversation[conversationId] ?? []).filter(
      (message) =>
        message.outgoing &&
        message.deliveryStatus === "pending" &&
        message.toPeerId === peerId
    );

    if (pendingMessages.length === 0) {
      return;
    }

    this.flushingPeers.add(peerId);

    try {
      for (const message of pendingMessages) {
        await this.browserPeer.sendDirectMessage({
          kind: "direct-message",
          id: message.id,
          conversationId: message.conversationId,
          from: message.fromPeerId,
          fromDisplayName: message.fromDisplayName,
          to: message.toPeerId ?? peerId,
          text: message.text,
          ts: message.ts,
        });

        this.markMessageAsSent(message.conversationId, message.id);
      }

      this.persistHistory();
      this.syncState();
    } catch {
      // Keep pending messages in local storage and retry on the next reconnect.
    } finally {
      this.flushingPeers.delete(peerId);
    }
  }

  private markMessageAsSent(conversationId: string, messageId: string): void {
    const existing = this.messagesByConversation[conversationId] ?? [];
    const message = existing.find((entry) => entry.id === messageId);

    if (message == null || message.deliveryStatus === "sent") {
      return;
    }

    this.messagesByConversation = appendConversationMessage(
      this.messagesByConversation,
      {
        ...message,
        deliveryStatus: "sent",
      },
      MAX_STORED_MESSAGES_PER_CONVERSATION
    );
  }
}

type PersistedBrowserHistory = {
  messagesByConversation: MessageStore;
  knownPeers: KnownPeerMap;
};

function storageKey(peerId: string): string {
  return `${STORAGE_PREFIX}:${peerId}`;
}

function loadBrowserHistory(peerId: string): PersistedBrowserHistory {
  try {
    const raw = window.localStorage.getItem(storageKey(peerId));

    if (raw == null) {
      return {
        messagesByConversation: {},
        knownPeers: {},
      };
    }

    const parsed = JSON.parse(raw) as Partial<PersistedBrowserHistory>;

    return {
      messagesByConversation: parsed.messagesByConversation ?? {},
      knownPeers: parsed.knownPeers ?? {},
    };
  } catch {
    return {
      messagesByConversation: {},
      knownPeers: {},
    };
  }
}

function saveBrowserHistory(
  peerId: string,
  history: PersistedBrowserHistory
): void {
  window.localStorage.setItem(storageKey(peerId), JSON.stringify(history));
}
