/**
 * Node daemon — headless P2P node for desktop.
 * Connects to the network, persists identity, chats and stores files in blocks.
 */

import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { peerIdFromString } from "@libp2p/peer-id";
import { CID } from "multiformats/cid";
import * as raw from "multiformats/codecs/raw";
import { sha256 } from "multiformats/hashes/sha2";
import {
  createP2PNode,
  VERSION,
  DEFAULT_BLOCK_SIZE,
  DEFAULT_CHAT_TOPIC,
  DEFAULT_FILE_TOPIC,
  DEFAULT_IDENTITY_TOPIC,
  FILE_TRANSFER_PROTOCOL,
  encodeMessage,
  decodeMessage,
  loadOrCreateStoredIdentity,
  updateStoredIdentityDisplayName,
  type ChatMessage,
  type FileAnnouncement,
  type FileBlock,
  type FileManifest,
  type FileTransferRequest,
  type FileTransferResponse,
  type IdentityAnnouncement,
  type SharedFile,
  type StoredIdentity,
} from "@chat-p2p/core";

const PORT = Number(process.env.PORT) || 4001;
const HTTP_PORT = Number(process.env.HTTP_PORT) || 3000;
const DISPLAY_NAME = process.env.DISPLAY_NAME;
const DATA_DIR = resolve(process.cwd(), ".data");
const MANIFESTS_DIR = resolve(DATA_DIR, "manifests");
const BLOCKS_DIR = resolve(DATA_DIR, "blocks");
const IDENTITY_FILE =
  process.env.IDENTITY_FILE ?? resolve(DATA_DIR, `daemon-${PORT}.json`);
const BOOTSTRAP_PEERS = process.env.BOOTSTRAP_PEERS
  ? process.env.BOOTSTRAP_PEERS.split(",").map((s) => s.trim()).filter(Boolean)
  : [];
const BOOTSTRAP = process.env.BOOTSTRAP;
const bootstrapList = [...BOOTSTRAP_PEERS, ...(BOOTSTRAP ? [BOOTSTRAP] : [])];
const MAX_MESSAGES = 500;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const AUTO_REPLICATE = process.env.AUTO_REPLICATE !== "false";
const AUTO_REPLICATE_MAX_FILE_BYTES =
  Number(process.env.AUTO_REPLICATE_MAX_FILE_BYTES) || MAX_FILE_BYTES;
const AUTO_REPLICATE_TARGET_PROVIDERS =
  Number(process.env.AUTO_REPLICATE_TARGET_PROVIDERS) || 2;

type PubsubMessageEvent = {
  detail: {
    msg: {
      topic: string;
      data: Uint8Array;
    };
  };
};

type PubsubService = {
  subscribe: (topic: string) => void;
  publish: (topic: string, data: Uint8Array) => Promise<unknown>;
  addEventListener: (
    event: "message" | "gossipsub:message",
    handler: (event: PubsubMessageEvent) => void
  ) => void;
};

type PeerProfile = {
  peerId: string;
  displayName?: string;
};

type LocalManifestRecord = FileManifest & {
  manifestPath: string;
};

type LocalBlockRecord = {
  cid: string;
  size: number;
  path: string;
};

type PeersResponse = {
  self: {
    peerId: string;
    displayName: string;
  };
  peers: Array<{
    peerId: string;
    displayName: string | null;
  }>;
};

type StatusResponse = {
  peerId: string;
  displayName: string;
  httpPort: number;
  p2pPort: number;
  connectedPeers: number;
  autoReplicate: boolean;
  version: string;
};

type SnapshotResponse = {
  status: StatusResponse;
  identity: StoredIdentity;
  peers: PeersResponse;
  messages: ChatMessage[];
  files: SharedFile[];
};

const messages: ChatMessage[] = [];
const peerProfiles = new Map<string, PeerProfile>();
const sharedFiles = new Map<string, SharedFile>();
const localManifests = new Map<string, LocalManifestRecord>();
const localBlocks = new Map<string, LocalBlockRecord>();
const replicationQueue = new Set<string>();
const textEncoder = new TextEncoder();
const realtimeListeners = new Set<() => void>();

