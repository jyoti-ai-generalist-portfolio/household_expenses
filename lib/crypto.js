//lib/crypto.js

// lib/crypto.js
import 'server-only';
import crypto from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12;

function getEncryptionKey() {
  const raw = process.env.LLM_CONFIG_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error('Missing LLM_CONFIG_ENCRYPTION_KEY environment variable.');
  }
  const key = Buffer.from(raw.trim(), 'hex');
  if (key.length !== 32) {
    throw new Error('LLM_CONFIG_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  return key;
}

/**
 * Encrypts a plaintext API key into `base64(iv):base64(authTag):base64(ciphertext)`.
 */
export function encryptSecret(plaintext) {
  if (!plaintext || typeof plaintext !== 'string') return null;
  const trimmed = plaintext.trim();
  if (!trimmed) return null;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts `iv:authTag:ciphertext` back into plaintext API key (server memory only).
 */
export function decryptSecret(encoded) {
  if (!encoded || typeof encoded !== 'string') return null;
  const parts = encoded.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret format.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Safe masked display string for the /account UI (never leaks the real key).
 */
export function maskSecret(plaintext) {
  if (!plaintext || plaintext.length < 6) return '••••';
  return `••••${plaintext.slice(-4)}`;
}