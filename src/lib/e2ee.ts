import type { EncryptedEnvelope } from '../types/rusty';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export interface LocalEcdhIdentity {
  keyPair: CryptoKeyPair;
  publicJwk: JsonWebKey;
}

/**
 * Generates an ephemeral ECDH P-256 keypair in browser Web Crypto memory.
 * Private key is non-extractable so it cannot be exfiltrated even from JS.
 */
export async function generateEcdhIdentity(): Promise<LocalEcdhIdentity> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits']
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  return { keyPair, publicJwk };
}

/**
 * Derives an authenticated AES-256-GCM session key from local ECDH private key
 * and the remote peer's ECDH public key using HKDF-SHA-256 bound to roomId.
 */
export async function deriveEcdhSessionKey(
  localPrivateKey: CryptoKey,
  localPublicJwk: JsonWebKey,
  remotePublicJwk: JsonWebKey,
  roomId: string
): Promise<{ key: CryptoKey; fingerprint: string }> {
  const remotePub = await crypto.subtle.importKey(
    'jwk',
    remotePublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: remotePub },
    localPrivateKey,
    256
  );

  const hkdfBase = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const saltDigest = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`AD-RUSTY-E2EE-SALT:${roomId.toUpperCase()}`)
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(saltDigest),
      info: encoder.encode('AD-RUSTY-AES256-GCM-V1'),
    },
    hkdfBase,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  // Order-independent safety fingerprint from both peers' public coordinates
  const pairTokens = [
    `${localPublicJwk.x || ''}.${localPublicJwk.y || ''}`,
    `${remotePublicJwk.x || ''}.${remotePublicJwk.y || ''}`,
  ].sort();
  const fpDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`${roomId}:${pairTokens.join('|')}`))
  );
  const hex = Array.from(fpDigest.slice(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  const fingerprint = `${hex.slice(0, 4)} · ${hex.slice(4, 8)} · ${hex.slice(8, 12)}`;

  return { key, fingerprint };
}

/**
 * Derives an AES-256-GCM room key from roomId + secret room token for
 * single-device / pre-handshake staging so no plaintext ever crosses the relay.
 */
export async function deriveRoomBaseKey(roomId: string, token: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`${roomId.toUpperCase()}:${token}`),
    'HKDF',
    false,
    ['deriveKey']
  );
  const salt = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`AD-RUSTY-ROOM-KEY:${roomId.toUpperCase()}`)
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      info: encoder.encode('AD-RUSTY-ROOM-AES256-GCM-V1'),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Derives a persistent AES-256-GCM key scoped exclusively to a specific (PC UID, Phone UID) pair.
 * Reconnecting the exact same two devices via a new QR or after renaming restores encrypted history
 * seamlessly, while any third device gets a completely different pairId and cannot decrypt it.
 */
export async function derivePairKey(pairId: string): Promise<CryptoKey> {
  const cleanPair = pairId.trim().toLowerCase();
  const material = await crypto.subtle.importKey(
    'raw',
    encoder.encode(`AD-RUSTY-PAIR-SECRET:${cleanPair}`),
    'HKDF',
    false,
    ['deriveKey']
  );
  const salt = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`AD-RUSTY-PAIR-SALT:${cleanPair}`)
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(salt),
      info: encoder.encode('AD-RUSTY-PAIR-AES256-GCM-V1'),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts any JSON-serializable payload with AES-256-GCM and a fresh 96-bit IV.
 */
export async function encryptJsonPayload(
  key: CryptoKey,
  data: unknown,
  mode: 'ecdh' | 'room' | 'pair'
): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = encoder.encode(JSON.stringify(data));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return {
    v: 1,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(cipherBuf)),
    mode,
  };
}

/**
 * Decrypts and authenticates an AES-256-GCM envelope.
 * Throws automatically if the tag fails or any byte was tampered with.
 */
export async function decryptJsonPayload<T>(
  key: CryptoKey,
  envelope: EncryptedEnvelope
): Promise<T> {
  const ivBytes = base64ToBytes(envelope.iv);
  const ctBytes = base64ToBytes(envelope.ct);
  const ivCopy = new Uint8Array(ivBytes.length);
  ivCopy.set(ivBytes);
  const ctCopy = new Uint8Array(ctBytes.length);
  ctCopy.set(ctBytes);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy },
    key,
    ctCopy
  );
  return JSON.parse(decoder.decode(plainBuf)) as T;
}
