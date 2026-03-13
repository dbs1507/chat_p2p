const PORT = Number(process.env.PORT) || 3100;

type PeerSummary = {
  peerId: string;
  displayName: string;
};

type SignalPayload = {
  description?: Record<string, unknown>;
  candidate?: Record<string, unknown>;
};

type ClientMessage =
  | {
      type: "join";
      peerId: string;
      displayName: string;
    }
  | {
      type: "update-profile";
      peerId: string;
      displayName: string;
    }
  | {
      type: "signal";
      from: string;
      to: string;
      signal: SignalPayload;
    };

type ServerMessage =
  | {
      type: "welcome";
      peers: PeerSummary[];
    }
  | {
      type: "peer-joined" | "peer-updated";
      peer: PeerSummary;
    }
  | {
      type: "peer-left";
      peerId: string;
    }
  | {
      type: "signal";
      from: string;
      signal: SignalPayload;
    };

type ClientRecord = {
  peerId: string;
  displayName: string;
  socket: import("ws").WebSocket;
};

async function main() {
  const http = await import("node:http");
  const { WebSocketServer } = await import("ws");

  const clients = new Map<string, ClientRecord>();

  const send = (socket: import("ws").WebSocket, message: ServerMessage) => {
    socket.send(JSON.stringify(message));
  };

  const broadcast = (message: ServerMessage, excludePeerId?: string) => {
    for (const client of clients.values()) {
      if (client.peerId === excludePeerId) {
        continue;
      }

      send(client.socket, message);
    }
  };

  const server = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, peers: clients.size }));
      return;
    }

    res.writeHead(404).end();
  });

  const wss = new WebSocketServer({ server });

  wss.on("connection", (socket) => {
    let currentPeerId: string | null = null;

    socket.on("message", (payload) => {
      try {
        const message = JSON.parse(payload.toString()) as ClientMessage;

        if (message.type === "join") {
          currentPeerId = message.peerId;
          clients.set(message.peerId, {
            peerId: message.peerId,
            displayName: message.displayName,
            socket,
          });

          send(socket, {
            type: "welcome",
            peers: Array.from(clients.values())
              .filter((client) => client.peerId !== message.peerId)
              .map((client) => ({
                peerId: client.peerId,
                displayName: client.displayName,
              })),
          });

          broadcast(
            {
              type: "peer-joined",
              peer: {
                peerId: message.peerId,
                displayName: message.displayName,
              },
            },
            message.peerId
          );
          return;
        }

        if (message.type === "update-profile") {
          const client = clients.get(message.peerId);

          if (client == null) {
            return;
          }

          client.displayName = message.displayName;

          broadcast({
            type: "peer-updated",
            peer: {
              peerId: message.peerId,
              displayName: message.displayName,
            },
          });
          return;
        }

        if (message.type === "signal") {
          const target = clients.get(message.to);

          if (target == null) {
            return;
          }

          send(target.socket, {
            type: "signal",
            from: message.from,
            signal: message.signal,
          });
        }
      } catch (err) {
        console.warn("Mensagem inválida no signaling server:", err);
      }
    });

    socket.on("close", () => {
      if (currentPeerId == null) {
        return;
      }

      clients.delete(currentPeerId);
      broadcast({
        type: "peer-left",
        peerId: currentPeerId,
      });
    });
  });

  server.listen(PORT, () => {
    console.log(`Signaling server pronto em ws://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
