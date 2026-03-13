export type ReplicationStatus =
  | "idle"
  | "queued"
  | "replicating"
  | "replicated"
  | "skipped"
  | "error";

export type SharedFile = {
  cid: string;
  name: string;
  mimeType: string;
  size: number;
  blockCount: number;
  localBlockCount: number;
  dhtProviderCount: number;
  replicationStatus: ReplicationStatus;
  replicationReason?: string;
  owners: Array<{
    peerId: string;
    displayName?: string;
  }>;
  availableLocally: boolean;
  createdAt: number;
};

export type ChatMessage = {
  from: string;
  displayName?: string;
  text: string;
  ts: number;
};

export type IdentityData = {
  peerId: string;
  displayName: string;
  publicKey: string;
};

export type PeersData = {
  self: {
    peerId: string;
    displayName: string;
  };
  peers: Array<{
    peerId: string;
    displayName: string | null;
  }>;
};

export type DaemonStatus = {
  peerId: string;
  displayName: string;
  httpPort: number;
  p2pPort: number;
  connectedPeers: number;
  autoReplicate: boolean;
  version: string;
};

export type DaemonSnapshot = {
  status: DaemonStatus;
  identity: IdentityData;
  peers: PeersData;
  messages: ChatMessage[];
  files: SharedFile[];
};

export type DaemonApiClient = {
  baseUrl: string;
  getStatus: () => Promise<DaemonStatus>;
  getIdentity: () => Promise<IdentityData>;
  updateIdentity: (displayName: string) => Promise<IdentityData>;
  getPeers: () => Promise<PeersData>;
  getMessages: () => Promise<ChatMessage[]>;
  sendMessage: (text: string) => Promise<void>;
  getFiles: () => Promise<SharedFile[]>;
  uploadFile: (file: File) => Promise<SharedFile | null>;
  getFileDownloadUrl: (cid: string) => string;
  createEventsSource: () => EventSource;
};

function buildErrorMessage(status: number, fallback: string): string {
  return fallback.length > 0 ? fallback : `Falha na API do daemon (${status})`;
}

async function parseErrorMessage(response: Response): Promise<string> {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    try {
      const data = (await response.json()) as { error?: string };
      if (typeof data.error === "string" && data.error.trim().length > 0) {
        return data.error;
      }
    } catch {
      // Ignore body parse errors and fall back to status text.
    }
  }

  try {
    const text = (await response.text()).trim();
    return buildErrorMessage(response.status, text || response.statusText);
  } catch {
    return buildErrorMessage(response.status, response.statusText);
  }
}

export function normalizeDaemonUrl(url: string | undefined): string {
  const fallback = "http://localhost:3000";
  const trimmed = url?.trim();

  if (trimmed == null || trimmed.length === 0) {
    return fallback;
  }

  return trimmed.replace(/\/+$/, "");
}

export function createDaemonApiClient(baseUrl: string): DaemonApiClient {
  const normalizedBaseUrl = normalizeDaemonUrl(baseUrl);

  const requestJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const response = await fetch(`${normalizedBaseUrl}${path}`, init);

    if (!response.ok) {
      throw new Error(await parseErrorMessage(response));
    }

    return (await response.json()) as T;
  };

  return {
    baseUrl: normalizedBaseUrl,
    async getStatus() {
      return requestJson<DaemonStatus>("/api/status");
    },
    async getIdentity() {
      return requestJson<IdentityData>("/api/identity");
    },
    async updateIdentity(displayName: string) {
      return requestJson<IdentityData>("/api/identity", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ displayName }),
      });
    },
    async getPeers() {
      return requestJson<PeersData>("/api/peers");
    },
    async getMessages() {
      const data = await requestJson<{ messages: ChatMessage[] }>("/api/messages");
      return data.messages ?? [];
    },
    async sendMessage(text: string) {
      await requestJson<{ ok: true }>("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
      });
    },
    async getFiles() {
      const data = await requestJson<{ files: SharedFile[] }>("/api/files");
      return data.files ?? [];
    },
    async uploadFile(file: File) {
      return requestJson<SharedFile | null>("/api/files", {
        method: "POST",
        headers: {
          "X-File-Name": file.name,
          "X-File-Type": file.type || "application/octet-stream",
        },
        body: await file.arrayBuffer(),
      });
    },
    getFileDownloadUrl(cid: string) {
      return `${normalizedBaseUrl}/api/files/${encodeURIComponent(cid)}`;
    },
    createEventsSource() {
      return new EventSource(`${normalizedBaseUrl}/api/events`);
    },
  };
}
