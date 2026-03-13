import type { ChatConversation } from "../../lib/chat-client";

type ConversationListProps = {
  conversations: ChatConversation[];
  selectedConversationId: string | null;
  onSelect: (conversationId: string) => void;
};

export default function ConversationList({
  conversations,
  selectedConversationId,
  onSelect,
}: ConversationListProps) {
  if (conversations.length === 0) {
    return (
      <div className="rounded-xl border border-gray-800 bg-gray-900/40 p-4 text-sm text-gray-500">
        Nenhuma conversa ainda.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {conversations.map((conversation) => (
        <button
          key={conversation.id}
          type="button"
          onClick={() => onSelect(conversation.id)}
          className={`w-full rounded-2xl border p-3 text-left transition ${
            selectedConversationId === conversation.id
              ? "border-blue-500 bg-blue-500/10 shadow-[0_0_0_1px_rgba(59,130,246,0.15)]"
              : "border-gray-800 bg-gray-900/40 hover:border-gray-700 hover:bg-gray-900/60"
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-800 text-sm font-semibold text-gray-200">
              {getInitials(conversation.title)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <p className="truncate text-sm font-medium text-gray-100">
                  {conversation.title}
                </p>
                <div className="flex items-center gap-2">
                  {conversation.lastMessageTs != null && (
                    <span className="text-[11px] text-gray-500">
                      {new Date(conversation.lastMessageTs).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                  {conversation.online != null && (
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        conversation.online ? "bg-emerald-400" : "bg-gray-600"
                      }`}
                    />
                  )}
                </div>
              </div>
              <p className="mt-1 truncate text-xs text-gray-400">
                {conversation.lastMessageText ?? "Sem mensagens ainda"}
              </p>
            </div>
          </div>
        </button>
      ))}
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
