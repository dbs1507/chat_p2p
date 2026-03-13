import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { BrowserChatClient } from "./browser-chat-client";
import { DaemonChatClient } from "./daemon-chat-client";
import { normalizeDaemonUrl } from "./daemon-api";
import {
  createEmptyState,
  type ChatClient,
  type ChatClientState,
  type TransportMode,
} from "./chat-client";

const MODE_STORAGE_KEY = "chat-p2p.transport-mode";
const DAEMON_URL_STORAGE_KEY = "chat-p2p.daemon-url";
const SIGNALING_URL_STORAGE_KEY = "chat-p2p.signaling-url";

type StoredEndpointConfig = {
  mode: "auto" | "manual";
  url: string;
};

type ChatRuntimeContextValue = {
  state: ChatClientState;
  mode: TransportMode;
  setMode: (mode: TransportMode) => void;
  daemonUrl: string;
  setDaemonUrl: (url: string) => void;
  useAutoDaemonUrl: () => void;
  signalingUrl: string;
  setSignalingUrl: (url: string) => void;
  useAutoSignalingUrl: () => void;
  setDisplayName: (displayName: string) => Promise<void>;
  selectConversation: (conversationId: string) => void;
  startConversation: (peerId: string) => void;
  sendMessage: (text: string) => Promise<void>;
  uploadFile: (file: File) => Promise<void>;
};

const ChatRuntimeContext = createContext<ChatRuntimeContextValue | null>(null);

function getInitialMode(): TransportMode {
  return (window.localStorage.getItem(MODE_STORAGE_KEY) as TransportMode | null) ?? "browser";
}

function getCurrentHost(): string {
  return window.location.hostname || "localhost";
}

function getCurrentHttpProtocol(): "http:" | "https:" {
  return window.location.protocol === "https:" ? "https:" : "http:";
}

function getCurrentWsProtocol(): "ws:" | "wss:" {
  return getCurrentHttpProtocol() === "https:" ? "wss:" : "ws:";
}

function getAutoDaemonUrl(): string {
  const host = getCurrentHost();
  return normalizeDaemonUrl(`${getCurrentHttpProtocol()}//${host}:3000`);
}

function normalizeSignalingUrl(url: string): string {
  const trimmed = url.trim();

  if (trimmed.length === 0) {
    return `${getCurrentWsProtocol()}//${getCurrentHost()}:3100`;
  }

  if (trimmed.startsWith("ws://") || trimmed.startsWith("wss://")) {
    return trimmed.replace(/\/+$/, "");
  }

  if (trimmed.startsWith("http://")) {
    return `ws://${trimmed.slice("http://".length)}`.replace(/\/+$/, "");
  }

  if (trimmed.startsWith("https://")) {
    return `wss://${trimmed.slice("https://".length)}`.replace(/\/+$/, "");
  }

  return `${getCurrentWsProtocol()}//${trimmed.replace(/\/+$/, "")}`;
}

function getAutoSignalingUrl(): string {
  return normalizeSignalingUrl(`${getCurrentWsProtocol()}//${getCurrentHost()}:3100`);
}

function loadStoredEndpointConfig(
  storageKey: string,
  fallbackUrl: string,
  normalizer: (value: string) => string
): StoredEndpointConfig {
  try {
    const raw = window.localStorage.getItem(storageKey);

    if (raw == null) {
      return {
        mode: "auto",
        url: fallbackUrl,
      };
    }

    const parsed = JSON.parse(raw) as Partial<StoredEndpointConfig>;

    if (parsed != null && typeof parsed.url === "string") {
      if (parsed.mode === "manual") {
        return {
          mode: "manual",
          url: normalizer(parsed.url),
        };
      }

      return {
        mode: "auto",
        url: fallbackUrl,
      };
    }

    if (typeof raw === "string") {
      return {
        mode: "manual",
        url: normalizer(raw),
      };
    }
  } catch {
    // Ignore malformed persisted endpoint config and fall back to auto mode.
  }

  return {
    mode: "auto",
    url: fallbackUrl,
  };
}

