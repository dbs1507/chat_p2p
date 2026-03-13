import { useEffect, useRef, useState } from "react";
import { useDaemon } from "../lib/daemon-config";
import { type ChatMessage } from "../lib/daemon-api";

export default function Chat() {
  const { client, isOnline, statusError, messages } = useDaemon();
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo(0, listRef.current.scrollHeight);
  }, [messages]);

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      await client.sendMessage(text);
      setInput("");
      setSendError(null);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Erro ao enviar");
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const authorLabel = (message: ChatMessage) =>
    message.displayName?.trim() || (message.from.length > 12
      ? `${message.from.slice(0, 6)}…${message.from.slice(-4)}`
      : message.from);

  const error = sendError ?? (!isOnline ? statusError : null);

  if (error) {
    return (
      <div className="p-3 bg-amber-900/30 rounded text-amber-200 text-sm">
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-80">
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto space-y-2 p-2 bg-gray-900/50 rounded mb-2 min-h-0"
      >
        {!isOnline && messages.length === 0 ? (
          <p className="text-gray-500 text-sm py-4 text-center">
            A carregar mensagens...
          </p>
        ) : messages.length === 0 ? (
          <p className="text-gray-500 text-sm py-4 text-center">
            Nenhuma mensagem. Envia a primeira!
          </p>
        ) : (
          messages.map((m, i) => (
            <div
              key={`${m.ts}-${i}`}
              className="text-sm text-left break-words"
            >
              <span className="text-gray-500 font-mono text-xs">
                {authorLabel(m)}:
              </span>{" "}
              <span className="text-gray-200">{m.text}</span>
            </div>
          ))
        )}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Escreve uma mensagem..."
          className="flex-1 px-3 py-2 rounded bg-gray-800 text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
          maxLength={4096}
          disabled={sending}
        />
        <button
          onClick={send}
          disabled={sending || !input.trim()}
          className="px-4 py-2 rounded bg-blue-600 text-white font-medium hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Enviar
        </button>
      </div>
    </div>
  );
}
