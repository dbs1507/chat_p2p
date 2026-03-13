/**
 * P2P Node — main libp2p instance.
 * Phase 1: TCP + Noise + Yamux.
 * Phase 2: DHT, Bootstrap, mDNS, Identify.
 * Phase 3: GossipSub (PubSub).
 */

import { createLibp2p } from "libp2p";
import { tcp } from "@libp2p/tcp";
import { noise } from "@chainsafe/libp2p-noise";
import { yamux } from "@chainsafe/libp2p-yamux";
import { identify } from "@libp2p/identify";
import { ping } from "@libp2p/ping";
import { kadDHT } from "@libp2p/kad-dht";
import { bootstrap } from "@libp2p/bootstrap";
import { mdns } from "@libp2p/mdns";
import { gossipsub } from "@chainsafe/libp2p-gossipsub";
import type { Libp2p, PrivateKey } from "@libp2p/interface";

export type P2PNodeConfig = {
  /** Persisted private key to keep the same PeerId across restarts */
  privateKey?: PrivateKey;
  /** Port to listen on (default: 4001) */
  port?: number;
  /** Addresses to listen on (overrides port if set) */
  listen?: string[];
  /** Bootstrap peers to connect to on startup */
  bootstrapPeers?: string[];
  /** Enable mDNS for LAN discovery (default: true) */
  mdns?: boolean;
  /** DHT client mode - true = client only, false = server (default: false) */
  dhtClientMode?: boolean;
  /** Do not auto-start the node */
  start?: boolean;
};

const DEFAULT_PORT = 4001;

/**
 * Create a libp2p node with TCP, Noise, Yamux, DHT, Bootstrap, mDNS.
 */
export async function createP2PNode(
  config: P2PNodeConfig = {}
): Promise<Libp2p> {
  const port = config.port ?? DEFAULT_PORT;
  const listen = config.listen ?? [`/ip4/0.0.0.0/tcp/${port}`];
  const bootstrapList = config.bootstrapPeers ?? [];
  const useMdns = config.mdns ?? true;
  const dhtClientMode = config.dhtClientMode ?? false;

  const peerDiscovery = [
    ...(bootstrapList.length > 0
      ? [bootstrap({ list: bootstrapList })]
      : []),
    ...(useMdns ? [mdns()] : []),
  ];

  const node = await createLibp2p({
    privateKey: config.privateKey,
    addresses: {
      listen,
      announce: [],
    },
    transports: [tcp()],
    streamMuxers: [yamux()],
    connectionEncrypters: [noise()],
    peerDiscovery,
    services: {
      identify: identify(),
      ping: ping(),
      dht: kadDHT({
        clientMode: dhtClientMode,
      }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pubsub: gossipsub({
        emitSelf: false,
        allowPublishToZeroTopicPeers: true,
      }) as any,
    },
    start: config.start ?? true,
  });

  return node;
}