function subscribeRealtime(listener: () => void): () => void {
  realtimeListeners.add(listener);

  return () => {
    realtimeListeners.delete(listener);
  };
}

function notifyRealtimeListeners(): void {
  for (const listener of realtimeListeners) {
    listener();
  }
}

function hashBytes(bytes: Uint8Array): string {
  return `sha256-${createHash("sha256").update(bytes).digest("hex")}`;
}

async function routingCidForKey(key: string): Promise<CID> {
  const digest = await sha256.digest(textEncoder.encode(key));
  return CID.createV1(raw.code, digest);
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"));
}

function toUint8Array(chunk: Uint8Array | { subarray: () => Uint8Array }): Uint8Array {
  return chunk instanceof Uint8Array ? chunk : chunk.subarray();
}

function ensureMessageLimit() {
  while (messages.length > MAX_MESSAGES) {
    messages.shift();
  }
}

async function readAllFromStream(
  stream: AsyncIterable<Uint8Array | { subarray: () => Uint8Array }>
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;

  for await (const chunk of stream) {
    const bytes = toUint8Array(chunk);
    chunks.push(bytes);
    total += bytes.byteLength;
  }

  return new Uint8Array(
    Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total)
  );
}

async function writeToStream(
  stream: {
    send: (data: Uint8Array) => boolean;
    onDrain: () => Promise<void>;
    close: () => Promise<void>;
  },
  data: Uint8Array
): Promise<void> {
  if (!stream.send(data)) {
    await stream.onDrain();
  }

  await stream.close();
}

function splitIntoBlocks(bytes: Uint8Array, blockSize = DEFAULT_BLOCK_SIZE): Array<{
  block: FileBlock;
  bytes: Uint8Array;
}> {
  const blocks: Array<{ block: FileBlock; bytes: Uint8Array }> = [];

  for (let offset = 0, index = 0; offset < bytes.byteLength; offset += blockSize, index += 1) {
    const slice = bytes.slice(offset, Math.min(offset + blockSize, bytes.byteLength));
    blocks.push({
      block: {
        cid: hashBytes(slice),
        size: slice.byteLength,
        index,
      },
      bytes: slice,
    });
  }

  return blocks;
}

function upsertSharedFile(params: {
  manifest: FileManifest;
  ownerPeerId: string;
  ownerDisplayName?: string;
  availableLocally?: boolean;
  dhtProviderCount?: number;
  replicationStatus?: SharedFile["replicationStatus"];
  replicationReason?: string;
}) {
  const existing = sharedFiles.get(params.manifest.cid);
  const owners = existing?.owners ?? [];
  const hasOwner = owners.some((owner) => owner.peerId === params.ownerPeerId);

  const nextOwners = hasOwner
    ? owners.map((owner) =>
        owner.peerId === params.ownerPeerId
          ? {
              peerId: params.ownerPeerId,
              displayName: params.ownerDisplayName ?? owner.displayName,
            }
          : owner
      )
    : [
        ...owners,
        {
          peerId: params.ownerPeerId,
          displayName: params.ownerDisplayName,
        },
      ];

  const localBlockCount = params.manifest.blocks.filter((block) =>
    localBlocks.has(block.cid)
  ).length;

  sharedFiles.set(params.manifest.cid, {
    cid: params.manifest.cid,
    name: params.manifest.name,
    mimeType: params.manifest.mimeType,
    size: params.manifest.size,
    blockCount: params.manifest.blocks.length,
    localBlockCount,
    dhtProviderCount: params.dhtProviderCount ?? existing?.dhtProviderCount ?? 0,
    replicationStatus:
      params.replicationStatus ??
      existing?.replicationStatus ??
      (localBlockCount === params.manifest.blocks.length ? "replicated" : "idle"),
    replicationReason:
      localBlockCount === params.manifest.blocks.length
        ? undefined
        : params.replicationReason ?? existing?.replicationReason,
    owners: nextOwners,
    availableLocally:
      params.availableLocally ?? existing?.availableLocally ?? localBlockCount === params.manifest.blocks.length,
    createdAt: existing?.createdAt ?? params.manifest.createdAt,
  });

  notifyRealtimeListeners();
}

