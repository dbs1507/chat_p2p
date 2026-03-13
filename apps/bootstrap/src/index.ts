/**
 * Bootstrap node — entry point for new peers.
 * Runs a libp2p node with DHT server mode. Other nodes use it as bootstrap peer.
 *
 * Usage:
 *   PORT=4001 node dist/index.js
 *
 * Then run daemons with:
 *   BOOTSTRAP_PEERS=/ip4/127.0.0.1/tcp/4001/p2p/<peerId> node ...
 */

import { resolve } from "node:path";
import {
  createP2PNode,
  VERSION,
  loadOrCreateStoredIdentity,
} from "@chat-p2p/core";

const PORT = Number(process.env.PORT) || 4001;
const DISPLAY_NAME = process.env.DISPLAY_NAME ?? `bootstrap-${PORT}`;
const IDENTITY_FILE =
  process.env.IDENTITY_FILE ??
  resolve(process.cwd(), ".data", `bootstrap-${PORT}.json`);

async function main() {
  console.log(`Chat P2P bootstrap v${VERSION}`);
  console.log("---");

  const loaded = await loadOrCreateStoredIdentity({
    filePath: IDENTITY_FILE,
    displayName: DISPLAY_NAME,
  });

  const node = await createP2PNode({
    privateKey: loaded.privateKey,
    port: PORT,
    bootstrapPeers: [],
    mdns: true,
    dhtClientMode: false,
  });

  const addrs = node.getMultiaddrs().map((a) => a.toString());

  console.log("PeerId:", loaded.identity.peerId);
  console.log("Nome:", loaded.identity.displayName);
  console.log("Listening:");
  addrs.forEach((a) => console.log("  ", a));
  console.log("\nBootstrap multiaddr para outros nós:");
  console.log(`  /ip4/127.0.0.1/tcp/${PORT}/p2p/${loaded.identity.peerId}`);
  console.log("---");

  node.addEventListener("peer:connect", (evt) => {
    console.log("Peer conectado:", evt.detail.toString());
  });

  process.on("SIGINT", async () => {
    console.log("\nA encerrar...");
    await node.stop();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
