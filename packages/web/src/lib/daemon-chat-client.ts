import {
  createDaemonApiClient,
  normalizeDaemonUrl,
  type DaemonApiClient,
  type DaemonSnapshot,
} from "./daemon-api";
import {
  createEmptyState,
  GLOBAL_ROOM_ID,
  type ChatClient,
  type ChatClientState,
  type ChatPeer,
  type ChatMessageRecord,
} from "./chat-client";

export class DaemonChatClient implements ChatClient {
  private listeners = new Set<(state: ChatClientState) => void>();
  private apiClient: DaemonApiClient;
  private eventSource: EventSource | null = null;
  private state: ChatClientState;

  constructor(private daemonUrl: string) {
    const normalized = normalizeDaemonUrl(daemonUrl);
    this.apiClient = createDaemonApiClient(normalized);
    this.state = createEmptyState("daemon", normalized);
  }

  start(): void {
    this.connect();
  }

  stop(): void {
    this.eventSource?.close();
    this.eventSource = null;
    this.state = {
      ...this.state,
      status: "offline",
    };
    this.emit();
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
    await this.apiClient.updateIdentity(name);
  }

  selectConversation(conversationId: string): void {
    this.state = {
      ...this.state,
      selectedConversationId: conversationId,
    };
    this.emit();
  }

  startConversation(): void {
    this.selectConversation(GLOBAL_ROOM_ID);
  }

  async sendMessage(text: string): Promise<void> {
    await this.apiClient.sendMessage(text);
  }

  async uploadFile(file: File): Promise<void> {
    await this.apiClient.uploadFile(file);
  }

  private connect(): void {
    this.state = {
      ...this.state,
      status: "connecting",
      error: null,
    };
    this.emit();

    const source = this.apiClient.createEventsSource();
    this.eventSource = source;

    source.addEventListener("snapshot", (event) => {
      const payload = JSON.parse((event as MessageEvent<string>).data) as DaemonSnapshot;
      this.state = this.mapSnapshot(payload, this.state.selectedConversationId);
      this.emit();
    });

    source.onerror = () => {
      this.state = {
        ...this.state,
        status: "offline",
        error: "Ligação ao daemon indisponível",
      };
      this.emit();
    };
  }

  private mapSnapshot(
    snapshot: DaemonSnapshot,
    selectedConversationId: string | null
  ): ChatClientState {
    const self: ChatPeer = {
      peerId: snapshot.identity.peerId,
      displayName: snapshot.identity.displayName,
      online: true,
      transport: "daemon",
    };

    const peers: ChatPeer[] = snapshot.peers.peers.map((peer) => ({
      peerId: peer.peerId,
      displayName: peer.displayName ?? peer.peerId,
      online: true,
      transport: "daemon",
    }));

    const messages: ChatMessageRecord[] = snapshot.messages.map((message) => ({
      id: `${message.ts}-${message.from}-${message.text}`,
      conversationId: GLOBAL_ROOM_ID,
      fromPeerId: message.from,
      fromDisplayName: message.displayName ?? message.from,
      text: message.text,
      ts: message.ts,
      outgoing: message.from === snapshot.identity.peerId,
    }));

    const lastMessage = messages[messages.length - 1];

    return {
      mode: "daemon",
      status: "online",
      self,
      peers,
      conversations: [
        {
          id: GLOBAL_ROOM_ID,
          title: "Sala global",
          type: "room",
          unreadCount: 0,
          lastMessageText: lastMessage?.text,
          lastMessageTs: lastMessage?.ts,
        },
      ],
      selectedConversationId: selectedConversationId ?? GLOBAL_ROOM_ID,
      messages,
      files: snapshot.files,
      supportsFiles: true,
      supportsDirectMessages: false,
      connectionLabel: this.apiClient.baseUrl,
      error: null,
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}
