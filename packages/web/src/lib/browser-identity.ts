export type BrowserIdentity = {
  peerId: string;
  displayName: string;
};

const STORAGE_KEY = "chat-p2p.browser-identity";

export function createBrowserRandomId(prefix = "browser"): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;

  if (typeof cryptoApi?.randomUUID === "function") {
    return `${prefix}-${cryptoApi.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  }

  if (typeof cryptoApi?.getRandomValues === "function") {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${prefix}-${hex.slice(0, 20)}`;
  }

  const fallback = Math.random().toString(16).slice(2) + Date.now().toString(16);
  return `${prefix}-${fallback.slice(0, 20)}`;
}

function sanitizeDisplayName(name: string | undefined, peerId: string): string {
  const trimmed = name?.trim().slice(0, 32);

  if (trimmed != null && trimmed.length > 0) {
    return trimmed;
  }

  return `browser-${peerId.slice(-6)}`;
}

export function loadOrCreateBrowserIdentity(): BrowserIdentity {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (raw != null) {
      const parsed = JSON.parse(raw) as Partial<BrowserIdentity>;

      if (typeof parsed.peerId === "string") {
        const identity = {
          peerId: parsed.peerId,
          displayName: sanitizeDisplayName(parsed.displayName, parsed.peerId),
        };

        saveBrowserIdentity(identity);
        return identity;
      }
    }
  } catch {
    // Ignore invalid persisted identity and create a new one.
  }

  const peerId = createBrowserRandomId("browser");
  const identity = {
    peerId,
    displayName: sanitizeDisplayName(undefined, peerId),
  };

  saveBrowserIdentity(identity);
  return identity;
}

export function saveBrowserIdentity(identity: BrowserIdentity): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
}

export function updateBrowserIdentityDisplayName(
  identity: BrowserIdentity,
  displayName: string
): BrowserIdentity {
  const updated = {
    ...identity,
    displayName: sanitizeDisplayName(displayName, identity.peerId),
  };

  saveBrowserIdentity(updated);
  return updated;
}
