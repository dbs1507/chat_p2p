import { useEffect, useMemo, useState } from "react";
import Composer from "./components/chat/Composer";
import ConversationList from "./components/chat/ConversationList";
import ConversationView from "./components/chat/ConversationView";
import PeerPresence from "./components/chat/PeerPresence";
import SharedFilesPanel from "./components/chat/SharedFilesPanel";
import { createDaemonApiClient } from "./lib/daemon-api";
import { useChatRuntime } from "./lib/chat-runtime";

export default function App() {
  const {
    state,
    mode,
    setMode,
    daemonUrl,
    setDaemonUrl,
    useAutoDaemonUrl,
    signalingUrl,
    setSignalingUrl,
    useAutoSignalingUrl,
    setDisplayName,
    selectConversation,
    startConversation,
    sendMessage,
    uploadFile,
  } = useChatRuntime();
  const [nextDaemonUrl, setNextDaemonUrl] = useState(daemonUrl);
  const [nextSignalingUrl, setNextSignalingUrl] = useState(signalingUrl);
  const [displayName, setDisplayNameInput] = useState("");
  const [mobileSection, setMobileSection] = useState<"sidebar" | "conversation">("sidebar");
  const selectedConversation = state.conversations.find(
    (conversation) => conversation.id === state.selectedConversationId
  ) ?? null;
  const daemonDownloadClient = useMemo(
    () => createDaemonApiClient(daemonUrl),
    [daemonUrl]
  );

  useEffect(() => {
    setNextDaemonUrl(daemonUrl);
  }, [daemonUrl]);

  useEffect(() => {
    setNextSignalingUrl(signalingUrl);
  }, [signalingUrl]);

  useEffect(() => {
    setDisplayNameInput(state.self?.displayName ?? "");
  }, [state.self?.displayName]);

  useEffect(() => {
    if (selectedConversation != null) {
      setMobileSection("conversation");
    }
  }, [selectedConversation]);

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 lg:h-screen lg:flex-row lg:overflow-hidden lg:gap-6 lg:py-6">
        <aside
          className={`w-full space-y-4 rounded-3xl border border-gray-800 bg-gray-900/50 p-4 lg:w-[320px] lg:shrink-0 lg:overflow-y-auto ${
            mobileSection === "conversation" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="rounded-2xl border border-gray-800 bg-gradient-to-br from-blue-600/15 to-gray-950 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold text-white">Chat P2P</h1>
                <p className="mt-1 text-sm text-gray-400">
                  Mensagens entre peers com browser peer ou daemon local.
                </p>
              </div>
              <span
                className={`rounded-full px-2 py-1 text-xs ${
                  state.status === "online"
                    ? "bg-emerald-900/40 text-emerald-200"
                    : state.status === "connecting"
                      ? "bg-amber-900/40 text-amber-200"
                      : "bg-gray-800 text-gray-400"
                }`}
              >
                {state.status}
              </span>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-900 text-sm font-semibold text-white">
                {getInitials(state.self?.displayName ?? "Você")}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-white">
                  {state.self?.displayName ?? "A carregar..."}
                </p>
                <p className="truncate text-xs text-gray-500">
                  {state.connectionLabel}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4">
            <p className="mb-3 text-sm font-medium text-white">Modo</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("browser")}
                className={`rounded-xl px-3 py-2 text-sm ${
                  mode === "browser"
                    ? "bg-blue-600 text-white"
                    : "bg-gray-900 text-gray-300"
                }`}
              >
                Browser peer
              </button>
              <button
                type="button"
                onClick={() => setMode("daemon")}
                className={`rounded-xl px-3 py-2 text-sm ${
                  mode === "daemon"
                    ? "bg-blue-600 text-white"
                    : "bg-gray-900 text-gray-300"
                }`}
              >
                Daemon
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4 space-y-3">
            <div>
              <p className="text-sm font-medium text-white">Identidade</p>
              <p className="mt-1 text-xs text-gray-500 break-all">
                {state.self?.peerId ?? "A carregar peerId..."}
              </p>
            </div>
            <input
              type="text"
              value={displayName}
              onChange={(event) => setDisplayNameInput(event.target.value)}
              maxLength={32}
              className="w-full rounded-xl bg-gray-900 px-3 py-2 text-sm text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={() => void setDisplayName(displayName)}
              disabled={displayName.trim().length === 0}
              className="rounded-xl bg-gray-800 px-3 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-50"
            >
              Atualizar nome
            </button>
          </div>

          <details className="rounded-2xl border border-gray-800 bg-gray-950/60 p-4">
            <summary className="cursor-pointer list-none text-sm font-medium text-white">
              Configuração avançada
            </summary>
            <div className="mt-4 space-y-3">
              {mode === "daemon" ? (
                <div className="space-y-2">
                  <label className="text-xs text-gray-500">Daemon URL</label>
                  <input
                    type="url"
                    value={nextDaemonUrl}
                    onChange={(event) => setNextDaemonUrl(event.target.value)}
                    className="w-full rounded-xl bg-gray-900 px-3 py-2 text-sm text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setDaemonUrl(nextDaemonUrl)}
                      className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
                    >
                      Guardar daemon
                    </button>
                    <button
                      type="button"
                      onClick={useAutoDaemonUrl}
                      className="rounded-xl bg-gray-800 px-3 py-2 text-sm font-medium text-white hover:bg-gray-700"
                    >
                      Usar host atual
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="text-xs text-gray-500">Signaling URL</label>
                  <input
                    type="text"
                    value={nextSignalingUrl}
                    onChange={(event) => setNextSignalingUrl(event.target.value)}
                    className="w-full rounded-xl bg-gray-900 px-3 py-2 text-sm text-gray-100 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSignalingUrl(nextSignalingUrl)}
                      className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500"
                    >
                      Guardar signaling
                    </button>
                    <button
                      type="button"
                      onClick={useAutoSignalingUrl}
                      className="rounded-xl bg-gray-800 px-3 py-2 text-sm font-medium text-white hover:bg-gray-700"
                    >
                      Usar host atual
                    </button>
                  </div>
                </div>
              )}

              <p className="text-xs text-gray-500">
                Endpoint atual: {state.connectionLabel}
              </p>
              {state.error != null && (
                <div className="rounded-xl bg-amber-900/30 px-3 py-2 text-sm text-amber-200">
                  {state.error}
                </div>
              )}
            </div>
          </details>

          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-white">Conversas</p>
              <span className="text-xs text-gray-500">
                {state.conversations.length}
              </span>
            </div>
            <ConversationList
              conversations={state.conversations}
              selectedConversationId={state.selectedConversationId}
              onSelect={(conversationId) => {
                selectConversation(conversationId);
                setMobileSection("conversation");
              }}
            />
          </div>
        </aside>

        <main
          className={`flex min-h-[520px] flex-1 flex-col gap-4 lg:min-h-0 lg:overflow-hidden ${
            mobileSection === "sidebar" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="grid flex-1 gap-4 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-h-[520px] flex-col lg:min-h-0">
              <ConversationView
                conversation={selectedConversation}
                messages={state.messages}
                onBack={() => setMobileSection("sidebar")}
              />
              <Composer
                disabled={selectedConversation == null}
                placeholder={
                  selectedConversation == null
                    ? "Seleciona uma conversa para enviar"
                    : mode === "browser"
                      ? "Mensagem privada para este peer"
                      : "Mensagem para a sala global"
                }
                onSend={sendMessage}
              />
            </div>

            <div className="space-y-4 lg:overflow-y-auto">
              <PeerPresence
                peers={state.peers}
                supportsDirectMessages={state.supportsDirectMessages}
                onStartConversation={startConversation}
              />
              <SharedFilesPanel
                files={state.files}
                disabled={state.status !== "online"}
                uploadEnabled={state.supportsFiles}
                onUpload={uploadFile}
                getDownloadUrl={
                  state.supportsFiles
                    ? (cid) => daemonDownloadClient.getFileDownloadUrl(cid)
                    : undefined
                }
              />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}
