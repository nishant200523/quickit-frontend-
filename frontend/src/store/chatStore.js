import { create } from "zustand";
import { getSocket } from "../services/chat.service";
import axiosInstance from "../services/url.service";
import useLayoutStore from "./layoutStore";
import { toast } from "react-toastify";

export const useChatStore = create((set, get) => ({
  conversations: [], //list of all converstion

  currentConversation: null,
  messages: [],
  loading: false,
  error: null,
  onlineUsers: new Map(),
  typingUsers: new Map(),

  //socket event listeners setup
  initSocketListeners: () => {
    const socket = getSocket();
    if (!socket) return;

    //remove exiting listerners to prevent duplicate handlers
    socket.off("receive_message");
    socket.off("user_typing");
    socket.off("user_status");
    socket.off("message_send");
    socket.off("message_error");
    socket.off("message_deleted");
    socket.off("conversation_deleted");

    //listen for incoming messages
    socket.on("receive_message", (message) => {
      console.log('[SOCKET] Received message:', message);
      get().receiveMessage(message);
    });

    //confirm message dilivery
    socket.on("message_send", (message) => {
      set((state) => ({
        messages: state.messages.map((msg) =>
          msg._id === message._id ? { ...msg } : msg
        ),
      }));
    });

    //update msg status
    socket.on("message_status_update", ({ messageId, messageStatus }) => {
      set((state) => ({
        messages: state.messages.map((msg) =>
          msg._id === messageId ? { ...msg, messageStatus } : msg
        ),
      }));
    });

    //handle reaction on msg
    socket.on("reaction_update", ({ messageId, reactions }) => {
      set((state) => ({
        messages: state.messages.map((msg) =>
          msg._id === messageId ? { ...msg, reactions } : msg
        ),
      }));
    });

    //handle remove message from local state
    socket.on("message_deleted", ({ deletedMessageId, scope, deletedForEveryone, deletedAt }) => {
      set((state) => ({
        messages: state.messages
          .map((msg) => {
            if (msg._id !== deletedMessageId) return msg;

            if (scope === "everyone" || deletedForEveryone) {
              return {
                profileUpdate: null,
                ...msg,
                deletedForEveryone: true,
                deletedAt: deletedAt || msg.deletedAt || new Date().toISOString(),
                content: null,
                imageOrVideoUrl: null,
                mediaOriginalName: null,
                mediaMimeType: null,
                mediaSize: null,
                contentType: "text",
              };
            }

            return null;
          })
          .filter(Boolean),
        conversations: {
          ...(state.conversations || {}),
          data: (state.conversations?.data || []).map((conversation) => {
            if (conversation?.lastMessage?._id !== deletedMessageId) {
              return conversation;
            }

            if (scope === "everyone" || deletedForEveryone) {
              return {
                ...conversation,
                lastMessage: {
                  ...conversation.lastMessage,
                  deletedForEveryone: true,
                  deletedAt: deletedAt || conversation.lastMessage.deletedAt || new Date().toISOString(),
                  content: null,
                  imageOrVideoUrl: null,
                  mediaOriginalName: null,
                  mediaMimeType: null,
                  mediaSize: null,
                  contentType: "text",
                },
              };
            }

            return {
              ...conversation,
              lastMessage: {
                ...conversation.lastMessage,
                _localDeletedForMe: true,
              },
            };
          }),
        },
      }));
    });

    socket.on("conversation_deleted", ({ conversationId }) => {
      if (!conversationId) return;

      set((state) => {
        const nextConversationData = (state.conversations?.data || []).filter(
          (conversation) => conversation._id !== conversationId
        );

        const shouldClearMessages = state.currentConversation === conversationId;

        return {
          conversations: {
            ...(state.conversations || {}),
            data: nextConversationData,
          },
          currentConversation: shouldClearMessages ? null : state.currentConversation,
          messages: shouldClearMessages ? [] : state.messages,
        };
      });

      const selectedContact = useLayoutStore.getState().selectedContact;
      if (selectedContact?.conversation?._id === conversationId) {
        useLayoutStore.getState().setSelectedContact(null);
      }
    });

    //handle any message sending error
    socket.on("message_error", (error) => {
      console.error("message error", error);
    });

    //listner for typing users
    socket.on("user_typing", ({ userId, conversationId, isTyping }) => {
      set((state) => {
        const newTypingUsers = new Map(state.typingUsers);
        if (!newTypingUsers.has(conversationId)) {
          newTypingUsers.set(conversationId, new Set());
        }
        const typingSet = newTypingUsers.get(conversationId);
        if (isTyping) {
          typingSet.add(userId);
        } else {
          typingSet.delete(userId);
        }

        return {
          typingUsers: newTypingUsers,
        };
      });
    });

    // TRACK user online /offline status
    socket.on("user_status", ({ userId, isOnline, lastSeen }) => {
      set((state) => {
        const newOnlineUser = new Map(state.onlineUsers);
        newOnlineUser.set(userId, { isOnline, lastSeen });
        return { onlineUsers: newOnlineUser };
      });
    });

    // handle user profile updates (username / profile picture)
    socket.off("user_profile_updated");
    socket.on("user_profile_updated", ({ userId, username, profilePicture }) => {
      set((state) => {
        // update conversations participants
        const nextConversations = (state.conversations?.data || []).map((conv) => {
          const participants = conv.participants.map((p) =>
            p._id === userId ? { ...p, username, profilePicture } : p
          );
          const lastMessage = conv.lastMessage
            ? {
                ...conv.lastMessage,
                sender: conv.lastMessage.sender?._id === userId ? { ...conv.lastMessage.sender, username, profilePicture } : conv.lastMessage.sender,
                receiver: conv.lastMessage.receiver?._id === userId ? { ...conv.lastMessage.receiver, username, profilePicture } : conv.lastMessage.receiver,
              }
            : conv.lastMessage;

          return { ...conv, participants, lastMessage };
        });

        // update messages in current view
        const nextMessages = state.messages.map((msg) => {
          let nextMsg = { ...msg };
          if (msg.sender?._id === userId) {
            nextMsg.sender = { ...nextMsg.sender, username, profilePicture };
          }
          if (msg.receiver?._id === userId) {
            nextMsg.receiver = { ...nextMsg.receiver, username, profilePicture };
          }
          return nextMsg;
        });

        return { conversations: { ...(state.conversations || {}), data: nextConversations }, messages: nextMessages };
      });
      try {
        const currentUserId = get().currentUser?._id;
        if (String(userId) !== String(currentUserId)) {
          toast.info(`${username || "A user"} updated their profile`);
          // set in-app banner state
          set({ profileUpdate: { userId, username, profilePicture, ts: Date.now() } });
          setTimeout(() => {
            set({ profileUpdate: null });
          }, 5000);
        }
      } catch (e) {
        // ignore
      }
    });

    // emit satatus check for all users in conversation list
    const { conversations } = get();
    if (conversations?.data?.length > 0) {
      conversations.data?.forEach((conv) => {
        const otherUser = conv.participants.find(
          (p) => p._id !== get().currentUser._id
        );

        if (otherUser._id) {
          socket.emit("get_user_status", otherUser._id, (status) => {
            set((state) => {
              const newOnlineUser = new Map(state.onlineUsers);
              newOnlineUser.set(state.userId, {
                isOnline: state.isOnline,
                lastSeen: state.lastSeen,
              });

              return {
                onlineUsers: newOnlineUser,
              };
            });
          });
        }
      });
    }
  },

  setCurrentUser: (user) => set({ currentUser: user }),

  fetchConversations: async () => {
    set({ loading: true, error: null });
    try {
      const { data } = await axiosInstance.get("/chats/conversations");
      set({ conversations: data, loading: false });

      get().initSocketListeners();

      return data;
    } catch (error) {
      set({
        error: error?.response?.data?.message || error?.message,
        loading: false,
      });
      return null;
    }
  },

  //fetch message for a conversation
  fetchMessages: async (conversationId) => {
    if (!conversationId) return;

    set({ loading: true, error: null });
    try {
      const { data } = await axiosInstance.get(
        `/chats/conversations/${conversationId}/messages`
      );
      let messageArray = data.data || data || [];

      // Attempt to decrypt encrypted messages if E2E session exists
      try {
        const { default: e2eService } = await import("../services/e2e.service");
        const currentUserId = get().currentUser?._id;

        console.log("[CHAT] Fetching messages for decrypt", {
          conversationId,
          currentUserId: currentUserId || null,
          messageCount: messageArray.length,
        });

        await e2eService.loadSessionFromServer(conversationId);

        for (let i = 0; i < messageArray.length; i++) {
          const msg = messageArray[i];
          if (
            msg.encryptedContent &&
            msg.encryptedContent.isEncrypted &&
            !msg.imageOrVideoUrl
          ) {
            try {
              console.log("[CHAT] Decrypting fetched message", {
                messageId: msg._id,
                conversationId,
                senderId: msg.sender?._id || null,
                messageNumber: msg.encryptedContent.messageNumber,
                currentUserId: currentUserId || null,
              });

              const prep = await e2eService.prepareMessageForDecryption(
                conversationId,
                msg.encryptedContent.messageNumber,
                {
                  senderId: msg.sender?._id,
                  useSendingChain:
                    currentUserId && msg.sender?._id
                      ? String(currentUserId) === String(msg.sender._id)
                      : false,
                  ciphertext: msg.encryptedContent.ciphertext,
                  nonce: msg.encryptedContent.nonce,
                }
              );
              if (prep && prep.plaintext) {
                msg.content = prep.plaintext;
                msg._isDecrypted = true;
              } else {
                msg._isDecrypted = false;
              }
            } catch (err) {
              console.error("Failed to decrypt message", msg._id, err);
              msg._isDecrypted = false;
            }
          }
        }
      } catch (err) {
        console.warn("E2E decrypt skipped: ", err);
      }

      set({
        messages: messageArray,
        currentConversation: conversationId,
        loading: false,
      });

      const { markMessageAsRead } = get();
      markMessageAsRead();

      return messageArray;
    } catch (error) {
      set({
        error: error?.response?.data?.message || error?.message,
        loading: false,
      });
      return [];
    }
  },

  //send message in real time
  sendMessage: async (formData) => {
    const senderId = formData.get("senderId");
    const receiverId = formData.get("receiverId");
    const media = formData.get("media");
    const content = formData.get("content");
    const messageStatus = formData.get("messageStatus");

    const { conversations, currentConversation } = get();
    let conversationId = currentConversation; // Use existing if available
    
    if (!conversationId && conversations?.data?.length > 0) {
      const conversation = conversations.data.find(
        (conv) =>
          conv.participants.some((p) => p._id === senderId) &&
          conv.participants.some((p) => p._id === receiverId)
      );
      if (conversation) {
        conversationId = conversation._id;
        set({ currentConversation: conversationId });
      }
    }

    const tempId = `temp-${Date.now()}`;

    const optimisticMessage = {
      _id: tempId,
      sender: { _id: senderId },
      receiver: { _id: receiverId },
      conversation: conversationId,
      imageOrVideoUrl:
        media && typeof media !== "string" ? URL.createObjectURL(media) : null,
      content: content,
      contentType: media
        ? media.type.startsWith("image")
          ? "image"
          : "video"
        : "text",
      createAt: new Date().toISOString(),
      messageStatus,
    };

    set((state) => ({
      messages: [...state.messages, optimisticMessage],
    }));

    try {
      const { data } = await axiosInstance.post(
        "/chats/send-message",
        formData,
        { headers: { "Content-Type": "multipart/form-data" } }
      );

      const messageData = data.data || data;
      //replace optimistic messagegev
      set((state) => ({
        messages: state.messages.map((msg) =>
          msg._id === tempId ? messageData : msg
        ),
      }));
    } catch (error) {
      console.error("Error sending message ", error);
      set((state) => ({
        messages: state.messages.map((msg) =>
          msg._id === tempId ? { ...msg, messageStatus: "failed" } : msg
        ),
        error: error?.response?.data?.message || error?.message,
      }));
      throw error;
    }
  },

  receiveMessage: (message) => {
    if (!message) return;

    const { currentConversation, currentUser, messages } = get();

    const messageExits = messages.some((msg) => msg._id === message._id);
    if (messageExits) return;

    // Always add the message to the store
    (async () => {
      let msgToAdd = message;
      try {
        const { default: e2eService } = await import("../services/e2e.service");
        if (
          message.encryptedContent &&
          message.encryptedContent.isEncrypted &&
          !message.imageOrVideoUrl
        ) {
          console.log("[CHAT] Decrypting incoming socket message", {
            messageId: message._id,
            conversationId: message.conversation,
            senderId: message.sender?._id || null,
            messageNumber: message.encryptedContent.messageNumber,
            currentUserId: currentUser?._id || null,
          });

          await e2eService.loadSessionFromServer(message.conversation);
          const prep = await e2eService.prepareMessageForDecryption(message.conversation, message.encryptedContent.messageNumber, {
            senderId: message.sender?._id,
            useSendingChain:
              currentUser?._id && message.sender?._id
                ? String(currentUser._id) === String(message.sender._id)
                : false,
            ciphertext: message.encryptedContent.ciphertext,
            nonce: message.encryptedContent.nonce,
          });
          if (prep && prep.plaintext) {
            msgToAdd.content = prep.plaintext;
            msgToAdd._isDecrypted = true;
          } else {
            msgToAdd._isDecrypted = false;
          }
        }
      } catch (err) {
        console.error('Failed to decrypt incoming message', err);
      }

      set((state) => ({
        messages: [...state.messages, msgToAdd],
      }));
    })();

    // Only mark as read if viewing the conversation and user is the receiver
    if (
      message.conversation === currentConversation &&
      message.receiver?._id === currentUser?._id
    ) {
      get().markMessageAsRead();
    }

    // update conversation preview and unread count
    set((state) => {
      const updateConversations = state.conversations?.data?.map((conv) => {
        if (conv._id === message.conversation) {
          return {
            ...conv,
            lastMessage: message,
            unreadCount:
              message?.receiver?._id === currentUser?._id
                ? (conv.unreadCount || 0) + 1
                : conv.unreadCount || 0,
          };
        }
        return conv;
      });
      return {
        conversations: {
          ...state.conversations,
          data: updateConversations,
        },
      };
    });
  },

  //mark as read
  markMessageAsRead: async () => {
    const { messages, currentUser } = get();

    if (!messages.length || !currentUser) return;
    const unreadIds = messages
      .filter(
        (msg) =>
          msg.messageStatus !== "read" && msg.receiver?._id === currentUser?._id
      )
      .map((msg) => msg._id)
      .filter(Boolean);
    if (unreadIds.length === 0) return;

    try {
      const { data } = await axiosInstance.put("/chats/messages/read", {
        messageIds: unreadIds,
      });

      console.log("message mark as read ", data);
      set((state) => ({
        messages: state.messages.map((msg) =>
          unreadIds.includes(msg._id) ? { ...msg, messageStatus: "read" } : msg
        ),
      }));

      const socket = getSocket();

      if (socket) {
        socket.emit("message_read", {
          messageIds: unreadIds,
          senderId: messages[0]?.sender?._id,
        });
      }
    } catch (error) {
      console.error("faild to mark message as read ", error);
    }
  },

  deleteMessage: async (messageId, scope = "everyone") => {
    try {
      await axiosInstance.delete(`/chats/messages/${messageId}`, {
        params: { scope },
      });

      set((state) => ({
        messages: state.messages
          ?.map((msg) => {
            if (msg?._id !== messageId) return msg;

            if (scope === "everyone") {
              return {
                ...msg,
                deletedForEveryone: true,
                deletedAt: new Date().toISOString(),
                content: null,
                imageOrVideoUrl: null,
                mediaOriginalName: null,
                mediaMimeType: null,
                mediaSize: null,
                contentType: "text",
              };
            }

            return null;
          })
          .filter(Boolean),
        conversations: {
          ...(state.conversations || {}),
          data: (state.conversations?.data || []).map((conversation) => {
            if (conversation?.lastMessage?._id !== messageId) {
              return conversation;
            }

            if (scope === "everyone") {
              return {
                ...conversation,
                lastMessage: {
                  ...conversation.lastMessage,
                  deletedForEveryone: true,
                  deletedAt: new Date().toISOString(),
                  content: null,
                  imageOrVideoUrl: null,
                  mediaOriginalName: null,
                  mediaMimeType: null,
                  mediaSize: null,
                  contentType: "text",
                },
              };
            }

            return {
              ...conversation,
              lastMessage: {
                ...conversation.lastMessage,
                _localDeletedForMe: true,
              },
            };
          }),
        },
      }));
      return true;
    } catch (error) {
      console.log("error deleting message", error);
      set({ error: error.response?.data?.message || error.message });
      return false;
    }
  },

  deleteConversation: async (conversationId) => {
    if (!conversationId) return false;

    const removeConversationLocally = () => {
      set((state) => ({
        conversations: {
          ...(state.conversations || {}),
          data: (state.conversations?.data || []).filter(
            (conversation) => conversation._id !== conversationId
          ),
        },
        currentConversation:
          state.currentConversation === conversationId
            ? null
            : state.currentConversation,
        messages:
          state.currentConversation === conversationId ? [] : state.messages,
      }));

      const selectedContact = useLayoutStore.getState().selectedContact;
      if (selectedContact?.conversation?._id === conversationId) {
        useLayoutStore.getState().setSelectedContact(null);
      }
    };

    try {
      await axiosInstance.delete(`/chats/conversations/${conversationId}`);

      removeConversationLocally();

      return true;
    } catch (error) {
      if (error?.response?.status === 404) {
        // Idempotent delete: treat already-deleted conversations as success.
        removeConversationLocally();
        return true;
      }

      console.log("error deleting conversation", error);
      set({ error: error.response?.data?.message || error.message });
      return false;
    }
  },

  // add / change reaction
  addReaction: async (messageId, emoji) => {
    const socket = getSocket();

    const { currentUser } = get();
    if (socket && currentUser) {
      socket.emit("add_reaction", {
        messageId,
        emoji,
        reactionUserId: currentUser?._id,
      });
    }
  },

  startTyping: (receiverId) => {
    const { currentConversation } = get();
    const socket = getSocket();
    if (socket && currentConversation && receiverId) {
      socket.emit("typing_start", {
        conversationId: currentConversation,
        receiverId,
      });
    }
  },

  stopTyping: (receiverId) => {
    const { currentConversation } = get();
    const socket = getSocket();
    if (socket && currentConversation && receiverId) {
      socket.emit("typing_stop", {
        conversationId: currentConversation,
        receiverId,
      });
    }
  },

  isUserTyping: (userId) => {
    const { typingUsers, currentConversation } = get();
    if (
      !currentConversation ||
      !typingUsers.has(currentConversation) ||
      !userId
    ) {
      return false;
    }
    return typingUsers.get(currentConversation).has(userId);
  },

  isUserOnline: (userId) => {
    if (!userId) return null;
    const { onlineUsers } = get();
    return onlineUsers.get(userId)?.isOnline || false;
  },

  getUserLastSeen: (userId) => {
    if (!userId) return null;
    const { onlineUsers } = get();
    return onlineUsers.get(userId)?.lastSeen || null;
  },

  cleanup: () => {
    set({
      conversations: [],
      currentConversation: null,
      messages: [],
      onlineUsers: new Map(),
      typingUsers: new Map(),
    });
  },
}));
