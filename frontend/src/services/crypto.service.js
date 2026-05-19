import TweetNaCl from "tweetnacl";
import { v4 as uuidv4 } from "uuid";

/**
 * Frontend Cryptographic Services
 * Handles X3DH key exchange and message encryption/decryption
 *
 * Note: Private keys are managed locally in the browser
 * Never sent to the server (only public keys and ephemeral keys)
 */

// ============ TweetNaCl Helper Functions ============

/**
 * Convert hex string to Uint8Array
 */
const hexToUint8Array = (hex) => {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
  }
  return bytes;
};

/**
 * Convert Uint8Array to hex string
 */
const uint8ArrayToHex = (arr) => {
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

/**
 * Generate a Curve25519 key pair
 */
const generateKeyPair = () => {
  const keyPair = TweetNaCl.box.keyPair();
  return {
    publicKey: uint8ArrayToHex(keyPair.publicKey),
    privateKey: uint8ArrayToHex(keyPair.secretKey),
  };
};

// ============ X3DH Key Exchange ============

/**
 * Perform ECDH (Elliptic Curve Diffie-Hellman)
 * @param {string} myPrivateKeyHex - My private key (hex)
 * @param {string} theirPublicKeyHex - Their public key (hex)
 * @returns {string} shared secret (hex)
 */
const performDH = (myPrivateKeyHex, theirPublicKeyHex) => {
  const myPrivateKey = hexToUint8Array(myPrivateKeyHex);
  const theirPublicKey = hexToUint8Array(theirPublicKeyHex);

  // NaCl's box.before computes the shared secret
  const sharedSecret = TweetNaCl.box.before(theirPublicKey, myPrivateKey);
  return uint8ArrayToHex(sharedSecret);
};

/**
 * Perform X3DH key exchange
 * Called by initiating user to establish session with target user
 *
 * @param {object} params
 * @param {string} params.myIdentityPrivateKey - My identity private key (hex)
 * @param {string} params.myIdentityPublicKey - My identity public key (hex)
 * @param {string} params.myEphemeralPrivateKey - My ephemeral private key (hex)
 * @param {string} params.myEphemeralPublicKey - My ephemeral public key (hex)
 * @param {object} params.theirPrekeyBundle - Their prekey bundle from server
 * @returns {string} shared secret (32 bytes, hex)
 */
export const performX3DH = async (params) => {
  const {
    myIdentityPrivateKey,
    myIdentityPublicKey,
    myEphemeralPrivateKey,
    myEphemeralPublicKey,
    theirPrekeyBundle,
  } = params;

  try {
    // 4 ECDH operations
    const dh1 = performDH(myEphemeralPrivateKey, theirPrekeyBundle.signedPrekey.publicKey);
    const dh2 = performDH(myIdentityPrivateKey, theirPrekeyBundle.signedPrekey.publicKey);
    const dh3 = performDH(myEphemeralPrivateKey, theirPrekeyBundle.identityPublicKey);
    const dh4 = performDH(myEphemeralPrivateKey, theirPrekeyBundle.oneTimePrekey.publicKey);

    // Concatenate results
    const dhConcat = dh1 + dh2 + dh3 + dh4;

    // HKDF derive (we'll use crypto-js on frontend or a simple HMAC-SHA256 chain)
    // For simplicity, we'll use HMAC-SHA256 to derive the shared secret
    const sharedSecret = await deriveKeySimple(dhConcat, "X3DH");

    return sharedSecret;
  } catch (error) {
    console.error("X3DH error:", error);
    throw new Error("Failed to perform X3DH: " + error.message);
  }
};

/**
 * Simple HMAC-SHA256-based key derivation (frontend)
 * In production, use full HKDF implementation
 */
const deriveKeySimple = async (ikm, context) => {
  // Use SubtleCrypto for HMAC
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    hexToUint8Array(ikm),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(context)
  );

  return uint8ArrayToHex(new Uint8Array(signature));
};

/**
 * Derive a context-specific key from a base hex key.
 * Useful for per-media encryption where the key must be stable by message id.
 * @param {string} baseKeyHex
 * @param {string} context
 * @returns {Promise<string>}
 */
export const deriveContextKey = async (baseKeyHex, context) => {
  return deriveKeySimple(baseKeyHex, context);
};

/**
 * Initialize chain keys from shared secret (Double Ratchet)
 * @param {string} sharedSecretHex - Shared secret from X3DH
 * @returns {{ chainKeySending: string, chainKeyReceiving: string, rootKey: string }}
 */
export const initializeChainKeys = async (sharedSecretHex) => {
  const rootKey = sharedSecretHex;

  // Derive sending chain key
  const chainKeySending = await deriveKeySimple(rootKey, "ChainKeySending");

  // Derive receiving chain key
  const chainKeyReceiving = await deriveKeySimple(rootKey, "ChainKeyReceiving");

  return {
    rootKey,
    chainKeySending,
    chainKeyReceiving,
  };
};

// ============ Double Ratchet (Message Encryption) ============

/**
 * KDF for chain key ratcheting
 * Derives message key and next chain key from current chain key
 *
 * @param {string} chainKeyHex - Current chain key (hex)
 * @returns {{ messageKey: string, nextChainKey: string }}
 */
