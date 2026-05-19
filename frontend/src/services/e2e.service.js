/**
 * E2E Encryption Integration Service
 * Coordinates key generation, registration, and session establishment
 */

import axiosInstance from "./url.service";
import { generateIdentityKeyPair, generateEphemeralKeyPair, performX3DH, initializeChainKeys, kdChain, deriveContextKey, decryptMessage } from "./crypto.service";
import {
  storeIdentityKeys,
  getIdentityKeys,
  storeEphemeralKeys,
  getEphemeralKeys,
  storeSessionState,
  getSessionState,
} from "./keyStore.service";
import useUserStore from "../store/useUserStore";
import { toast } from "react-toastify";

let initPromise = null;
let initUserId = null;
let initializedUserId = null;

/**
 * Initialize E2E encryption for the current user
 * Called once on first login
 * Generates and registers all required keys
 */
export const initializeE2E = async () => {
  const currentUserId = useUserStore.getState()?.user?._id || null;
  if (currentUserId && initializedUserId && String(initializedUserId) === String(currentUserId)) {
    return { success: true, message: "E2E already initialized" };
  }

  if (initPromise && initUserId && currentUserId && String(initUserId) === String(currentUserId)) {
    return initPromise;
  }

  initUserId = currentUserId;
  initPromise = (async () => {
  try {
    console.log("[E2E Init] Starting key generation and registration...");

    // Check if user already has keys
    const existingKeys = getIdentityKeys();
    if (existingKeys) {
      console.log("[E2E Init] User already has keys, skipping registration");
      initializedUserId = currentUserId;
      return { success: true, message: "Keys already registered" };
    }

    // Generate identity key pair
    const identityKeyPair = generateIdentityKeyPair();
    console.log("[E2E Init] Identity key pair generated");

    // Store locally
    storeIdentityKeys(identityKeyPair);

    // Register keys with backend
    try {
      const response = await axiosInstance.post("/crypto/register-keys");

      if (response.data.status === "success") {
        console.log("[E2E Init] Keys registered successfully on backend");
        initializedUserId = currentUserId;
        toast.success("End-to-end encryption enabled");
        return {
          success: true,
          message: "E2E encryption initialized",
          data: response.data.data,
        };
      }
    } catch (error) {
      if (error.response?.status === 400 && error.response?.data?.message?.includes("already registered")) {
        // Keys already registered on backend, store locally
        console.log("[E2E Init] Keys already registered on backend, storing locally");
        initializedUserId = currentUserId;
        return { success: true, message: "Keys already registered" };
      }
      throw error;
    }
  } catch (error) {
    console.error("[E2E Init] Error:", error);
    toast.error("Failed to initialize encryption: " + error.message);
    return { success: false, error: error.message };
  }
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
};

/**
 * Establish a session with another user (X3DH)
 * Called when opening a conversation with a new user
 * @param {string} targetUserId - ID of the other user
 * @param {string} conversationId - Conversation ID (optional, for existing conversations)
 */
export const establishSessionWithUser = async (targetUserId, conversationId = null) => {
  try {
    console.log("[E2E Session] Establishing session with user:", targetUserId);

    // Get our keys
    const myIdentityKeys = getIdentityKeys();
    if (!myIdentityKeys) {
      throw new Error("User keys not initialized. Call initializeE2E first.");
    }

    // Generate ephemeral key pair
    const myEphemeralKeys = generateEphemeralKeyPair();
    storeEphemeralKeys(conversationId || targetUserId, myEphemeralKeys);

    // Fetch target user's prekey bundle
    const bundleResponse = await axiosInstance.get(
      `/crypto/prekeys/${targetUserId}`
    );

    if (bundleResponse.data.status !== "success") {
      throw new Error("Failed to fetch prekey bundle: " + bundleResponse.data.message);
    }

    const theirPrekeyBundle = bundleResponse.data.data;
    console.log("[E2E Session] Prekey bundle fetched for target user");

    // Perform X3DH
    const sharedSecret = await performX3DH({
      myIdentityPrivateKey: myIdentityKeys.privateKey,
      myIdentityPublicKey: myIdentityKeys.publicKey,
      myEphemeralPrivateKey: myEphemeralKeys.privateKey,
      myEphemeralPublicKey: myEphemeralKeys.publicKey,
      theirPrekeyBundle,
    });

    console.log("[E2E Session] X3DH completed, shared secret derived");

    // Initialize chain keys
    const { rootKey, chainKeySending, chainKeyReceiving } =
      await initializeChainKeys(sharedSecret);

    // Initial message numbers
    const messageNumbers = {
      [targetUserId]: 0, // their message count
    };

    // Prepare request to backend
    const sessionRequest = {
      conversationId,
      bobId: targetUserId,
      bobPrekeyBundle: theirPrekeyBundle,
      aliceEphemeralPublicKey: myEphemeralKeys.publicKey,
      aliceEphemeralPrivateKey: myEphemeralKeys.privateKey,
      aliceIdentityPublicKey: myIdentityKeys.publicKey,
      aliceIdentityPrivateKey: myIdentityKeys.privateKey,
    };

    // Send to backend (X3DH endpoint stores encrypted session)
    const sessionResponse = await axiosInstance.post(
      "/x3dh/establish-session",
      sessionRequest
    );

    if (sessionResponse.data.status !== "success") {
      throw new Error("Failed to establish session: " + sessionResponse.data.message);
    }

    const { sessionKeyId, conversationId: newConversationId } =
      sessionResponse.data.data;

    // Store initial local session state (will be normalized from server below)
    const finalConvId = newConversationId || conversationId;
    storeSessionState(finalConvId, {
      sessionKeyId,
      rootKey,
      chainKeySending,
      chainKeyReceiving,
      messageNumbers,
      isInitialized: true,
      createdAt: new Date().toISOString(),
    });

    // Normalize session state from backend so both participants use the same root/chain values.
    const normalizedSession = await loadSessionFromServer(finalConvId);
    if (!normalizedSession) {
      throw new Error("Failed to load canonical session state from server");
    }

    const canonicalState = getSessionState(finalConvId);
    if (!canonicalState || !canonicalState.isInitialized || !canonicalState.rootKey) {
      throw new Error("Canonical session state is missing required keys");
    }

    console.log("[E2E Session] Session established and stored locally");
    toast.success("Secure session established");

    return {
      success: true,
      sessionKeyId,
      conversationId: finalConvId,
      message: "Ready to send encrypted messages",
    };
  } catch (error) {
    console.error("[E2E Session] Error:", error);
    toast.error("Failed to establish session: " + error.message);
    return { success: false, error: error.message };
  }
};

/**
 * Load an existing session for a conversation from the backend
 * Used by the receiving user when decrypting messages for the first time.
 * @param {string} conversationId
 * @returns {Promise<object|null>}
 */
export const loadSessionFromServer = async (conversationId) => {
  try {
    if (!conversationId) return null;

    console.log("[E2E Session] Loading session from server", {
      conversationId,
      currentUserId: useUserStore.getState()?.user?._id || null,
    });

    const response = await axiosInstance.get(`/x3dh/session-key/${conversationId}`);
    if (response.data.status !== "success") {
      console.warn("[E2E Session] Non-success session response", {
        conversationId,
        status: response.data.status,
        message: response.data.message,
      });
      return null;
    }

    const session = response.data.data;
    const currentUserId = useUserStore.getState()?.user?._id;
    const initiatorId = session.participants?.[0];
    const isReceiver = currentUserId && initiatorId && String(currentUserId) !== String(initiatorId);

    const chainKeySending = isReceiver ? session.chainKeyReceiving : session.chainKeySending;
    const chainKeyReceiving = isReceiver ? session.chainKeySending : session.chainKeyReceiving;

    console.log("[E2E Session] Session loaded", {
      conversationId,
      sessionKeyId: session.sessionKeyId,
      initiatorId,
      currentUserId,
      isReceiver,
      hasSendingKey: Boolean(chainKeySending),
      hasReceivingKey: Boolean(chainKeyReceiving),
      messageNumbers: session.messageNumbers || {},
    });

    storeSessionState(conversationId, {
      sessionKeyId: session.sessionKeyId,
      rootKey: session.rootKey,
      chainKeySending,
      chainKeyReceiving,
      messageNumbers: session.messageNumbers || {},
      isInitialized: true,
      participants: session.participants,
      isReceiver,
      createdAt: new Date().toISOString(),
    });

    return session;
  } catch (error) {
    console.error("[E2E Session] Failed to load session from server:", error);
    return null;
  }
};

/**
 * Persist the current session state to the backend.
 * This keeps both participants aligned after encrypted sends.
 * @param {string} conversationId
 * @returns {Promise<boolean>}
 */
export const syncSessionStateToServer = async (conversationId) => {
  try {
    const sessionState = getSessionState(conversationId);
    if (!sessionState || !sessionState.sessionKeyId) {
      console.warn("[E2E Session] Skip sync, missing session state", {
        conversationId,
      });
      return false;
    }

    console.log("[E2E Session] Syncing session state", {
      conversationId,
      sessionKeyId: sessionState.sessionKeyId,
      hasSendingKey: Boolean(sessionState.chainKeySending),
      hasReceivingKey: Boolean(sessionState.chainKeyReceiving),
      messageNumbers: sessionState.messageNumbers || {},
    });

    const response = await axiosInstance.post("/x3dh/update-session", {
      sessionKeyId: sessionState.sessionKeyId,
      chainKeySending: sessionState.chainKeySending,
      chainKeyReceiving: sessionState.chainKeyReceiving,
      messageNumbers: sessionState.messageNumbers,
    });

    return response.data.status === "success";
  } catch (error) {
    console.error("[E2E Session] Failed to sync session state:", error);
    return false;
  }
};

/**
 * Prepare a message for encryption
 * Ratchets chain key and derives message key
 * @param {string} plaintext - Message text
 * @param {string} conversationId - Conversation ID
 * @returns {{ ciphertext: string, nonce: string, messageKey: string } | null}
 */
export const prepareMessageForEncryption = async (
  plaintext,
  conversationId
) => {
  try {
    const sessionState = getSessionState(conversationId);
    if (!sessionState || !sessionState.isInitialized) {
      console.warn("[E2E Encrypt] No session found, sending plaintext");
      return null;
    }

    // Ratchet chain key
    const { messageKey, nextChainKey } = await kdChain(
      sessionState.chainKeySending
    );

    // Update session state with new chain key
    sessionState.chainKeySending = nextChainKey;

    const currentUserId = useUserStore.getState()?.user?._id;
    const currentCount = Number(
      (currentUserId && sessionState.messageNumbers?.[currentUserId]) || 0
    );
    const myMessageNumber = currentCount + 1;

    sessionState.messageNumbers = {
      ...(sessionState.messageNumbers || {}),
      ...(currentUserId ? { [currentUserId]: myMessageNumber } : {}),
    };

    storeSessionState(conversationId, sessionState);

    return { messageKey, myMessageNumber };
  } catch (error) {
    console.error("[E2E Encrypt] Error preparing message:", error);
    return null;
  }
};

/**
 * Prepare a message for decryption
 * Ratchets receiving chain key
 * @param {string} conversationId
 * @param {string} senderMessageNumber
 */
export const prepareMessageForDecryption = async (
  conversationId,
  senderMessageNumber,
  options = {}
) => {
  try {
    console.log("[E2E Decrypt] Start", {
      conversationId,
      senderMessageNumber,
      senderId: options.senderId || null,
      currentUserId: useUserStore.getState()?.user?._id || null,
      hasCiphertext: Boolean(options.ciphertext),
      hasNonce: Boolean(options.nonce),
    });

    let sessionState = getSessionState(conversationId);
    if (!sessionState || !sessionState.isInitialized) {
      console.log("[E2E Decrypt] No local session, loading from server", {
        conversationId,
      });
      await loadSessionFromServer(conversationId);
      sessionState = getSessionState(conversationId);
    }
    if (!sessionState || !sessionState.isInitialized) {
      console.warn("[E2E Decrypt] No session found");
      return null;
    }

    console.log("[E2E Decrypt] Session state ready", {
      conversationId,
      sessionKeyId: sessionState.sessionKeyId || null,
      isReceiver: Boolean(sessionState.isReceiver),
      hasSendingKey: Boolean(sessionState.chainKeySending),
      hasReceivingKey: Boolean(sessionState.chainKeyReceiving),
      messageNumbers: sessionState.messageNumbers || {},
    });

    const currentUserId = useUserStore.getState()?.user?._id;
    const senderId = options.senderId ? String(options.senderId) : null;
    const preferSendingChain =
      options.useSendingChain ??
      (currentUserId && senderId && String(currentUserId) === senderId);

    const attempts = preferSendingChain
      ? ["sending", "receiving"]
      : ["receiving", "sending"];

    const ciphertext = options.ciphertext;
    const nonce = options.nonce;
    const senderKey = senderId || currentUserId || "unknown";
    const targetMessageNumber = Number(senderMessageNumber || 0);
    const currentTrackedMessageNumber = Number(sessionState.messageNumbers?.[senderKey] || 0);

    console.log("[E2E Decrypt] Message number state", {
      conversationId,
      senderKey,
      targetMessageNumber,
      currentTrackedMessageNumber,
      stepsToAdvance: Math.max(0, targetMessageNumber - currentTrackedMessageNumber),
    });

    for (const chainName of attempts) {
      console.log("[E2E Decrypt] Attempting chain", {
        conversationId,
        senderMessageNumber,
        chainName,
        hasChainKey:
          chainName === "sending"
            ? Boolean(sessionState.chainKeySending)
            : Boolean(sessionState.chainKeyReceiving),
      });

      const chainKey =
        chainName === "sending"
          ? sessionState.chainKeySending
          : sessionState.chainKeyReceiving;

      if (!chainKey || !ciphertext || !nonce) {
        continue;
      }

      let workingChainKey = chainKey;
      let messageKey = null;
      let nextChainKey = null;
      const targetNum = Math.max(1, targetMessageNumber);

      // If the local ratchet has already advanced past this message, reconstruct from rootKey
      // and re-derive from the beginning of the session so historical messages can still decrypt.
      if (targetNum <= currentTrackedMessageNumber && sessionState.rootKey) {
        try {
          const freshChains = await initializeChainKeys(sessionState.rootKey);
          workingChainKey = chainName === "sending" ? freshChains.chainKeySending : freshChains.chainKeyReceiving;
          console.debug("[E2E Decrypt] Using fresh chain baseline from rootKey", {
            conversationId,
            chainName,
            currentTrackedMessageNumber,
            targetMessageNumber: targetNum,
          });
        } catch (baselineErr) {
          console.warn("[E2E Decrypt] Failed to rebuild baseline chains from rootKey", {
            conversationId,
            chainName,
            errorName: baselineErr?.name,
            errorMessage: baselineErr?.message,
          });
        }
      }

      const stepsToAdvance = Math.max(1, targetNum - (targetNum <= currentTrackedMessageNumber ? 0 : currentTrackedMessageNumber));

      for (let step = 0; step < stepsToAdvance; step++) {
        const derived = await kdChain(workingChainKey);
        messageKey = derived.messageKey;
        nextChainKey = derived.nextChainKey;
        workingChainKey = derived.nextChainKey;
      }

      // Diagnostic: log derived keys (lengths only) and numerical state
      try {
        console.debug('[E2E Decrypt] Derived key info', {
          conversationId,
          chainName,
          stepsToAdvance,
          currentTrackedMessageNumber,
          targetMessageNumber,
          messageKeyBytes: (messageKey || '').length / 2,
          nextChainKeyBytes: (nextChainKey || '').length / 2,
        });
      } catch (err) {
        // ignore debug errors
      }

      try {
        const plaintext = await decryptMessage(ciphertext, nonce, messageKey);

        console.log("[E2E Decrypt] Success", {
          conversationId,
          senderMessageNumber,
          chainName,
          plaintextLength: plaintext?.length || 0,
        });

        if (chainName === "sending") {
          sessionState.chainKeySending = nextChainKey;
        } else {
          sessionState.chainKeyReceiving = nextChainKey;
        }

        sessionState.messageNumbers = {
          ...(sessionState.messageNumbers || {}),
          [senderKey]: targetMessageNumber,
        };

        storeSessionState(conversationId, sessionState);

        return { messageKey, plaintext, chainName };
      } catch (decryptError) {
        console.warn("[E2E Decrypt] Chain attempt failed", {
          conversationId,
          senderMessageNumber,
          chainName,
          errorName: decryptError?.name,
          errorMessage: decryptError?.message,
        });
        if (chainName === attempts[attempts.length - 1]) {
          console.warn("[E2E Decrypt] Both chain attempts failed");
        }
      }
    }

    return null;
  } catch (error) {
    console.error("[E2E Decrypt] Error preparing message:", error);
    return null;
  }
};

/**
 * Prepare a media file for encryption using a stable per-media key.
 * The key is derived from the session root key and a media message number.
 * @param {string} conversationId
 * @returns {Promise<{ messageKey: string, messageNumber: number } | null>}
 */
export const prepareMediaForEncryption = async (conversationId) => {
  try {
    // Always sync canonical session before deriving media keys to avoid local/server drift.
    await loadSessionFromServer(conversationId);

    let sessionState = getSessionState(conversationId);
    if (!sessionState || !sessionState.isInitialized) {
      await loadSessionFromServer(conversationId);
      sessionState = getSessionState(conversationId);
    }

    if (!sessionState || !sessionState.isInitialized || !sessionState.rootKey) {
      console.warn("[E2E MediaEncrypt] No session found");
      return null;
    }

    const nextMediaNumber = Number(sessionState.mediaCounter || 0) + 1;
    sessionState.mediaCounter = nextMediaNumber;
    storeSessionState(conversationId, sessionState);

    const messageKey = await deriveContextKey(
      sessionState.rootKey,
      `media:${nextMediaNumber}`
    );

    return { messageKey, messageNumber: nextMediaNumber };
  } catch (error) {
    console.error("[E2E MediaEncrypt] Error preparing media:", error);
    return null;
  }
};

/**
 * Prepare a media file for decryption using the stable per-media key.
 * @param {string} conversationId
 * @param {number} messageNumber
 * @returns {Promise<{ messageKey: string } | null>}
 */
export const prepareMediaForDecryption = async (
  conversationId,
  messageNumber,
  options = {}
) => {
  try {
    if (options.forceRefresh) {
      await loadSessionFromServer(conversationId);
    } else {
      // Prefer canonical backend state for media decrypt to avoid stale local roots.
      await loadSessionFromServer(conversationId);
    }

    let sessionState = getSessionState(conversationId);
    if (!sessionState || !sessionState.isInitialized) {
      await loadSessionFromServer(conversationId);
      sessionState = getSessionState(conversationId);
    }

    if (!sessionState || !sessionState.isInitialized || !sessionState.rootKey) {
      console.warn("[E2E MediaDecrypt] No session found");
      return null;
    }

    const messageKey = await deriveContextKey(
      sessionState.rootKey,
      `media:${messageNumber}`
    );

    return { messageKey };
  } catch (error) {
    console.error("[E2E MediaDecrypt] Error preparing media:", error);
    return null;
  }
};

/**
 * Get key statistics for the current user
 */
export const getKeyStats = async () => {
  try {
    const response = await axiosInstance.get("/crypto/key-stats");
    if (response.data.success) {
      return response.data.data;
    }
  } catch (error) {
    console.error("[E2E KeyStats] Error:", error);
    return null;
  }
};

/**
 * Regenerate OTP keys when count is low
 */
export const regenerateOtpKeysIfNeeded = async () => {
  try {
    const stats = await getKeyStats();
    if (stats && stats.needsRefresh) {
      console.log("[E2E KeyRegen] Regenerating OTP keys...");
      const response = await axiosInstance.post("/crypto/regenerate-otp-keys", {
        count: 100,
      });
      if (response.data.success) {
        console.log("[E2E KeyRegen] OTP keys regenerated");
        return true;
      }
    }
  } catch (error) {
    console.error("[E2E KeyRegen] Error:", error);
  }
  return false;
};

/**
 * Reset session for a conversation (force new X3DH)
 * @param {string} conversationId
 */
export const resetSession = async (conversationId) => {
  try {
    console.log("[E2E Reset] Resetting session for conversation:", conversationId);
    const response = await axiosInstance.post(
      `/x3dh/reset-session/${conversationId}`
    );
    if (response.data.success) {
      console.log("[E2E Reset] Session reset on backend");
      toast.info("Session reset. Establish new session on next message.");
      return true;
    }
  } catch (error) {
    console.error("[E2E Reset] Error:", error);
    toast.error("Failed to reset session");
    return false;
  }
};

export default {
  initializeE2E,
  establishSessionWithUser,
  loadSessionFromServer,
  syncSessionStateToServer,
  prepareMessageForEncryption,
  prepareMessageForDecryption,
  prepareMediaForEncryption,
  prepareMediaForDecryption,
  getKeyStats,
  regenerateOtpKeysIfNeeded,
  resetSession,
};