function setReplicationStatus(
  cid: string,
  status: SharedFile["replicationStatus"],
  reason?: string
): void {
  const file = sharedFiles.get(cid);

  if (file == null) {
    return;
  }

  sharedFiles.set(cid, {
    ...file,
    replicationStatus: status,
    replicationReason: reason,
  });

  notifyRealtimeListeners();
}

function knownProviderCount(file: SharedFile): number {
  return Math.max(file.dhtProviderCount, file.owners.length);
}

function getReplicationDecision(file: SharedFile): {
  shouldReplicate: boolean;
  reason?: string;
} {
  if (!AUTO_REPLICATE) {
    return {
      shouldReplicate: false,
      reason: "replicação automática desativada",
    };
  }

  if (file.availableLocally) {
    return {
      shouldReplicate: false,
      reason: "arquivo já disponível localmente",
    };
  }

  if (file.size > AUTO_REPLICATE_MAX_FILE_BYTES) {
    return {
      shouldReplicate: false,
      reason: `arquivo acima do limite automático (${AUTO_REPLICATE_MAX_FILE_BYTES} bytes)`,
    };
  }

  if (knownProviderCount(file) >= AUTO_REPLICATE_TARGET_PROVIDERS) {
    return {
      shouldReplicate: false,
      reason: "já existem provedores suficientes",
    };
  }

  return {
    shouldReplicate: true,
  };
}

async function persistBlock(blockCid: string, bytes: Uint8Array): Promise<void> {
  await mkdir(BLOCKS_DIR, { recursive: true });
  const blockPath = join(BLOCKS_DIR, blockCid);
  await writeFile(blockPath, Buffer.from(bytes));
  localBlocks.set(blockCid, {
    cid: blockCid,
    size: bytes.byteLength,
    path: blockPath,
  });
}

async function persistManifest(manifest: FileManifest): Promise<void> {
  await mkdir(MANIFESTS_DIR, { recursive: true });
  const manifestPath = join(MANIFESTS_DIR, `${manifest.cid}.json`);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  localManifests.set(manifest.cid, {
    ...manifest,
    manifestPath,
  });
}

async function createAndPersistFile(params: {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  createdAt: number;
  ownerPeerId: string;
  ownerDisplayName?: string;
}): Promise<FileManifest> {
  const blocks = splitIntoBlocks(params.bytes);
  const manifest: FileManifest = {
    cid: hashBytes(params.bytes),
    name: params.name,
    mimeType: params.mimeType,
    size: params.bytes.byteLength,
    blockSize: DEFAULT_BLOCK_SIZE,
    blocks: blocks.map((entry) => entry.block),
    createdAt: params.createdAt,
  };

  for (const entry of blocks) {
    await persistBlock(entry.block.cid, entry.bytes);
  }

  await persistManifest(manifest);
  upsertSharedFile({
    manifest,
    ownerPeerId: params.ownerPeerId,
    ownerDisplayName: params.ownerDisplayName,
    availableLocally: true,
  });

  return manifest;
}

async function readBlockBytes(blockCid: string): Promise<Uint8Array | null> {
  const block = localBlocks.get(blockCid);

  if (block == null) {
    return null;
  }

  try {
    await access(block.path);
    return new Uint8Array(await readFile(block.path));
  } catch {
    return null;
  }
}

async function readManifest(cid: string): Promise<FileManifest | null> {
  const local = localManifests.get(cid);

  if (local != null) {
    return local;
  }

  const manifestPath = join(MANIFESTS_DIR, `${cid}.json`);

  try {
    const raw = await readFile(manifestPath, "utf8");
    const manifest = JSON.parse(raw) as FileManifest;
    localManifests.set(cid, {
      ...manifest,
      manifestPath,
    });
    return manifest;
  } catch {
    return null;
  }
}

