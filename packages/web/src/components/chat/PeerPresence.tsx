import type { ChatPeer } from "../../lib/chat-client";

type PeerPresenceProps = {
  peers: ChatPeer[];
  supportsDirectMessages: boolean;
  onStartConversation: (peerId: string) => void;
};

export default function PeerPresence({
  peers,
  supportsDirectMessages,
  onStartConversation,
}: PeerPresenceProps) {
  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900/40 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-white">Peers</h3>
        <span className="text-xs text-gray-500">{peers.length}</span>
      </div>

      {peers.length === 0 ? (
        <p className="text-sm text-gray-500">Nenhum peer conhecido.</p>
      ) : (
        <div className="space-y-2">
          {peers.map((peer) => (
            <div
              key={peer.peerId}
              className="rounded-2xl border border-gray-800 bg-gray-950/60 p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-800 text-sm font-semibold text-gray-200">
                    {getInitials(peer.displayName)}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-100">
                      {peer.displayName}
                    </p>
                    <p className="truncate text-xs text-gray-500">{peer.peerId}</p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-2 py-1 text-[11px] ${
                    peer.online
                      ? "bg-emerald-900/40 text-emerald-200"
                      : "bg-gray-800 text-gray-400"
                  }`}
                >
                  {peer.online ? "online" : "offline"}
                </span>
              </div>

              {supportsDirectMessages && (
                <button
                  type="button"
                  onClick={() => onStartConversation(peer.peerId)}
                  className="mt-3 rounded-lg bg-gray-800 px-3 py-2 text-xs text-white transition hover:bg-gray-700"
                >
                  Conversar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function getInitials(title: string): string {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}
