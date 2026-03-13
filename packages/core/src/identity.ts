/**
 * Identity — key-based peer identity with local persistence.
 * Phase 4.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
  generateKeyPair,
  privateKeyFromProtobuf,
  privateKeyToProtobuf,
  publicKeyToProtobuf,
} from "@libp2p/crypto/keys";
import { peerIdFromPrivateKey } from "@libp2p/peer-id";
import type { PrivateKey } from "@libp2p/interface";

export type Identity = {
  peerId: string;
  displayName: string;
  publicKey: string;
};

export type StoredIdentity = Identity & {
  privateKey: string;
};

type StoredIdentityFile = Partial<StoredIdentity>;

function toBase64(data: Uint8Array): string {
  return Buffer.from(data).toString("base64");
}

function fromBase64(data: string): Uint8Array {
  return new Uint8Array(Buffer.from(data, "base64"));
}

export function sanitizeDisplayName(name: string | undefined, peerId: string): string {
  const trimmed = name?.trim().slice(0, 32);

  if (trimmed != null && trimmed.length > 0) {
    return trimmed;
  }

  return `peer-${peerId.slice(0, 6)}`;
}

export function identityFromPrivateKey(
  privateKey: PrivateKey,
  displayName?: string
): StoredIdentity {
  const peerId = peerIdFromPrivateKey(privateKey).toString();

  return {
    peerId,
    displayName: sanitizeDisplayName(displayName, peerId),
    publicKey: toBase64(publicKeyToProtobuf(privateKey.publicKey)),
    privateKey: toBase64(privateKeyToProtobuf(privateKey)),
  };
}

export function parseStoredIdentity(data: StoredIdentity): {
  identity: StoredIdentity;
  privateKey: PrivateKey;
} {
  const privateKey = privateKeyFromProtobuf(fromBase64(data.privateKey));
  const identity = identityFromPrivateKey(privateKey, data.displayName);

  return {
    identity,
    privateKey,
  };
}

export async function loadOrCreateStoredIdentity(options: {
  filePath: string;
  displayName?: string;
}): Promise<{ identity: StoredIdentity; privateKey: PrivateKey }> {
  try {
    const raw = await readFile(options.filePath, "utf8");
    const parsed = JSON.parse(raw) as StoredIdentityFile;

    if (typeof parsed.privateKey === "string") {
      const loaded = parseStoredIdentity({
        peerId: parsed.peerId ?? "",
        displayName: parsed.displayName ?? options.displayName ?? "",
        publicKey: parsed.publicKey ?? "",
        privateKey: parsed.privateKey,
      });

      await saveStoredIdentity(options.filePath, loaded.identity);
      return loaded;
    }
  } catch {
    // If the file does not exist or is invalid, generate a fresh identity.
  }

  const privateKey = await generateKeyPair("Ed25519");
  const identity = identityFromPrivateKey(privateKey, options.displayName);
  await saveStoredIdentity(options.filePath, identity);

  return { identity, privateKey };
}

export async function saveStoredIdentity(
  filePath: string,
  identity: StoredIdentity
): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(identity, null, 2), "utf8");
}

export async function updateStoredIdentityDisplayName(
  filePath: string,
  displayName: string
): Promise<{ identity: StoredIdentity; privateKey: PrivateKey }> {
  const { identity, privateKey } = await loadOrCreateStoredIdentity({ filePath });
  const updated = {
    ...identity,
    displayName: sanitizeDisplayName(displayName, identity.peerId),
  };

  await saveStoredIdentity(filePath, updated);

  return {
    identity: updated,
    privateKey,
  };
}
