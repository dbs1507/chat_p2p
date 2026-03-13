import { useEffect, useState } from "react";
import { useDaemon } from "../lib/daemon-config";
import { type IdentityData } from "../lib/daemon-api";

export default function IdentityPanel() {
  const { client, isOnline, statusError, identity } = useDaemon();
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (identity != null && !saving) {
      setDisplayName(identity.displayName);
    }
  }, [identity, saving]);

  const save = async () => {
    const nextName = displayName.trim();

    if (nextName.length === 0 || saving) {
      return;
    }

    setSaving(true);

    try {
      const data: IdentityData = await client.updateIdentity(nextName);
      setDisplayName(data.displayName);
      setSaveError(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Erro ao guardar nome");
    } finally {
      setSaving(false);
    }
  };

  const error = saveError ?? (!isOnline ? statusError : null);

  if (error != null && identity == null) {
    return (
      <div className="p-3 bg-amber-900/30 rounded text-amber-200 text-sm">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <p className="text-sm text-gray-400">PeerId</p>
        <code className="block text-xs text-gray-300 break-all">
          {identity?.peerId ?? (isOnline ? "Indisponível" : "A carregar...")}
        </code>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Nome deste nó"
          maxLength={32}
          className="flex-1 px-3 py-2 rounded bg-gray-800 text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <button
          onClick={() => void save()}
          disabled={saving || displayName.trim().length === 0}
          className="px-4 py-2 rounded bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Guardar
        </button>
      </div>
      {error != null && (
        <p className="text-sm text-amber-300">{error}</p>
      )}
    </div>
  );
}