function persistEndpointConfig(storageKey: string, config: StoredEndpointConfig): void {
  window.localStorage.setItem(storageKey, JSON.stringify(config));
}

function getInitialDaemonUrl(): string {
  const envUrl = import.meta.env.VITE_DAEMON_URL;
  const autoUrl = envUrl != null ? normalizeDaemonUrl(envUrl) : getAutoDaemonUrl();
  return loadStoredEndpointConfig(
    DAEMON_URL_STORAGE_KEY,
    autoUrl,
    normalizeDaemonUrl
  ).url;
}

function getInitialSignalingUrl(): string {
  return loadStoredEndpointConfig(
    SIGNALING_URL_STORAGE_KEY,
    getAutoSignalingUrl(),
    normalizeSignalingUrl
  ).url;
}

export function ChatRuntimeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<TransportMode>(getInitialMode);
  const [daemonUrl, setDaemonUrlState] = useState(getInitialDaemonUrl);
  const [signalingUrl, setSignalingUrlState] = useState(getInitialSignalingUrl);
  const [state, setState] = useState<ChatClientState>(() =>
    createEmptyState(mode, mode === "daemon" ? daemonUrl : signalingUrl)
  );

  const client = useMemo<ChatClient>(() => {
    return mode === "daemon"
      ? new DaemonChatClient(daemonUrl)
      : new BrowserChatClient(signalingUrl);
  }, [daemonUrl, mode, signalingUrl]);

  useEffect(() => {
    const unsubscribe = client.subscribe(setState);
    void client.start();

    return () => {
      unsubscribe();
      client.stop();
    };
  }, [client]);

  const value = useMemo<ChatRuntimeContextValue>(
    () => ({
      state,
      mode,
      setMode: (nextMode) => {
        setModeState(nextMode);
        window.localStorage.setItem(MODE_STORAGE_KEY, nextMode);
      },
      daemonUrl,
      setDaemonUrl: (nextUrl) => {
        const normalized = normalizeDaemonUrl(nextUrl);
        setDaemonUrlState(normalized);
        persistEndpointConfig(DAEMON_URL_STORAGE_KEY, {
          mode: "manual",
          url: normalized,
        });
      },
      useAutoDaemonUrl: () => {
        const nextUrl = getAutoDaemonUrl();
        setDaemonUrlState(nextUrl);
        persistEndpointConfig(DAEMON_URL_STORAGE_KEY, {
          mode: "auto",
          url: nextUrl,
        });
      },
      signalingUrl,
      setSignalingUrl: (nextUrl) => {
        const normalized = normalizeSignalingUrl(nextUrl);
        setSignalingUrlState(normalized);
        persistEndpointConfig(SIGNALING_URL_STORAGE_KEY, {
          mode: "manual",
          url: normalized,
        });
      },
      useAutoSignalingUrl: () => {
        const nextUrl = getAutoSignalingUrl();
        setSignalingUrlState(nextUrl);
        persistEndpointConfig(SIGNALING_URL_STORAGE_KEY, {
          mode: "auto",
          url: nextUrl,
        });
      },
      setDisplayName: async (displayName) => {
        await client.setDisplayName(displayName);
      },
      selectConversation: (conversationId) => {
        client.selectConversation(conversationId);
      },
      startConversation: (peerId) => {
        client.startConversation(peerId);
      },
      sendMessage: async (text) => {
        await client.sendMessage(text);
      },
      uploadFile: async (file) => {
        if (client.uploadFile == null) {
          throw new Error("Este modo não suporta arquivos");
        }

        await client.uploadFile(file);
      },
    }),
    [client, daemonUrl, mode, signalingUrl, state]
  );

  return (
    <ChatRuntimeContext.Provider value={value}>
      {children}
    </ChatRuntimeContext.Provider>
  );
}

export function useChatRuntime() {
  const value = useContext(ChatRuntimeContext);

  if (value == null) {
    throw new Error("useChatRuntime must be used inside ChatRuntimeProvider");
  }

  return value;
}
