import { useState } from "react";

type ComposerProps = {
  disabled?: boolean;
  placeholder?: string;
  onSend: (text: string) => Promise<void>;
};

export default function Composer({
  disabled = false,
  placeholder = "Escreve uma mensagem...",
  onSend,
}: ComposerProps) {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const text = value.trim();

    if (!text || disabled || sending) {
      return;
    }

    setSending(true);

    try {
      await onSend(text);
      setValue("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao enviar mensagem");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-gray-800 px-5 py-4">
      {error != null && (
        <div className="rounded-lg bg-amber-900/30 px-3 py-2 text-sm text-amber-200">
          {error}
        </div>
      )}
      <div className="flex items-end gap-3">
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          disabled={disabled || sending}
          rows={1}
          placeholder={placeholder}
          className="min-h-[56px] max-h-40 flex-1 resize-none rounded-2xl bg-gray-900 px-4 py-4 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={disabled || sending || value.trim().length === 0}
          className="rounded-2xl bg-blue-600 px-5 py-4 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? "Enviando..." : "Enviar"}
        </button>
      </div>
    </div>
  );
}
