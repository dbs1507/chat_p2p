import { useDaemon } from "../lib/daemon-config";

export default function PeersList() {
  const { peers: data, isOnline, statusError } = useDaemon();
  const error = !isOnline ? statusError : null;

  if (error) {
    return (
      <div className="p-3 bg-amber-900/30 rounded text-amber-200 text-sm">
        {error}. Certifica-te que o daemon está a correr
        {" "}
        (`node apps/node-daemon/dist/index.js`).
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-3 text-gray-400 text-sm">
        {isOnline ? "Nenhum dado disponível." : "A carregar peers..."}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-gray-400">
        Este nó:{" "}
        <span className="text-gray-200">{data.self.displayName}</span>
      </p>
      <p className="text-sm text-gray-400">
        PeerId local: <code className="text-gray-300">{data.self.peerId}</code>
      </p>
      <p className="text-sm text-gray-400">
        Peers conectados: {data.peers.length}
      </p>
      {data.peers.length > 0 && (
        <ul className="text-sm text-gray-300 space-y-1">
          {data.peers.map((p) => (
            <li key={p.peerId} className="truncate">
              <span className="text-gray-200">
                {p.displayName ?? "Sem nome"}
              </span>
              {" "}
              <span className="font-mono text-gray-500">
                ({p.peerId})
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
