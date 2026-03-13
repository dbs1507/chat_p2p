import {
  type BrowserPeerMessage,
  type DirectMessage,
} from "@chat-p2p/core";
import { createBrowserRandomId, type BrowserIdentity } from "./browser-identity";

type SignalPayload = {
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};

type SignalServerMessage =
  | {
      type: "welcome";
      peers: Array<{
        peerId: string;
        displayName: string;
      }>;
    }
  | {
      type: "peer-joined" | "peer-updated";
      peer: {
        peerId: string;
        displayName: string;
      };
    }
  | {
      type: "peer-left";
      peerId: string;
    }
  | {
      type: "signal";
      from: string;
      signal: SignalPayload;
    };

type SignalServerClientMessage =
  | {
      type: "join";
      peerId: string;
      displayName: string;
    }
  | {
      type: "update-profile";
      peerId: string;
      displayName: string;
    }
  | {
      type: "signal";
      from: string;
      to: string;
      signal: SignalPayload;
    };

type PeerPresence = {
  peerId: string;
  displayName: string;
  online: boolean;
};

type ConnectionRecord = {
  pc: RTCPeerConnection;
  channel?: RTCDataChannel;
  openPromise: Promise<RTCDataChannel>;
  resolveOpen: (channel: RTCDataChannel) => void;
  rejectOpen: (error: Error) => void;
};

type BrowserPeerSnapshot = {
  self: BrowserIdentity;
  peers: PeerPresence[];
  messages: DirectMessage[];
  status: "connecting" | "online" | "offline";
  error: string | null;
};

type BrowserPeerPacket = BrowserPeerMessage;

type BrowserPeerOptions = {
  signalingUrl: string;
  identity: BrowserIdentity;
  getRecentMessagesForPeer: (peerId: string) => DirectMessage[];
  onSnapshot: (snapshot: BrowserPeerSnapshot) => void;
};

const ICE_SERVERS: RTCConfiguration["iceServers"] = [
  { urls: "stun:stun.l.google.com:19302" },
];

export class BrowserPeer {
  private signalingUrl: string;
  private identity: BrowserIdentity;
  private onSnapshot: BrowserPeerOptions["onSnapshot"];
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private stopped = false;
  private peers = new Map<string, PeerPresence>();
  private connections = new Map<string, ConnectionRecord>();
  private messages: DirectMessage[] = [];
  private status: BrowserPeerSnapshot["status"] = "connecting";
  private error: string | null = null;

  constructor(options: BrowserPeerOptions) {
    this.signalingUrl = normalizeSignalingUrl(options.signalingUrl);
    this.identity = options.identity;
    this.getRecentMessagesForPeer = options.getRecentMessagesForPeer;
    this.onSnapshot = options.onSnapshot;
  }

  private getRecentMessagesForPeer: BrowserPeerOptions["getRecentMessagesForPeer"];

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;

    if (this.reconnectTimer != null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.ws?.close();
    this.ws = null;

    for (const connection of this.connections.values()) {
      connection.channel?.close();
      connection.pc.close();
    }

    this.connections.clear();
    this.peers.clear();
    this.status = "offline";
    this.emit();
  }

  updateIdentity(identity: BrowserIdentity): void {
    this.identity = identity;

    this.sendSignalMessage({
      type: "update-profile",
      peerId: identity.peerId,
      displayName: identity.displayName,
    });

    for (const [peerId, connection] of this.connections) {
      if (connection.channel?.readyState === "open") {
        this.sendPacket(peerId, {
          kind: "presence",
          peerId: identity.peerId,
          displayName: identity.displayName,
          ts: Date.now(),
        });
      }
    }

    this.emit();
  }

  getSnapshot(): BrowserPeerSnapshot {
    return {
      self: this.identity,
      peers: Array.from(this.peers.values()).sort((a, b) => a.displayName.localeCompare(b.displayName)),
      messages: [...this.messages].sort((a, b) => a.ts - b.ts),
      status: this.status,
      error: this.error,
    };
  }

