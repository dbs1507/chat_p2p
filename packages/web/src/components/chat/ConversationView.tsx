import type { ChatConversation, ChatMessageRecord } from "../../lib/chat-client";

type ConversationViewProps = {
  conversation: ChatConversation | null;
  messages: ChatMessageRecord[];
  onBack?: () => void;
};

export default function ConversationView({
  conversation,
  messages,
  onBack,
}: ConversationViewProps) {
  if (conversation == null) {
    return (
      <div className="flex h-full items-center justify-center rounded-2xl border border-gray-800 bg-gray-900/40 text-sm text-gray-500">
        Seleciona uma conversa para começar.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col rounded-2xl border border-gray-800 bg-gray-950/60">
      <div className="border-b border-gray-800 px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {onBack != null && (
              <button
                type="button"
                onClick={onBack}
                className="rounded-xl bg-gray-900 px-3 py-2 text-sm text-gray-200 hover:bg-gray-800 lg:hidden"
              >
                Voltar
              </button>
            )}
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-800 text-sm font-semibold text-gray-200">
              {getInitials(conversation.title)}
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                {conversation.title}
              </h2>
              <p className="text-xs text-gray-500">
                {conversation.type === "dm" ? "Conversa privada" : "Sala compartilhada"}
              </p>
            </div>
          </div>
          {conversation.online != null && (
            <span
              className={`rounded-full px-2 py-1 text-xs ${
                conversation.online
                  ? "bg-emerald-900/40 text-emerald-200"
                  : "bg-gray-800 text-gray-400"
              }`}
            >
              {conversation.online ? "online" : "offline"}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-gray-500">
            Nenhuma mensagem ainda.
          </div>
        ) : (
          messages.map((message, index) => {
            const previous = messages[index - 1];
            const showDayDivider =
              previous == null ||
              new Date(previous.ts).toDateString() !== new Date(message.ts).toDateString();

            return (
              <div key={message.id}>
                {showDayDivider && (
                  <div className="mb-4 flex justify-center">
                    <span className="rounded-full bg-gray-900 px-3 py-1 text-[11px] text-gray-500">
                      {new Date(message.ts).toLocaleDateString("pt-BR", {
                        day: "2-digit",
                        month: "short",
                      })}
                    </span>
                  </div>
                )}
                <div
                  className={`flex ${
                    message.outgoing ? "justify-end" : "justify-start"
                  }`}
                >
                  <div
                    className={`max-w-[82%] rounded-2xl px-4 py-3 shadow-sm ${
                      message.outgoing
                        ? "rounded-br-md bg-blue-600 text-white"
                        : "rounded-bl-md bg-gray-800 text-gray-100"
                    }`}
                  >
                    <p className="mb-1 text-xs opacity-80">
                      {message.outgoing ? "Você" : message.fromDisplayName}
                    </p>
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">
                      {message.text}
                    </p>
                    <div className="mt-2 flex items-center justify-end gap-2 text-[11px] opacity-70">
                      {message.outgoing && (
                        <span>
                          {message.deliveryStatus === "pending" ? "Pendente" : "Enviada"}
                        </span>
                      )}
                      <span>
                        {new Date(message.ts).toLocaleTimeString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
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
