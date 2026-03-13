import { useState } from "react";
import type { SharedFile } from "../../lib/daemon-api";

type SharedFilesPanelProps = {
  files: SharedFile[];
  disabled: boolean;
  uploadEnabled: boolean;
  onUpload: (file: File) => Promise<void>;
  getDownloadUrl?: (cid: string) => string;
};

export default function SharedFilesPanel({
  files,
  disabled,
  uploadEnabled,
  onUpload,
  getDownloadUrl,
}: SharedFilesPanelProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (file == null) {
      return;
    }

    setUploading(true);

    try {
      await onUpload(file);
      event.target.value = "";
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao enviar arquivo");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900/40 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-white">Arquivos</h3>
        <span className="text-xs text-gray-500">{files.length}</span>
      </div>

      {!uploadEnabled ? (
        <p className="text-sm text-gray-500">
          Arquivos ficam disponíveis apenas no transporte via daemon nesta fase.
        </p>
      ) : (
        <div className="mb-4">
          <label className="inline-flex cursor-pointer items-center rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500">
            <input
              type="file"
              className="hidden"
              disabled={disabled || uploading}
              onChange={(event) => void handleFileChange(event)}
            />
            {uploading ? "Enviando..." : "Selecionar arquivo"}
          </label>
        </div>
      )}

      {error != null && (
        <div className="mb-3 rounded-lg bg-amber-900/30 px-3 py-2 text-sm text-amber-200">
          {error}
        </div>
      )}

      <div className="space-y-2">
        {files.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum arquivo conhecido ainda.</p>
        ) : (
          files.map((file) => (
            <div
              key={file.cid}
              className="rounded-xl border border-gray-800 bg-gray-950/60 p-3"
            >
              <p className="truncate text-sm font-medium text-gray-100">{file.name}</p>
              <p className="mt-1 text-xs text-gray-500">
                {file.localBlockCount}/{file.blockCount} blocos locais
              </p>
              {getDownloadUrl != null && (
                <a
                  href={getDownloadUrl(file.cid)}
                  className="mt-3 inline-flex rounded-lg bg-gray-800 px-3 py-2 text-xs text-white hover:bg-gray-700"
                >
                  Baixar
                </a>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
