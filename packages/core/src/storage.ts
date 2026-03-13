/**
 * Distributed storage — content-addressed blocks.
 * Phase 5–6.
 */

export type Block = {
  cid: string;
  data: Uint8Array;
};

export const DEFAULT_FILE_TOPIC = "chat-p2p/files";
export const FILE_TRANSFER_PROTOCOL = "/chat-p2p/file/1.0.0";
export const DEFAULT_BLOCK_SIZE = 256 * 1024;

export type FileBlock = {
  cid: string;
  size: number;
  index: number;
};

export type FileManifest = {
  cid: string;
  name: string;
  mimeType: string;
  size: number;
  blockSize: number;
  blocks: FileBlock[];
  createdAt: number;
};

export type SharedFile = {
  cid: string;
  name: string;
  mimeType: string;
  size: number;
  blockCount: number;
  localBlockCount: number;
  dhtProviderCount: number;
  replicationStatus:
    | "idle"
    | "queued"
    | "replicating"
    | "replicated"
    | "skipped"
    | "error";
  replicationReason?: string;
  owners: Array<{
    peerId: string;
    displayName?: string;
  }>;
  availableLocally: boolean;
  createdAt: number;
};

export type FileAnnouncement = {
  cid: string;
  name: string;
  mimeType: string;
  size: number;
  blockCount: number;
  ownerPeerId: string;
  ownerDisplayName?: string;
  ts: number;
};

export type FileTransferRequest =
  | {
      kind: "manifest";
      cid: string;
    }
  | {
      kind: "block";
      fileCid: string;
      blockCid: string;
    };

export type FileTransferResponse =
  | {
      ok: true;
      kind: "manifest";
      manifest: FileManifest;
    }
  | {
      ok: true;
      kind: "block";
      block: {
        fileCid: string;
        blockCid: string;
        payloadBase64: string;
      };
    }
  | {
      ok: false;
      error: string;
    };
