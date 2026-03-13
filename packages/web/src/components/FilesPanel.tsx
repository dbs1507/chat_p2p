import { useState } from "react";
import { useDaemon } from "../lib/daemon-config";

export default function FilesPanel() {
  const { client, isOnline, statusError, files } = useDaemon();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const onFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (file == null) {
      return;
    }

    setUploading(true);

    try {
      await client.uploadFile(file);
      event.target.value = "";
      setUploadError(null);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Erro ao enviar arquivo");
    } finally {
      setUploading(false);
    }
  };

  const formatBytes = (value: number) => {
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  };

  const error = uploadError ?? (!isOnline ? statusError : null);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <label className="inline-flex items-center px-4 py-2 rounded bg-blue-600 text-white font-medium hover:bg-blue-500 cursor-pointer">
          <input
            type="file"
            className="hidden"
            onChange={(e) => void onFileChange(e)}
            disabled={uploading}
          />
          {uploading ? "Enviando..." : "Selecionar arquivo"}
        </label>
        <span className="text-sm text-gray-400">
          Limite atual: 5 MB por arquivo
        </span>
      </div>

      {error != null && (
        <div className="p-3 bg-amber-900/30 rounded text-amber-200 text-sm">
          {error}
        </div>
      )}

      <div className="space-y-2">
        {!isOnline && files.length === 0 ? (
          <p className="text-sm text-gray-500">A carregar arquivos...</p>
        ) : files.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum arquivo conhecido ainda.</p>
        ) : (
          files.map((file) => (
            <div
              key={file.cid}
              className="rounded border border-gray-700 bg-gray-900/40 p-3 flex items-start justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-sm text-gray-100 truncate">{file.name}</p>
                <p className="text-xs text-gray-400">
                  {formatBytes(file.size)} · {file.mimeType}
                </p>
                <p className="text-xs text-gray-400">
                  Blocos locais: {file.localBlockCount}/{file.blockCount}
                </p>
                <p className="text-xs text-gray-400">
                  Provedores no DHT: {file.dhtProviderCount}
                </p>
                <p className="text-xs text-gray-400">
                  Replicação: {file.replicationStatus}
                </p>
                {file.replicationReason != null && (
                  <p className="text-xs text-gray-500">
                    Motivo: {file.replicationReason}
                  </p>
                )}
                <p className="text-xs text-gray-500 truncate">
                  CID: {file.cid}
                </p>
                <p className="text-xs text-gray-400 truncate">
                  Donos:{" "}
                  {file.owners
                    .map((owner) => owner.displayName || owner.peerId)
                    .join(", ")}
                </p>
              </div>
              <a
                href={client.getFileDownloadUrl(file.cid)}
                className="shrink-0 px-3 py-2 rounded bg-gray-700 text-sm text-white hover:bg-gray-600"
              >
                Baixar
              </a>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
