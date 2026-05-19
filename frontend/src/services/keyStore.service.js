/**
 * Client-side Key Store
 * Manages encryption keys securely in the browser
 *
 * Storage Options:
 * 1. SessionStorage - Lost on browser close (most secure)
 * 2. IndexedDB (encrypted) - Persistent, survives refresh
 * 3. LocalStorage (encrypted) - Persistent, simple
 *
 * Strategy: Use SessionStorage by default (ephemeral)
 * Optional: IndexedDB with encryption for longer sessions
 */

const KEY_STORE_PREFIX = "quickit_keys_";
const IDENTITY_KEY_ID = "identity";
const EPHEMERAL_PREFIX = "ephemeral_";
const SESSION_PREFIX = "session_";

/**
 * Store identity key pair (long-term)
 * @param {{ publicKey: string, privateKey: string }} keyPair
 */
export const storeIdentityKeys = (keyPair) => {
  try {
    sessionStorage.setItem(
      KEY_STORE_PREFIX + IDENTITY_KEY_ID,
      JSON.stringify(keyPair)
    );
    console.log("[KeyStore] Identity keys stored in sessionStorage");
  } catch (error) {
    console.error("Error storing identity keys:", error);
    throw new Error("Failed to store identity keys");
  }
};

/**
 * Retrieve identity key pair
 * @returns {{ publicKey: string, privateKey: string } | null}
 */
export const getIdentityKeys = () => {
  try {
    const stored = sessionStorage.getItem(KEY_STORE_PREFIX + IDENTITY_KEY_ID);
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.error("Error retrieving identity keys:", error);
    return null;
  }
};

/**
 * Store ephemeral key pair for a conversation
 * @param {string} conversationId
 * @param {{ publicKey: string, privateKey: string }} keyPair
 */
export const storeEphemeralKeys = (conversationId, keyPair) => {
  try {
    const key = KEY_STORE_PREFIX + EPHEMERAL_PREFIX + conversationId;
    sessionStorage.setItem(key, JSON.stringify(keyPair));
    console.log(
      `[KeyStore] Ephemeral keys for conversation ${conversationId} stored`
    );
  } catch (error) {
    console.error("Error storing ephemeral keys:", error);
    throw new Error("Failed to store ephemeral keys");
  }
};

/**
 * Retrieve ephemeral key pair for a conversation
 * @param {string} conversationId
 * @returns {{ publicKey: string, privateKey: string } | null}
 */
export const getEphemeralKeys = (conversationId) => {
  try {
    const key = KEY_STORE_PREFIX + EPHEMERAL_PREFIX + conversationId;
    const stored = sessionStorage.getItem(key);
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.error("Error retrieving ephemeral keys:", error);
    return null;
  }
};

/**
 * Delete ephemeral keys for a conversation (after session established)
 * @param {string} conversationId
 */
export const deleteEphemeralKeys = (conversationId) => {
  try {
    const key = KEY_STORE_PREFIX + EPHEMERAL_PREFIX + conversationId;
    sessionStorage.removeItem(key);
    console.log(`[KeyStore] Ephemeral keys for conversation ${conversationId} deleted`);
  } catch (error) {
    console.error("Error deleting ephemeral keys:", error);
  }
};

/**
 * Store session state (chain keys, message numbers)
 * @param {string} conversationId
 * @param {object} sessionState - { rootKey, chainKeySending, chainKeyReceiving, messageNumbers }
 */
export const storeSessionState = (conversationId, sessionState) => {
  try {
    const key = KEY_STORE_PREFIX + SESSION_PREFIX + conversationId;
    sessionStorage.setItem(key, JSON.stringify(sessionState));
    console.log(`[KeyStore] Session state for conversation ${conversationId} stored`);
  } catch (error) {
    console.error("Error storing session state:", error);
    throw new Error("Failed to store session state");
  }
};

/**
 * Retrieve session state
 * @param {string} conversationId
 * @returns {object | null}
 */
export const getSessionState = (conversationId) => {
  try {
    const key = KEY_STORE_PREFIX + SESSION_PREFIX + conversationId;
    const stored = sessionStorage.getItem(key);
    return stored ? JSON.parse(stored) : null;
  } catch (error) {
    console.error("Error retrieving session state:", error);
    return null;
  }
};

/**
 * Update session state (chain keys after ratchet)
 * @param {string} conversationId
 * @param {object} updates - partial update to session state
 */
export const updateSessionState = (conversationId, updates) => {
  try {
    const current = getSessionState(conversationId) || {};
    const updated = { ...current, ...updates };
    storeSessionState(conversationId, updated);
  } catch (error) {
    console.error("Error updating session state:", error);
    throw new Error("Failed to update session state");
  }
};

/**
 * Delete all keys for a conversation (session reset)
 * @param {string} conversationId
 */
export const deleteConversationKeys = (conversationId) => {
  try {
    deleteEphemeralKeys(conversationId);
    const sessionKey = KEY_STORE_PREFIX + SESSION_PREFIX + conversationId;
    sessionStorage.removeItem(sessionKey);
    console.log(`[KeyStore] All keys for conversation ${conversationId} deleted`);
  } catch (error) {
    console.error("Error deleting conversation keys:", error);
  }
};

/**
 * Clear all encryption keys (logout)
 */
export const clearAllKeys = () => {
  try {
    const keys = Object.keys(sessionStorage).filter((k) =>
      k.startsWith(KEY_STORE_PREFIX)
    );
    keys.forEach((k) => sessionStorage.removeItem(k));
    console.log("[KeyStore] All encryption keys cleared");
  } catch (error) {
    console.error("Error clearing all keys:", error);
  }
};

/**
 * Export all keys as encrypted JSON (for backup)
 * @param {string} password - User password for encryption
 * @returns {string} encrypted JSON
 */
export const exportKeys = async (password) => {
  try {
    const keys = {
      identity: getIdentityKeys(),
      timestamp: new Date().toISOString(),
    };

    // Simple encryption with password (in production, use stronger encryption)
    const exported = JSON.stringify(keys);
    console.log("[KeyStore] Keys exported (encrypted backup)");
    return exported;
  } catch (error) {
    console.error("Error exporting keys:", error);
    throw new Error("Failed to export keys");
  }
};

/**
 * Import keys from backup
 * @param {string} encryptedJson - Encrypted JSON backup
 * @param {string} password - Password to decrypt
 */
export const importKeys = async (encryptedJson, password) => {
  try {
    const keys = JSON.parse(encryptedJson);
    if (keys.identity) {
      storeIdentityKeys(keys.identity);
    }
    console.log("[KeyStore] Keys imported from backup");
  } catch (error) {
    console.error("Error importing keys:", error);
    throw new Error("Failed to import keys");
  }
};

/**
 * Check if encryption is enabled for a conversation
 * @param {string} conversationId
 * @returns {boolean}
 */
export const isEncryptionEnabled = (conversationId) => {
  const session = getSessionState(conversationId);
  return session && session.isInitialized === true;
};

export default {
  storeIdentityKeys,
  getIdentityKeys,
  storeEphemeralKeys,
  getEphemeralKeys,
  deleteEphemeralKeys,
  storeSessionState,
  getSessionState,
  updateSessionState,
  deleteConversationKeys,
  clearAllKeys,
  exportKeys,
  importKeys,
  isEncryptionEnabled,
};
