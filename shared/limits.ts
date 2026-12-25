export const LIMITS = {
  docChars: 200_000, docBytesHard: 1_000_000, msgBytes: 262_144,
  msgsPerSec: 30, msgBurst: 60, connsPerRoom: 50,
  imageBytes: 1_500_000, imagesPerRoom: 20, uploadsPerMin: 10,
  roomTtlMs: 14 * 24 * 60 * 60 * 1000,
  // 100 MB is also the largest request body Cloudflare accepts on the Free plan.
  fileBytes: 100_000_000, roomFileBytes: 300_000_000, fileChunkBytes: 1_500_000,
  historyEveryMs: 5 * 60_000, historyKeep: 30, explainChars: 12_000, questionChars: 500, previousChars: 2_000,
  // Across all rooms. The Free plan has 5 GB of Durable Object storage in total.
  siteStorageBytes: 4_000_000_000, uploadBytesPerDay: 1_000_000_000,
  // Student Python playground cloud save slots (Workspace DO).
  workspaceMaxFiles: 15, workspaceMaxAssets: 15, workspaceMaxTextBytes: 300_000, workspaceMaxAssetBytes: 5_000_000,
} as const;

const MAX_ROOM_LEN = 40;

/** The room everyone lands in from harveycodes.com. */
export const DEFAULT_ROOM = "now";

export function normalizeRoomName(raw: string): string | null {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_ROOM_LEN)
    .replace(/^-+|-+$/g, "");
  if (name === "" || isReservedRoom(name)) return null;
  return name;
}

// "/tools/..." and "/view/..." are app pages, never rooms ("/tools/qr" normalises to "tools-qr").
// "/go/..." are short links.
const RESERVED = ["tools", "view", "admin", "go"];
// Pages with nothing under them, so only the exact name is taken: "/about-me" is still a room.
const RESERVED_EXACT = ["about"];
export function isReservedRoom(name: string): boolean {
  return RESERVED_EXACT.includes(name) || RESERVED.some((r) => name === r || name.startsWith(r + "-"));
}

/** Student playground username: 2-24 chars, lowercase letters/digits/dash/underscore. */
export function normalizeUsername(raw: string): string | null {
  const name = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "").slice(0, 24);
  if (name.length < 2 || !/^[a-z0-9]/.test(name)) return null;
  return name;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin.trim());
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function randomRoomName(): string {
  let name = "";
  for (let i = 0; i < 6; i++) {
    name += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return name;
}

export class TokenBucket {
  private ratePerSec: number;
  private burst: number;
  private now: () => number;
  private tokens: number;
  private last: number;

  constructor(ratePerSec: number, burst: number, now: () => number = Date.now) {
    this.ratePerSec = ratePerSec;
    this.burst = burst;
    this.now = now;
    this.tokens = burst;
    this.last = now();
  }

  take(): boolean {
    const t = this.now();
    const elapsedSec = (t - this.last) / 1000;
    this.last = t;
    this.tokens = Math.min(this.burst, this.tokens + elapsedSec * this.ratePerSec);
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}