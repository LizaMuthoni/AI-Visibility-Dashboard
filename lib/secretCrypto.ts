const ENCRYPTED_PREFIX = "asqenc:v1:";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function encryptionKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(value: string, secret: string | null | undefined): Promise<string> {
  if (!secret) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(value));
  const packed = new Uint8Array(iv.length + ciphertext.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(ciphertext), iv.length);
  return `${ENCRYPTED_PREFIX}${encodeBase64(packed)}`;
}

export async function decryptSecret(value: string | null | undefined, secret: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  if (!value.startsWith(ENCRYPTED_PREFIX)) return value;
  if (!secret) throw new Error("INTEGRATION_ENCRYPTION_KEY is required to read encrypted integration secrets.");
  const packed = decodeBase64(value.slice(ENCRYPTED_PREFIX.length));
  const iv = packed.slice(0, 12);
  const ciphertext = packed.slice(12);
  const key = await encryptionKey(secret);
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return decoder.decode(plaintext);
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return value?.startsWith(ENCRYPTED_PREFIX) ?? false;
}

export async function hashIssuedToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