async function main() {
  console.log(`Chat P2P daemon v${VERSION}`);
  console.log("---");

  const loaded = await loadOrCreateStoredIdentity({
    filePath: IDENTITY_FILE,
    displayName: DISPLAY_NAME,
  });

  let currentIdentity = loaded.identity;

  const node = await createP2PNode({
    privateKey: loaded.privateKey,
    port: PORT,
    bootstrapPeers: bootstrapList,
    mdns: true,
    dhtClientMode: true,
  });

  const pubsub = (node.services as Record<string, unknown>).pubsub as PubsubService;
  const contentRouting = node.contentRouting;

  peerProfiles.set(currentIdentity.peerId, {
    peerId: currentIdentity.peerId,
    displayName: currentIdentity.displayName,
  });

  await node.handle(FILE_TRANSFER_PROTOCOL, async (stream) => {
    const request = decodeMessage<FileTransferRequest>(await readAllFromStream(stream));

    if (request == null) {
      await writeToStream(
        stream,
        encodeMessage<FileTransferResponse>({ ok: false, error: "invalid request" })
      );
      return;
    }

    if (request.kind === "manifest") {
      const manifest = await readManifest(request.cid);

      if (manifest == null) {
        await writeToStream(
          stream,
          encodeMessage<FileTransferResponse>({ ok: false, error: "manifest not found" })
        );
        return;
      }

      await writeToStream(
        stream,
        encodeMessage<FileTransferResponse>({
          ok: true,
          kind: "manifest",
          manifest,
        })
      );
      return;
    }

    const manifest = await readManifest(request.fileCid);
    const blockBytes = await readBlockBytes(request.blockCid);

    if (
      manifest == null ||
      blockBytes == null ||
      !manifest.blocks.some((block) => block.cid === request.blockCid)
    ) {
      await writeToStream(
        stream,
        encodeMessage<FileTransferResponse>({ ok: false, error: "block not found" })
      );
      return;
    }

    await writeToStream(
      stream,
      encodeMessage<FileTransferResponse>({
        ok: true,
        kind: "block",
        block: {
          fileCid: request.fileCid,
          blockCid: request.blockCid,
          payloadBase64: bytesToBase64(blockBytes),
        },
      })
    );
  });

  pubsub.subscribe(DEFAULT_CHAT_TOPIC);
  pubsub.subscribe(DEFAULT_IDENTITY_TOPIC);
  pubsub.subscribe(DEFAULT_FILE_TOPIC);

  pubsub.addEventListener("message", (evt) => {
    const { topic, data } = evt.detail.msg;

    if (topic === DEFAULT_CHAT_TOPIC) {
      const msg = decodeMessage<ChatMessage>(data);

      if (msg != null) {
        messages.push(msg);

        if (msg.displayName != null) {
          peerProfiles.set(msg.from, {
            peerId: msg.from,
            displayName: msg.displayName,
          });
        }

        ensureMessageLimit();
        notifyRealtimeListeners();
      }
    }

    if (topic === DEFAULT_IDENTITY_TOPIC) {
      const announcement = decodeMessage<IdentityAnnouncement>(data);

      if (announcement != null) {
        peerProfiles.set(announcement.peerId, {
          peerId: announcement.peerId,
          displayName: announcement.displayName,
        });
        notifyRealtimeListeners();
      }
    }

    if (topic === DEFAULT_FILE_TOPIC) {
      const announcement = decodeMessage<FileAnnouncement>(data);

      if (announcement != null) {
        const manifest = localManifests.get(announcement.cid) ?? {
          cid: announcement.cid,
          name: announcement.name,
          mimeType: announcement.mimeType,
          size: announcement.size,
          blockSize: DEFAULT_BLOCK_SIZE,
          blocks: Array.from({ length: announcement.blockCount }).map((_, index) => ({
            cid: `${announcement.cid}-unknown-${index}`,
            size: 0,
            index,
          })),
          createdAt: announcement.ts,
          manifestPath: "",
        };

        upsertSharedFile({
          manifest,
          ownerPeerId: announcement.ownerPeerId,
          ownerDisplayName: announcement.ownerDisplayName,
        });

        if (announcement.ownerPeerId !== currentIdentity.peerId) {
          replicateFileInBackground(announcement.cid);
        }

        notifyRealtimeListeners();
      }
    }
  });

  const addrs = node.getMultiaddrs().map((a) => a.toString());

  console.log("PeerId:", currentIdentity.peerId);
  console.log("Nome:", currentIdentity.displayName);
  console.log("Listening:", addrs.join(", "));
  if (bootstrapList.length > 0) {
    console.log("Bootstrap:", bootstrapList.join(", "));
  }
  console.log(
    "Topics:",
    `${DEFAULT_CHAT_TOPIC}, ${DEFAULT_IDENTITY_TOPIC}, ${DEFAULT_FILE_TOPIC}`
  );
  console.log("API:", `http://localhost:${HTTP_PORT}`);
  console.log("---");

  const announceIdentity = async () => {
    const announcement: IdentityAnnouncement = {
      peerId: currentIdentity.peerId,
      displayName: currentIdentity.displayName,
      ts: Date.now(),
    };

    peerProfiles.set(announcement.peerId, {
      peerId: announcement.peerId,
      displayName: announcement.displayName,
    });

    notifyRealtimeListeners();

    await pubsub.publish(DEFAULT_IDENTITY_TOPIC, encodeMessage(announcement));
  };

  const provideOnDht = async (key: string) => {
    try {
      await contentRouting.provide(await routingCidForKey(key));
    } catch (err) {
      console.warn("Erro ao anunciar no DHT:", err);
    }
  };

  const findProvidersOnDht = async (key: string): Promise<string[]> => {
    try {
      const providers: string[] = [];

      for await (const provider of contentRouting.findProviders(
        await routingCidForKey(key)
      )) {
        const peerId = provider.id.toString();

        if (!providers.includes(peerId)) {
          providers.push(peerId);
        }
      }

      return providers;
    } catch (err) {
      console.warn("Erro ao consultar DHT:", err);
      return [];
    }
  };

  const announceFile = async (cid: string) => {
    const manifest = await readManifest(cid);

    if (manifest == null) {
      return;
    }

    await pubsub.publish(
      DEFAULT_FILE_TOPIC,
      encodeMessage<FileAnnouncement>({
        cid: manifest.cid,
        name: manifest.name,
        mimeType: manifest.mimeType,
        size: manifest.size,
        blockCount: manifest.blocks.length,
        ownerPeerId: currentIdentity.peerId,
        ownerDisplayName: currentIdentity.displayName,
        ts: manifest.createdAt,
      })
    );

    await provideOnDht(`file:${manifest.cid}`);

    for (const block of manifest.blocks) {
      await provideOnDht(`block:${manifest.cid}:${block.cid}`);
    }
  };

  const announceAllLocalFiles = async () => {
    for (const cid of localManifests.keys()) {
      await announceFile(cid);
    }
  };

  const fetchRemoteManifest = async (cid: string): Promise<FileManifest | null> => {
    const shared = sharedFiles.get(cid);

    const providerIds = await findProvidersOnDht(`file:${cid}`);

    if (shared != null) {
      sharedFiles.set(cid, {
        ...shared,
        dhtProviderCount: providerIds.length,
      });
      notifyRealtimeListeners();
    }

    const ownerIds = new Set<string>([
      ...(shared?.owners.map((owner) => owner.peerId) ?? []),
      ...providerIds,
    ]);

    for (const ownerPeerId of ownerIds) {
      if (ownerPeerId === currentIdentity.peerId) {
        continue;
      }

      try {
        const stream = await node.dialProtocol(
          peerIdFromString(ownerPeerId),
          FILE_TRANSFER_PROTOCOL
        );
        await writeToStream(
          stream,
          encodeMessage<FileTransferRequest>({ kind: "manifest", cid })
        );
        const response = decodeMessage<FileTransferResponse>(await readAllFromStream(stream));

        if (response?.ok === true && response.kind === "manifest") {
          await persistManifest(response.manifest);
          upsertSharedFile({
            manifest: response.manifest,
            ownerPeerId,
            ownerDisplayName: peerProfiles.get(ownerPeerId)?.displayName,
            dhtProviderCount: providerIds.length,
          });
          return response.manifest;
        }
      } catch (err) {
        console.warn("Erro ao buscar manifesto remoto:", err);
      }
    }

    return null;
  };

  const fetchRemoteBlock = async (
    fileCid: string,
    blockCid: string
  ): Promise<Uint8Array | null> => {
    const shared = sharedFiles.get(fileCid);

    const providerIds = await findProvidersOnDht(`block:${fileCid}:${blockCid}`);

    if (shared != null) {
      const manifest = await readManifest(fileCid);

      if (manifest != null) {
        upsertSharedFile({
          manifest,
          ownerPeerId: shared.owners[0]?.peerId ?? currentIdentity.peerId,
          ownerDisplayName:
            peerProfiles.get(shared.owners[0]?.peerId ?? "")?.displayName,
          dhtProviderCount: providerIds.length,
        });
      }
    }

    const ownerIds = new Set<string>([
      ...(shared?.owners.map((owner) => owner.peerId) ?? []),
      ...providerIds,
    ]);

    for (const ownerPeerId of ownerIds) {
      if (ownerPeerId === currentIdentity.peerId) {
        continue;
      }

      try {
        const stream = await node.dialProtocol(
          peerIdFromString(ownerPeerId),
          FILE_TRANSFER_PROTOCOL
        );
        await writeToStream(
          stream,
          encodeMessage<FileTransferRequest>({
            kind: "block",
            fileCid,
            blockCid,
          })
        );
        const response = decodeMessage<FileTransferResponse>(await readAllFromStream(stream));

        if (response?.ok === true && response.kind === "block") {
          const bytes = base64ToBytes(response.block.payloadBase64);
          await persistBlock(blockCid, bytes);
          return bytes;
        }
      } catch (err) {
        console.warn("Erro ao buscar bloco remoto:", err);
      }
    }

    return null;
  };

  const assembleFile = async (cid: string): Promise<{ manifest: FileManifest; bytes: Uint8Array } | null> => {
    const manifest = (await readManifest(cid)) ?? (await fetchRemoteManifest(cid));

    if (manifest == null) {
      return null;
    }

    const chunks: Uint8Array[] = [];
    let total = 0;

    for (const block of manifest.blocks) {
      let bytes = await readBlockBytes(block.cid);

      if (bytes == null) {
        bytes = await fetchRemoteBlock(manifest.cid, block.cid);
      }

      if (bytes == null) {
        return null;
      }

      chunks.push(bytes);
      total += bytes.byteLength;
    }

    upsertSharedFile({
      manifest,
      ownerPeerId: currentIdentity.peerId,
      ownerDisplayName: currentIdentity.displayName,
      availableLocally: true,
    });

    await announceFile(manifest.cid);

    return {
      manifest,
      bytes: new Uint8Array(
        Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total)
      ),
    };
  };

  const replicateFileInBackground = (cid: string) => {
    const shared = sharedFiles.get(cid);

    if (shared == null) {
      return;
    }

    const decision = getReplicationDecision(shared);

    if (!decision.shouldReplicate) {
      if (!shared.availableLocally) {
        setReplicationStatus(cid, "skipped", decision.reason);
      }
      return;
    }

    if (replicationQueue.has(cid)) {
      return;
    }

    replicationQueue.add(cid);
    setReplicationStatus(cid, "queued");

    queueMicrotask(async () => {
      setReplicationStatus(cid, "replicating");

      try {
        const assembled = await assembleFile(cid);
        setReplicationStatus(
          cid,
          assembled == null ? "error" : "replicated",
          assembled == null ? "não foi possível obter todos os blocos" : undefined
        );
      } catch (err) {
        console.warn("Erro ao replicar arquivo:", err);
        setReplicationStatus(cid, "error", "falha durante a replicação");
      } finally {
        replicationQueue.delete(cid);
      }
    });
  };

  const getPeerList = () =>
    node.getPeers().map((peerId) => {
      const id = peerId.toString();
      const profile = peerProfiles.get(id);

      return {
        peerId: id,
        displayName: profile?.displayName ?? null,
      };
    });

  const getStatus = (): StatusResponse => ({
    peerId: currentIdentity.peerId,
    displayName: currentIdentity.displayName,
    httpPort: HTTP_PORT,
    p2pPort: PORT,
    connectedPeers: node.getPeers().length,
    autoReplicate: AUTO_REPLICATE,
    version: VERSION,
  });

  const getPeers = (): PeersResponse => ({
    self: {
      peerId: currentIdentity.peerId,
      displayName: currentIdentity.displayName,
    },
    peers: getPeerList(),
  });

  const getMessages = () => [...messages];

  const getFiles = () =>
    Array.from(sharedFiles.values()).sort((a, b) => b.createdAt - a.createdAt);

  const getSnapshot = (): SnapshotResponse => ({
    status: getStatus(),
    identity: currentIdentity,
    peers: getPeers(),
    messages: getMessages(),
    files: getFiles(),
  });

  const httpServer = await createHttpServer({
    node,
    pubsub,
    getIdentity: () => currentIdentity,
    getStatus,
    getPeers,
    getMessages,
    getFiles,
    getSnapshot,
    setDisplayName: async (displayName) => {
      const updated = await updateStoredIdentityDisplayName(IDENTITY_FILE, displayName);
      currentIdentity = updated.identity;
      notifyRealtimeListeners();
      await announceIdentity();
      await announceAllLocalFiles();
      return currentIdentity;
    },
    announceFile,
    assembleFile,
  });

  httpServer.listen(HTTP_PORT, () => {
    console.log("API a ouvir");
  });

  await announceIdentity();

  node.addEventListener("peer:connect", (evt) => {
    console.log("Peer conectado:", evt.detail.toString());
    notifyRealtimeListeners();
    void announceIdentity();
    void announceAllLocalFiles();

    for (const [cid, file] of sharedFiles) {
      if (!file.availableLocally) {
        replicateFileInBackground(cid);
      }
    }
  });

  node.addEventListener("peer:discovery", (evt) => {
    const peer = evt.detail;
    const addrs = peer.multiaddrs ?? [];

    if (addrs.length > 0) {
      node.dial(addrs).catch((err: Error) =>
        console.warn("Erro ao conectar:", err.message)
      );
    }

    notifyRealtimeListeners();
  });

  process.on("SIGINT", async () => {
    console.log("\nA encerrar...");
    httpServer.close();
    await node.stop();
    process.exit(0);
  });
}

