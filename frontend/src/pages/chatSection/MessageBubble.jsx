import React, { useEffect, useState } from "react";
import { format } from "date-fns";
import { TbChecks } from "react-icons/tb";
import { FaDownload, FaLock, FaTrash, FaEllipsisV } from "react-icons/fa";
import { BsReply, BsEmojiSmile } from "react-icons/bs";
import { motion, AnimatePresence } from "framer-motion";
import useThemeStore from "../../store/themeStore";

const DELETE_FOR_EVERYONE_WINDOW_MS = 15 * 60 * 1000;

const MessageBubble = ({
  message,
  theme,
  currentUser,
  onReact,
  onReply,
  onDeleteMessage,
}) => {
  const [showActions, setShowActions] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showDeleteMenu, setShowDeleteMenu] = useState(false);
  const [menuNow, setMenuNow] = useState(Date.now());
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [decryptedMediaUrl, setDecryptedMediaUrl] = useState(null);
  const [isDecryptingMedia, setIsDecryptingMedia] = useState(false);
  const [mediaError, setMediaError] = useState("");
  useEffect(() => {
    return () => {
      if (decryptedMediaUrl) {
        URL.revokeObjectURL(decryptedMediaUrl);
      }
    };
  }, [decryptedMediaUrl]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const coarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches;
    setIsTouchDevice(Boolean(coarsePointer || navigator.maxTouchPoints > 0));
  }, []);

  const isEncryptedMessage = Boolean(message?.encryptedContent?.isEncrypted);
  const isMyMessage = message?.sender?._id === currentUser?._id || message?.senderId === currentUser?._id;
  const isReceiver = message?.receiver?._id === currentUser?._id || message?.receiverId === currentUser?._id;
  const isDeletedForEveryone = Boolean(message?.deletedForEveryone);
  const time = message?.createdAt ? format(new Date(message.createdAt), "HH:mm") : "";
  const isEncryptedMedia = Boolean(isEncryptedMessage && message?.imageOrVideoUrl);
  const mediaLabel = message?.mediaOriginalName || (message?.contentType === "image" ? "image" : "video");
  const deleteWindowRemainingMs = message?.createdAt
    ? Math.max(0, DELETE_FOR_EVERYONE_WINDOW_MS - (menuNow - new Date(message.createdAt).getTime()))
    : 0;
  const canDeleteForEveryone = isMyMessage && !isDeletedForEveryone && deleteWindowRemainingMs > 0;
  const deleteCountdownLabel = deleteWindowRemainingMs < 60000 ? "<1m" : `${Math.ceil(deleteWindowRemainingMs / 60000)}m`;

  const quickReactions = ["❤️", "👍", "😂", "😮", "😢", "🙏"];

  const handleReaction = (emoji) => {
    if (onReact) {
      onReact(message?._id || message?.tempId, emoji);
    }
    setShowReactions(false);
  };

  const handleReply = () => {
    if (onReply) {
      onReply(message);
    }
    setShowActions(false);
  };

  const handleDeleteForMe = async () => {
    setShowDeleteMenu(false);
    if (onDeleteMessage) {
      await onDeleteMessage(message?._id, "me");
    }
  };

  const handleDeleteForEveryone = async () => {
    setShowDeleteMenu(false);
    if (onDeleteMessage) {
      await onDeleteMessage(message?._id, "everyone");
    }
  };

  const decryptMedia = async () => {
    if (decryptedMediaUrl) return decryptedMediaUrl;

    setIsDecryptingMedia(true);
    setMediaError("");

    try {
      const { default: e2eService } = await import("../../services/e2e.service");
      const { default: cryptoService } = await import("../../services/crypto.service");

      const encryptedCandidates = [];

      if (message.encryptedContent?.ciphertext) {
        encryptedCandidates.push(() =>
          cryptoService.hexToUint8Array(message.encryptedContent.ciphertext)
        );
      }

      if (message.imageOrVideoUrl) {
        encryptedCandidates.push(async () => {
          const response = await fetch(message.imageOrVideoUrl);
          return new Uint8Array(await response.arrayBuffer());
        });
      }

      if (encryptedCandidates.length === 0) {
        throw new Error("No encrypted media source found");
      }

      const conversationId =
        typeof message.conversation === "string"
          ? message.conversation
          : message.conversation?._id || String(message.conversation || "");

      if (!conversationId) {
        throw new Error("Missing conversation id for media decryption");
      }

      if (!message.encryptedContent?.nonce) {
        throw new Error("Missing encrypted nonce");
      }

      const mediaMessageNumber = Number(message.encryptedContent.messageNumber);
      if (!Number.isFinite(mediaMessageNumber) || mediaMessageNumber <= 0) {
        throw new Error("Missing or invalid media message number");
      }

      const prep = await e2eService.prepareMediaForDecryption(
        conversationId,
        mediaMessageNumber
      );

      if (!prep?.messageKey) {
        throw new Error("No session key available to decrypt media");
      }

      let plaintextBuffer = null;
      let lastDecryptError = null;

      for (const getEncryptedBytes of encryptedCandidates) {
        try {
          const encryptedBytes = await getEncryptedBytes();
          plaintextBuffer = await cryptoService.decryptArrayBuffer(
            encryptedBytes,
            message.encryptedContent.nonce,
            prep.messageKey,
            { silent: true }
          );
          lastDecryptError = null;
          break;
        } catch (decryptError) {
          lastDecryptError = decryptError;
        }
      }

      if (!plaintextBuffer && lastDecryptError) {
        // Recover from stale local session state by reloading keys and retrying once.
        await e2eService.loadSessionFromServer(conversationId);
        const refreshedPrep = await e2eService.prepareMediaForDecryption(
          conversationId,
          mediaMessageNumber,
          { forceRefresh: true }
        );

        if (refreshedPrep?.messageKey) {
          for (const getEncryptedBytes of encryptedCandidates) {
            try {
              const encryptedBytes = await getEncryptedBytes();
              plaintextBuffer = await cryptoService.decryptArrayBuffer(
                encryptedBytes,
                message.encryptedContent.nonce,
                refreshedPrep.messageKey,
                { silent: true }
              );
              lastDecryptError = null;
              break;
            } catch (decryptError) {
              lastDecryptError = decryptError;
            }
          }
        }
      }

      if (!plaintextBuffer) {
        throw lastDecryptError || new Error("Failed to decrypt media from all sources");
      }

      const blob = new Blob([plaintextBuffer], {
        type: message.mediaMimeType || "application/octet-stream",
      });
      const url = URL.createObjectURL(blob);
      setDecryptedMediaUrl(url);
      return url;
    } catch (error) {
      console.error("Failed to decrypt media", error);
      setMediaError("Unable to decrypt this file right now.");
      return null;
    } finally {
      setIsDecryptingMedia(false);
    }
  };

  const handleDownloadDecrypted = async () => {
    const url = await decryptMedia();
    if (!url) return;

    const link = document.createElement("a");
    link.href = url;
    link.download = mediaLabel || `media-${message._id}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const { accentColor } = useThemeStore();

  useEffect(() => {
    if (!showDeleteMenu || !isMyMessage) return undefined;

    setMenuNow(Date.now());

    const intervalId = setInterval(() => {
      setMenuNow(Date.now());
    }, 30000);

    return () => clearInterval(intervalId);
  }, [showDeleteMenu, isMyMessage]);

  if (!message) return null;

  // Get reaction counts
  const reactionCounts = {};
  if (message.reactions && message.reactions.length > 0) {
    message.reactions.forEach(r => {
      reactionCounts[r.emoji] = (reactionCounts[r.emoji] || 0) + 1;
    });
  }

  return (
    <div
      className={`flex mb-4 group relative ${
        isMyMessage ? "justify-end" : "justify-start"
      }`}
      onClick={() => {
        if (isTouchDevice) {
          setShowActions((prev) => !prev);
          setShowReactions(false);
          setShowDeleteMenu(false);
        }
      }}
      onMouseEnter={() => setShowActions(true)}
      onMouseLeave={() => {
        setShowActions(false);
        setShowReactions(false);
        setShowDeleteMenu(false);
      }}
    >
      <div className="relative max-w-[70%]">
        {/* Reply Preview */}
        {message.replyTo && !isDeletedForEveryone && (
          <div
            className={`mb-1 px-3 py-1 rounded-t-lg text-xs border-l-4 ${
              isMyMessage
                ? "text-white"
                : theme === "dark"
                ? "bg-gray-600 text-white"
                : "bg-gray-100 text-gray-800"
            }`}
            style={isMyMessage ? { backgroundColor: accentColor, borderLeftColor: accentColor } : {}}
          >
            <div className="font-semibold opacity-90">
              {message.replyTo.sender?.username || "User"}
            </div>
            <div className="opacity-75 truncate">
              {message.replyTo.content || "Media"}
            </div>
          </div>
        )}

        {/* Message Content */}
        <div
          className={`px-4 py-2 rounded-lg shadow-md relative ${
            message.replyTo ? "rounded-tl-none" : ""
          } ${
            isDeletedForEveryone
              ? "bg-gray-600 text-gray-100 rounded-bl-none"
              : !isMyMessage && theme === "dark"
              ? "bg-gray-700 text-white rounded-bl-none"
              : !isMyMessage
              ? "bg-white text-gray-800 rounded-bl-none"
              : "rounded-br-none"
          }`}
          style={isMyMessage && !isDeletedForEveryone ? { backgroundColor: accentColor, color: "white" } : {}}
        >
          {isDeletedForEveryone ? (
            <p className="mb-4 text-sm italic whitespace-pre-wrap leading-relaxed opacity-90">
              This message was deleted
            </p>
          ) : (
            <>
              {/* Image/Video */}
              {message.imageOrVideoUrl && !isEncryptedMedia && (
                <div className="mb-2">
                  {message.contentType === "image" ? (
                    <img 
                      src={message.imageOrVideoUrl} 
                      alt="shared" 
                      className="rounded max-w-full max-h-64 object-cover"
                    />
                  ) : (
                    <video 
                      src={message.imageOrVideoUrl} 
                      controls 
                      className="rounded max-w-full max-h-64"
                    />
                  )}
                </div>
              )}

              {isEncryptedMedia && (
                <div className="mb-2 rounded-md border border-dashed border-current/30 p-3">
                  <div className="flex items-center gap-2 text-xs opacity-90 mb-2">
                    <FaLock className="w-3 h-3" />
                    <span>Encrypted media</span>
                    <span className="opacity-70">{mediaLabel}</span>
                  </div>

                  {mediaError && (
                    <p className="text-xs mb-2 text-red-300">{mediaError}</p>
                  )}

                  {!decryptedMediaUrl && (
                    <div className="flex gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={decryptMedia}
                        disabled={isDecryptingMedia}
                        className="px-3 py-1 text-xs rounded-full bg-black/20 hover:bg-black/30 transition-colors disabled:opacity-60"
                      >
                        {isDecryptingMedia ? "Decrypting..." : "Decrypt media preview"}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadDecrypted}
                        disabled={isDecryptingMedia}
                        className="px-3 py-1 text-xs rounded-full bg-black/20 hover:bg-black/30 transition-colors disabled:opacity-60 inline-flex items-center gap-1"
                      >
                        <FaDownload className="w-3 h-3" />
                        Download decrypted
                      </button>
                    </div>
                  )}

                  {!decryptedMediaUrl && !isDecryptingMedia && (
                    <p className="mt-2 text-[11px] opacity-70">
                      Encrypted media cannot be previewed until you decrypt it locally.
                    </p>
                  )}

                  {decryptedMediaUrl && message.contentType === "image" && (
                    <img
                      src={decryptedMediaUrl}
                      alt={mediaLabel}
                      className="rounded max-w-full max-h-64 object-cover"
                    />
                  )}

                  {decryptedMediaUrl && message.contentType === "video" && (
                    <video
                      src={decryptedMediaUrl}
                      controls
                      className="rounded max-w-full max-h-64"
                    />
                  )}
                </div>
              )}

              {/* Text Content */}
              {message.content && (
                <p className="mb-4 text-sm whitespace-pre-wrap leading-relaxed">
                  {message.content || message.text}
                </p>
              )}
            </>
          )}
          
          {/* Time & Status */}
          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] leading-none">
            <span className={`text-[10px] ${isMyMessage ? "text-white" : "text-gray-400"}`} style={isMyMessage ? { opacity: 0.92 } : {}}>
              {time}
            </span>
            {isEncryptedMessage && (
              <FaLock
                className={`h-3.5 w-3.5 shrink-0 ${isMyMessage ? "text-white" : theme === "dark" ? "text-yellow-300" : "text-yellow-600"}`}
                title="End-to-end encrypted"
              />
            )}
            {isMyMessage && (
              <TbChecks className={`h-3.5 w-3.5 shrink-0 ${message.messageStatus === "read" ? "text-blue-200" : "text-yellow-100"}`} />
            )}
          </div>
        </div>

        {/* Reactions Display */}
        {!isDeletedForEveryone && Object.keys(reactionCounts).length > 0 && (
          <div className={`flex gap-1 mt-1 flex-wrap ${isMyMessage ? "justify-end" : "justify-start"}`}>
            {Object.entries(reactionCounts).map(([emoji, count]) => (
              <span 
                key={emoji}
                className={`text-xs px-2 py-0.5 rounded-full ${
                  theme === "dark" ? "bg-gray-600" : "bg-gray-200"
                }`}
              >
                {emoji} {count > 1 && count}
              </span>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        {(showActions || isTouchDevice) && (
          <div
            className={`absolute z-30 flex max-w-[calc(100vw-2rem)] flex-wrap gap-1 px-2 ${
              isTouchDevice
                ? "top-full left-0 mt-2"
                : isMyMessage
                  ? "right-full mr-2 top-0"
                  : "left-full ml-2 top-0"
            }`}
          >
            <button
              onClick={() => setShowReactions(!showReactions)}
              aria-label="React to message"
              className={`p-1.5 rounded-full ${
                theme === "dark" ? "bg-gray-600 hover:bg-gray-500" : "bg-gray-200 hover:bg-gray-300"
              }`}
              title="React"
            >
              <BsEmojiSmile className="w-4 h-4" />
            </button>
            <button
              onClick={handleReply}
              aria-label="Reply to message"
              className={`p-1.5 rounded-full ${
                theme === "dark" ? "bg-gray-600 hover:bg-gray-500" : "bg-gray-200 hover:bg-gray-300"
              }`}
              title="Reply"
            >
              <BsReply className="w-4 h-4" />
            </button>
            {(isMyMessage || isReceiver) && (
              <div className="relative">
                <button
                  onClick={() => setShowDeleteMenu((prev) => !prev)}
                  aria-label="Delete message"
                  className={`p-1.5 rounded-full ${
                    theme === "dark" ? "bg-gray-600 hover:bg-gray-500" : "bg-gray-200 hover:bg-gray-300"
                  }`}
                  title="Delete"
                >
                  <FaTrash className="w-4 h-4" />
                </button>

                <AnimatePresence>
                {showDeleteMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -6, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className={`absolute z-20 top-full mt-2 w-56 max-w-[calc(100vw-2rem)] overflow-hidden rounded-md border shadow-lg ${
                      isMyMessage ? "right-0" : "left-0"
                    } ${theme === "dark" ? "bg-gray-800 border-gray-700" : "bg-white border-gray-200"}`}
                  >
                    <button
                      onClick={handleDeleteForMe}
                      className={`block w-full text-left whitespace-nowrap px-3 py-2 text-xs ${theme === "dark" ? "hover:bg-gray-700 text-gray-100" : "hover:bg-gray-100 text-gray-700"}`}
                    >
                      Delete for me
                    </button>
                    {isMyMessage && (
                      canDeleteForEveryone ? (
                        <button
                          onClick={handleDeleteForEveryone}
                          className={`block w-full text-left whitespace-nowrap px-3 py-2 text-xs ${theme === "dark" ? "hover:bg-gray-700 text-red-300" : "hover:bg-gray-100 text-red-600"}`}
                        >
                          Delete for everyone ({deleteCountdownLabel})
                        </button>
                      ) : (
                        <div className={`whitespace-nowrap px-3 py-2 text-xs ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}>
                          Delete for everyone expired
                        </div>
                      )
                    )}
                  </motion.div>
                )}
                </AnimatePresence>
              </div>
            )}
          </div>
        )}

        {/* Reaction Picker */}
        {showReactions && (
          <div className={`absolute ${isMyMessage ? "left-0 -translate-x-full" : "right-0 translate-x-full"} top-8 flex gap-1 p-2 rounded-lg shadow-lg ${
            theme === "dark" ? "bg-gray-700" : "bg-white"
          }`}>
            {quickReactions.map(emoji => (
              <button
                key={emoji}
                onClick={() => handleReaction(emoji)}
                className="text-2xl hover:scale-125 transition-transform"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default MessageBubble;