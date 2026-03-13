# Chat P2P

Protótipo de rede descentralizada ponto-a-ponto — internet per-to-per.

## Estrutura

```
chat_p2p/
├── packages/
│   ├── core/      # Lógica P2P (libp2p, DHT, PubSub)
│   └── web/       # Interface React
├── apps/
│   ├── node-daemon/   # Nó headless (desktop)
│   └── bootstrap/     # Bootstrap node
```

## Fases

- [x] **Fase 0** — Setup do projeto
- [x] **Fase 1** — Core P2P (dois nós conectados)
- [x] **Fase 2** — Discovery (bootstrap, DHT, mDNS)
- [x] **Fase 3** — Messaging (GossipSub, chat)
- [ ] **Fase 3** — Messaging (PubSub / chat)
- [ ] **Fase 4** — Identidade
- [ ] **Fase 5** — Partilha de ficheiros

## Desenvolvimento

```bash
npm install
npm run build
npm run dev:web     # UI web (http://localhost:5173)
npm run dev:daemon  # Daemon (ou: node apps/node-daemon/dist/index.js)
```

## Fase 2 — Discovery

**Bootstrap node** (primeiro terminal):
```bash
PORT=4001 node apps/bootstrap/dist/index.js
```

**Daemon** (segundo terminal, usa o bootstrap):
```bash
PORT=4002 BOOTSTRAP_PEERS=/ip4/127.0.0.1/tcp/4001/p2p/<peerId> node apps/node-daemon/dist/index.js
```

A UI (npm run dev:web) mostra a lista de peers e o **chat** quando o daemon está a correr (API em http://localhost:3000).

**Fase 3 — Chat:** Com dois daemons a correr (ex.: um na 4002, outro na 4003, ambos com bootstrap), as mensagens são propagadas via GossipSub. Abre a UI em dois browsers/tabs e envia mensagens de cada um.