async function createHttpServer(options: {
  node: Awaited<ReturnType<typeof createP2PNode>>;
  pubsub: PubsubService;
  getIdentity: () => StoredIdentity;
  getStatus: () => StatusResponse;
  getPeers: () => PeersResponse;
  getMessages: () => ChatMessage[];
  getFiles: () => SharedFile[];
  getSnapshot: () => SnapshotResponse;
  setDisplayName: (displayName: string) => Promise<StoredIdentity>;
  announceFile: (cid: string) => Promise<void>;
  assembleFile: (cid: string) => Promise<{ manifest: FileManifest; bytes: Uint8Array } | null>;
}) {
  const http = await import("node:http");
  const sseClients = new Set<import("node:http").ServerResponse>();

  const cors = (res: import("node:http").ServerResponse) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-File-Name, X-File-Type");
  };

  const sendSse = (
    res: import("node:http").ServerResponse,
    event: string,
    payload: unknown
  ) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  const broadcastSnapshot = () => {
    const snapshot = options.getSnapshot();

    for (const client of sseClients) {
      sendSse(client, "snapshot", snapshot);
    }
  };

  const unsubscribeRealtime = subscribeRealtime(broadcastSnapshot);

  const server = http.createServer((req, res) => {
    cors(res);

    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }

    const url = new URL(req.url ?? "/", `http://localhost:${HTTP_PORT}`);

    if (req.method === "GET" && url.pathname === "/api/status") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(options.getStatus()));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });

      sseClients.add(res);
      sendSse(res, "snapshot", options.getSnapshot());

      const heartbeat = setInterval(() => {
        res.write(": keep-alive\n\n");
      }, 15000);

      req.on("close", () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
      });

      return;
    }

    if (req.method === "GET" && url.pathname === "/api/identity") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(options.getIdentity()));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/peers") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(options.getPeers()));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/messages") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ messages: options.getMessages() }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/files") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ files: options.getFiles() }));
      return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/api/files/")) {
      const cid = decodeURIComponent(url.pathname.replace("/api/files/", ""));

      const sendFile = async () => {
        const assembled = await options.assembleFile(cid);

        if (assembled == null) {
          res.writeHead(404);
          res.end("Arquivo não encontrado");
          return;
        }

        res.setHeader(
          "Content-Type",
          assembled.manifest.mimeType || "application/octet-stream"
        );
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${encodeURIComponent(assembled.manifest.name)}"`
        );
        res.end(Buffer.from(assembled.bytes));
      };

      void sendFile();
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/identity") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", async () => {
        try {
          const { displayName } = JSON.parse(body) as { displayName?: string };

          if (typeof displayName !== "string" || displayName.trim().length === 0) {
            res.writeHead(400);
            res.end(JSON.stringify({ error: "displayName required" }));
            return;
          }

          const identity = await options.setDisplayName(displayName);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(identity));
        } catch {
          res.writeHead(400);
          res.end(JSON.stringify({ error: "invalid body" }));
        }
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/messages") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", async () => {
        try {
          const { text } = JSON.parse(body) as { text?: string };

          if (!text || typeof text !== "string") {
            res.writeHead(400);
            res.end(JSON.stringify({ error: "text required" }));
            return;
          }

          const identity = options.getIdentity();
          const msg: ChatMessage = {
            from: identity.peerId,
            displayName: identity.displayName,
            text: text.slice(0, 4096),
            ts: Date.now(),
          };

          messages.push(msg);
          ensureMessageLimit();
          notifyRealtimeListeners();

          await options.pubsub.publish(DEFAULT_CHAT_TOPIC, encodeMessage(msg));
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400);
          res.end(JSON.stringify({ error: "invalid body" }));
        }
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/files") {
      const nameHeader = req.headers["x-file-name"];
      const typeHeader = req.headers["x-file-type"];
      const fileName =
        typeof nameHeader === "string" && nameHeader.trim().length > 0
          ? nameHeader.trim().slice(0, 255)
          : `arquivo-${Date.now()}`;
      const mimeType =
        typeof typeHeader === "string" && typeHeader.trim().length > 0
          ? typeHeader.trim()
          : "application/octet-stream";

      const chunks: Uint8Array[] = [];
      let total = 0;

      req.on("data", (chunk: Buffer) => {
        total += chunk.byteLength;

        if (total <= MAX_FILE_BYTES) {
          chunks.push(new Uint8Array(chunk));
        }
      });

      req.on("end", async () => {
        try {
          if (total === 0) {
            res.writeHead(400);
            res.end(JSON.stringify({ error: "empty file" }));
            return;
          }

          if (total > MAX_FILE_BYTES) {
            res.writeHead(413);
            res.end(JSON.stringify({ error: "file too large" }));
            return;
          }

          const bytes = new Uint8Array(
            Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total)
          );
          const identity = options.getIdentity();
          const manifest = await createAndPersistFile({
            name: fileName,
            mimeType,
            bytes,
            createdAt: Date.now(),
            ownerPeerId: identity.peerId,
            ownerDisplayName: identity.displayName,
          });

          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(sharedFiles.get(manifest.cid)));

          options.announceFile(manifest.cid).catch((err) => {
            console.warn("Erro ao anunciar arquivo após upload:", err);
          });
        } catch {
          res.writeHead(500);
          res.end(JSON.stringify({ error: "upload failed" }));
        }
      });
      return;
    }

    res.writeHead(404).end();
  });

  server.on("close", () => {
    unsubscribeRealtime();
  });

  return server;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
