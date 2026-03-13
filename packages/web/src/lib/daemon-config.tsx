import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createDaemonApiClient,
  normalizeDaemonUrl,
  type DaemonApiClient,
  type DaemonSnapshot,
  type DaemonStatus,
  type IdentityData,
  type PeersData,
  type ChatMessage,
  type SharedFile,
} from "./daemon-api";

const STORAGE_KEY = "chat-p2p.daemon-url";

type DaemonContextValue = {
  daemonUrl: string;
  setDaemonUrl: (url: string) => void;
  client: DaemonApiClient;
  status: DaemonStatus | null;
  identity: IdentityData | null;
  peers: PeersData | null;
  messages: ChatMessage[];
  files: SharedFile[];
  statusError: string | null;
  isOnline: boolean;
  isLoadingStatus: boolean;
  lastStatusUpdated: number | null;
  refreshStatus: () => Promise<void>;
};

const DaemonContext = createContext<DaemonContextValue | null>(null);

function getInitialDaemonUrl(): string {
  if (typeof window === "undefined") {
    return normalizeDaemonUrl(import.meta.env.VITE_DAEMON_URL);
  }

  return normalizeDaemonUrl(
    window.localStorage.getItem(STORAGE_KEY) ?? import.meta.env.VITE_DAEMON_URL
  );
}

export function DaemonProvider({ children }: { children: ReactNode }) {
  const [daemonUrl, setDaemonUrlState] = useState(getInitialDaemonUrl);
  const [snapshot, setSnapshot] = useState<DaemonSnapshot | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [lastStatusUpdated, setLastStatusUpdated] = useState<number | null>(null);
  const [connectionNonce, setConnectionNonce] = useState(0);

  const setDaemonUrl = useCallback((nextUrl: string) => {
    const normalized = normalizeDaemonUrl(nextUrl);
    setDaemonUrlState(normalized);
    setSnapshot(null);
    setStatusError(null);
    setIsLoadingStatus(true);
    window.localStorage.setItem(STORAGE_KEY, normalized);
  }, []);

  const client = useMemo(() => createDaemonApiClient(daemonUrl), [daemonUrl]);

  useEffect(() => {
    setSnapshot(null);
    setIsLoadingStatus(true);
    setStatusError(null);

    const source = client.createEventsSource();

    source.addEventListener("snapshot", (event) => {
      try {
        const nextSnapshot = JSON.parse(
          (event as MessageEvent<string>).data
        ) as DaemonSnapshot;
        setSnapshot(nextSnapshot);
        setStatusError(null);
        setLastStatusUpdated(Date.now());
      } catch {
        setStatusError("Falha ao interpretar atualização em tempo real do daemon");
      } finally {
        setIsLoadingStatus(false);
      }
    });

    source.onerror = () => {
      setStatusError("Ligação em tempo real ao daemon indisponível");
      setIsLoadingStatus(false);
    };

    return () => {
      source.close();
    };
  }, [client, connectionNonce]);

  const refreshStatus = useCallback(async () => {
    setConnectionNonce((current) => current + 1);
  }, []);

  const value = useMemo<DaemonContextValue>(
    () => ({
      daemonUrl,
      setDaemonUrl,
      client,
      status: snapshot?.status ?? null,
      identity: snapshot?.identity ?? null,
      peers: snapshot?.peers ?? null,
      messages: snapshot?.messages ?? [],
      files: snapshot?.files ?? [],
      statusError,
      isOnline: statusError == null && snapshot != null,
      isLoadingStatus,
      lastStatusUpdated,
      refreshStatus,
    }),
    [
      client,
      daemonUrl,
      isLoadingStatus,
      lastStatusUpdated,
      refreshStatus,
      setDaemonUrl,
      snapshot,
      statusError,
    ]
  );

  return <DaemonContext.Provider value={value}>{children}</DaemonContext.Provider>;
}

export function useDaemon() {
  const value = useContext(DaemonContext);

  if (value == null) {
    throw new Error("useDaemon must be used inside DaemonProvider");
  }

  return value;
}