  async sendDirectMessage(packet: DirectMessage): Promise<DirectMessage> {
    const channel = await this.waitForChannel(packet.to);
    channel.send(JSON.stringify(packet));
    this.pushMessage(packet);
    this.emit();

    return packet;
  }

  private connect(): void {
    this.status = "connecting";
    this.error = null;
    this.emit();

    const ws = new WebSocket(this.signalingUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.status = "online";
      this.error = null;
      this.sendSignalMessage({
        type: "join",
        peerId: this.identity.peerId,
        displayName: this.identity.displayName,
      });
      this.emit();
    };

    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data) as SignalServerMessage;
        void this.handleSignalServerMessage(message);
      } catch {
        this.error = "Mensagem inválida do signaling server";
        this.emit();
      }
    };

    ws.onerror = () => {
      this.error = "Falha na ligação ao signaling server";
      this.emit();
    };

    ws.onclose = () => {
      this.status = "offline";
      this.error = this.stopped ? null : "Ligação ao signaling server encerrada";
      this.emit();

      if (!this.stopped) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    };
  }

  private async handleSignalServerMessage(message: SignalServerMessage): Promise<void> {
    if (message.type === "welcome") {
      for (const peer of message.peers) {
        this.upsertPeer(peer.peerId, peer.displayName, true);
        this.ensureConnection(peer.peerId);
      }
      this.emit();
      return;
    }

    if (message.type === "peer-joined") {
      this.upsertPeer(message.peer.peerId, message.peer.displayName, true);
      this.ensureConnection(message.peer.peerId);
      this.emit();
      return;
    }

    if (message.type === "peer-updated") {
      this.upsertPeer(message.peer.peerId, message.peer.displayName, true);
      this.emit();
      return;
    }

    if (message.type === "peer-left") {
      const peer = this.peers.get(message.peerId);

      if (peer != null) {
        this.peers.set(message.peerId, {
          ...peer,
          online: false,
        });
      }

      const connection = this.connections.get(message.peerId);
      connection?.channel?.close();
      connection?.pc.close();
      this.connections.delete(message.peerId);
      this.emit();
      return;
    }

    if (message.type === "signal") {
      await this.handleRemoteSignal(message.from, message.signal);
    }
  }

  private upsertPeer(peerId: string, displayName: string, online: boolean): void {
    if (peerId === this.identity.peerId) {
      return;
    }

    this.peers.set(peerId, {
      peerId,
      displayName,
      online,
    });
  }

  private ensureConnection(peerId: string): ConnectionRecord {
    const existing = this.connections.get(peerId);

    if (existing != null) {
      return existing;
    }

    let resolveOpen!: (channel: RTCDataChannel) => void;
    let rejectOpen!: (error: Error) => void;
    const openPromise = new Promise<RTCDataChannel>((resolve, reject) => {
      resolveOpen = resolve;
      rejectOpen = reject;
    });

    const pc = new RTCPeerConnection({
      iceServers: ICE_SERVERS,
    });

    const record: ConnectionRecord = {
      pc,
      openPromise,
      resolveOpen,
      rejectOpen,
    };

    this.connections.set(peerId, record);

    pc.onicecandidate = (event) => {
      if (event.candidate == null) {
        return;
      }

      this.sendSignalMessage({
        type: "signal",
        from: this.identity.peerId,
        to: peerId,
        signal: {
          candidate: event.candidate.toJSON(),
        },
      });
    };

    pc.ondatachannel = (event) => {
      this.attachDataChannel(peerId, record, event.channel);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        record.rejectOpen(new Error("Ligação WebRTC falhou"));
        this.connections.delete(peerId);
      }
    };

    const shouldInitiate = this.identity.peerId.localeCompare(peerId) < 0;

    if (shouldInitiate) {
      const channel = pc.createDataChannel("chat");
      this.attachDataChannel(peerId, record, channel);

      void (async () => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.sendSignalMessage({
          type: "signal",
          from: this.identity.peerId,
          to: peerId,
          signal: {
            description: offer,
          },
        });
      })().catch((err) => {
        record.rejectOpen(err instanceof Error ? err : new Error("Falha ao criar offer"));
      });
    }

    return record;
  }

  private attachDataChannel(
    peerId: string,
    record: ConnectionRecord,
    channel: RTCDataChannel
  ): void {
    record.channel = channel;

    channel.onopen = () => {
      record.resolveOpen(channel);
      this.sendPacket(peerId, {
        kind: "presence",
        peerId: this.identity.peerId,
        displayName: this.identity.displayName,
        ts: Date.now(),
      });
      this.sendPacket(peerId, {
        kind: "history-sync",
        peerId: this.identity.peerId,
        messages: this.getRecentMessagesForPeer(peerId),
        ts: Date.now(),
      });
    };

    channel.onmessage = (event) => {
      try {
        const packet = JSON.parse(event.data) as BrowserPeerMessage;

        if (packet.kind === "presence") {
          this.upsertPeer(packet.peerId, packet.displayName, true);
          this.emit();
          return;
        }

        if (packet.kind === "history-sync") {
          for (const message of packet.messages) {
            this.pushMessage(message);
          }
          this.emit();
          return;
        }

        this.pushMessage(packet);
        this.emit();
      } catch {
        this.error = "Mensagem WebRTC inválida recebida";
        this.emit();
      }
    };

    channel.onclose = () => {
      if (record.channel === channel) {
        record.channel = undefined;
      }
    };
  }

  private async handleRemoteSignal(from: string, signal: SignalPayload): Promise<void> {
    const record = this.ensureConnection(from);

    if (signal.description != null) {
      await record.pc.setRemoteDescription(signal.description);

      if (signal.description.type === "offer") {
        const answer = await record.pc.createAnswer();
        await record.pc.setLocalDescription(answer);
        this.sendSignalMessage({
          type: "signal",
          from: this.identity.peerId,
          to: from,
          signal: {
            description: answer,
          },
        });
      }
    }

    if (signal.candidate != null) {
      await record.pc.addIceCandidate(signal.candidate);
    }
  }

  private async waitForChannel(peerId: string): Promise<RTCDataChannel> {
    const record = this.ensureConnection(peerId);

    if (record.channel?.readyState === "open") {
      return record.channel;
    }

    return Promise.race([
      record.openPromise,
      new Promise<never>((_, reject) => {
        window.setTimeout(() => {
          reject(new Error("Ligação WebRTC demorou demasiado"));
        }, 6000);
      }),
    ]);
  }

  private sendPacket(peerId: string, packet: BrowserPeerPacket): void {
    const record = this.connections.get(peerId);

    if (record?.channel?.readyState === "open") {
      record.channel.send(JSON.stringify(packet));
    }
  }

  private pushMessage(message: DirectMessage): void {
    if (this.messages.some((entry) => entry.id === message.id)) {
      return;
    }

    this.messages.push(message);
  }

  private sendSignalMessage(message: SignalServerClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private emit(): void {
    this.onSnapshot(this.getSnapshot());
  }
}

function normalizeSignalingUrl(url: string): string {
  const trimmed = url.trim();

  if (trimmed.startsWith("ws://") || trimmed.startsWith("wss://")) {
    return trimmed;
  }

  if (trimmed.startsWith("http://")) {
    return `ws://${trimmed.slice("http://".length)}`;
  }

  if (trimmed.startsWith("https://")) {
    return `wss://${trimmed.slice("https://".length)}`;
  }

  return `ws://${trimmed.replace(/\/+$/, "")}`;
}

export function createDirectMessagePacket(
  identity: BrowserIdentity,
  to: string,
  text: string
): DirectMessage {
  return {
    kind: "direct-message",
    id: createBrowserRandomId("msg"),
    conversationId: directConversationId(identity.peerId, to),
    from: identity.peerId,
    fromDisplayName: identity.displayName,
    to,
    text,
    ts: Date.now(),
  };
}

function directConversationId(a: string, b: string): string {
  return ["dm", ...[a, b].sort()].join(":");
}
