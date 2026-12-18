// First-load trim (2026-12-18): Orderly's core imports `PublicKey` from @solana/web3.js for one job: a Solana
// account's id is keccak(abi(bytes32 wallet, bytes32 broker)), and the wallet's 32 bytes come from
// `new PublicKey(address).toBytes()`. That one import kept all of web3.js in the shared vendor chunk.
// vite.config.ts (firstLoadTrims, SOLANA_PUBKEY_LITE_IMPORTERS) hands core this PublicKey: base58 to exactly 32
// bytes, the same answer and the same refusal as web3.js (pinned against the real class by
// solanaPublicKeyLite.test.mjs). Every other importer keeps the real web3.js.

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const INDEX = new Map([...ALPHABET].map((c, i) => [c, i]));
const KEY_LENGTH = 32;

export function base58Decode(text) {
  if (typeof text !== "string") throw new Error("Non-base58 input");
  let zeros = 0;
  while (zeros < text.length && text[zeros] === "1") zeros++;
  const bytes = []; // little-endian
  for (let i = zeros; i < text.length; i++) {
    const v = INDEX.get(text[i]);
    if (v === undefined) throw new Error("Non-base58 character");
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[out.length - 1 - i] = bytes[i];
  return out;
}

export function base58Encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = []; // little-endian base58
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let s = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) s += ALPHABET[digits[i]];
  return s;
}

export class PublicKey {
  constructor(value) {
    let bytes;
    if (typeof value === "string") {
      bytes = base58Decode(value);
      if (bytes.length !== KEY_LENGTH) throw new Error("Invalid public key input");
    } else if (value instanceof Uint8Array || Array.isArray(value)) {
      if (value.length > KEY_LENGTH) throw new Error("Invalid public key input");
      bytes = new Uint8Array(KEY_LENGTH);
      bytes.set(value, KEY_LENGTH - value.length);
    } else if (value instanceof PublicKey) {
      bytes = value.toBytes();
    } else {
      throw new Error("Invalid public key input");
    }
    this._bytes = Uint8Array.from(bytes);
  }
  toBytes() {
    return Uint8Array.from(this._bytes);
  }
  toBase58() {
    return base58Encode(this._bytes);
  }
  toString() {
    return this.toBase58();
  }
  toJSON() {
    return this.toBase58();
  }
  equals(other) {
    const b = other.toBytes();
    return b.length === KEY_LENGTH && b.every((x, i) => x === this._bytes[i]);
  }
}