export const kdChain = async (chainKeyHex) => {
  // messageKey = HMAC-SHA256(chainKey, 0x01)
  const encoder = new TextEncoder();
  const chainKeyBytes = hexToUint8Array(chainKeyHex);

  const key = await crypto.subtle.importKey(
    "raw",
    chainKeyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const sig1 = await crypto.subtle.sign("HMAC", key, encoder.encode("\x01"));
  const messageKey = uint8ArrayToHex(new Uint8Array(sig1));

  const sig2 = await crypto.subtle.sign("HMAC", key, encoder.encode("\x02"));
  const nextChainKey = uint8ArrayToHex(new Uint8Array(sig2));

  return { messageKey, nextChainKey };
};

// ============ Message Encryption/Decryption ============

/**
 * Encrypt a message using AES-256-GCM
 * @param {string} plaintext - Text to encrypt
 * @param {string} messageKeyHex - 32-byte message key (hex)
 * @returns {{ ciphertext: string, nonce: string }} both hex-encoded
 */
export const encryptMessage = async (plaintext, messageKeyHex) => {
  const key = hexToUint8Array(messageKeyHex);
  const nonce = crypto.getRandomValues(new Uint8Array(12)); // 96-bit

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );

    const encoder = new TextEncoder();
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      cryptoKey,
      encoder.encode(plaintext)
    );

    return {
      ciphertext: uint8ArrayToHex(new Uint8Array(ciphertext)),
      nonce: uint8ArrayToHex(nonce),
    };
  } catch (error) {
    console.error("Encryption error:", error);
    throw new Error("Failed to encrypt message: " + error.message);
  }
};

/**
 * Decrypt a message using AES-256-GCM
 * @param {string} ciphertextHex - Ciphertext (hex)
 * @param {string} nonceHex - Nonce (hex)
 * @param {string} messageKeyHex - 32-byte message key (hex)
 * @returns {string} plaintext
 */
export const decryptMessage = async (ciphertextHex, nonceHex, messageKeyHex) => {
  const key = hexToUint8Array(messageKeyHex);
  const nonce = hexToUint8Array(nonceHex);
  const ciphertext = hexToUint8Array(ciphertextHex);

  console.log("[CRYPTO] decryptMessage inputs", {
    ciphertextBytes: ciphertext.length,
    nonceBytes: nonce.length,
    keyBytes: key.length,
  });

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce },
      cryptoKey,
      ciphertext
    );

    return new TextDecoder().decode(plaintext);
  } catch (error) {
    console.error("Decryption error:", {
      name: error?.name,
      message: error?.message,
      ciphertextBytes: ciphertext.length,
      nonceBytes: nonce.length,
      keyBytes: key.length,
    });
    throw new Error("Failed to decrypt message: " + error.message);
  }
};

/**
 * Encrypt ArrayBuffer (binary) using AES-256-GCM
 * @param {ArrayBuffer} arrayBuffer
 * @param {string} messageKeyHex
 * @returns {{ ciphertextHex: string, ciphertextBytes: Uint8Array, nonceHex: string }}
 */
export const encryptArrayBuffer = async (arrayBuffer, messageKeyHex) => {
  const key = hexToUint8Array(messageKeyHex);
  const nonce = crypto.getRandomValues(new Uint8Array(12));

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "AES-GCM" },
      false,
      ["encrypt"]
    );

    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      cryptoKey,
      arrayBuffer
    );

    const ciphertextBytes = new Uint8Array(ciphertext);
    return {
      ciphertextHex: uint8ArrayToHex(ciphertextBytes),
      ciphertextBytes,
      nonceHex: uint8ArrayToHex(nonce),
    };
  } catch (error) {
    console.error("Binary encryption error:", error);
    throw new Error("Failed to encrypt binary data: " + error.message);
  }
};

/**
 * Decrypt ArrayBuffer (binary) using AES-256-GCM
 * @param {Uint8Array} ciphertextBytes
 * @param {string} nonceHex
 * @param {string} messageKeyHex
 * @returns {ArrayBuffer}
 */
export const decryptArrayBuffer = async (
  ciphertextBytes,
  nonceHex,
  messageKeyHex,
  options = {}
) => {
  const key = hexToUint8Array(messageKeyHex);
  const nonce = hexToUint8Array(nonceHex);

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      key,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonce },
      cryptoKey,
      ciphertextBytes
    );

    return plaintext;
  } catch (error) {
    if (!options.silent) {
      console.error("Binary decryption error:", error);
    }
    throw new Error("Failed to decrypt binary data: " + error.message);
  }
};

// ============ Key Pair Generation (for client setup) ============

/**
 * Generate identity key pair (persistent, per user)
 */
export const generateIdentityKeyPair = () => {
  return generateKeyPair();
};

/**
 * Generate ephemeral key pair (temporary, per conversation)
 */
export const generateEphemeralKeyPair = () => {
  return generateKeyPair();
};

// ============ Export Utilities ============

export default {
  generateKeyPair,
  performDH,
  performX3DH,
  initializeChainKeys,
  kdChain,
  encryptMessage,
  decryptMessage,
  generateIdentityKeyPair,
  generateEphemeralKeyPair,
  hexToUint8Array,
  uint8ArrayToHex,
  encryptArrayBuffer,
  decryptArrayBuffer,
};
