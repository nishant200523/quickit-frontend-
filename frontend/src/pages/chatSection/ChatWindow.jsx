import React, {
  useEffect,
  useRef,
  useState,
} from "react";
import useThemeStore from "../../store/themeStore";
import useUserStore from "../../store/useUserStore";
import { useChatStore } from "../../store/chatStore";
import useLayoutStore from "../../store/layoutStore";
import { isToday, isYesterday, format } from "date-fns";
import whatsappImage from "../../images/whatsapp_image.png";
import { FaArrowLeft, FaEllipsisV, FaLock, FaVideo, FaPaperPlane, FaSmile, FaMicrophone, FaPlus, FaTimes, FaImage, FaPaperclip } from "react-icons/fa";
//import * as Yup from "yup";
import MessageBubble from "./MessageBubble";
import EmojiPicker from "emoji-picker-react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "react-toastify";
import { enhanceVoiceText, transcribeVoiceBlob } from "../../services/voice.service";
import e2eService, { initializeE2E } from "../../services/e2e.service";
import cryptoService from "../../services/crypto.service";

const isValidate = (date) => {
  return date instanceof Date && !isNaN(date);
};
//const ChatWindow = (selectedContact, setSelectedContact) => {
const ChatWindow = ({ selectedContact, setSelectedContact }) => {
  const [message, setMessage] = useState("");
  const [showEmojiPicker, setEmojiPicker] = useState(false);
  const [showFileMenu, setShowFileMenu] = useState(false);
  const [filePreview, setFilePreview] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [encryptSelectedMedia, setEncryptSelectedMedia] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [transcriptText, setTranscriptText] = useState("");
  const [rephrasedText, setRephrasedText] = useState("");
  const [typedOriginalText, setTypedOriginalText] = useState("");
  const [typedRephrasedText, setTypedRephrasedText] = useState("");
  const [showTypedRephrasePanel, setShowTypedRephrasePanel] = useState(false);
  const [enhanceStyle, setEnhanceStyle] = useState("professional");
  const [audioLevel, setAudioLevel] = useState(0);
  const [showConversationMenu, setShowConversationMenu] = useState(false);
  const typingTimoutRef = useRef(null);
  const messageEndRef = useRef(null);
  const emojiPickerRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioMeterRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const animationFrameRef = useRef(null);

  const { theme, accentColor } = useThemeStore();
  const { user } = useUserStore();

  const {
    messages,
    loading,
    sendMessage,
    receiveMessage,
    fetchMessages,
    fetchConversations,
    conversations,
    isUserTyping,
    startTyping,
    stopTyping,
    getUserLastSeen,
    isUserOnline,
    deleteMessage,
    deleteConversation,
    addReaction,
    cleanup,
  } = useChatStore();

  const { setActiveTab } = useLayoutStore();

  // get online status and last seen
  const online = isUserOnline(selectedContact?._id);
  const lastSeen = getUserLastSeen(selectedContact?._id);
  const isTyping = isUserTyping(selectedContact?._id);
  const canSendMessage = Boolean((message.trim() || selectedFile) && !isEnhancing && !isTranscribing);
  const canRephraseTypedText = Boolean(message.trim() && !selectedFile && !isEnhancing && !isTranscribing);



  useEffect(() => {
    if (!selectedContact?._id) {
      setCurrentConversationId(null);
      return;
    }

    // Find existing conversation with this contact
    const conversation = conversations?.data?.find((conv) =>
      conv.participants.some((participants) => participants._id === selectedContact?._id)
    );

    if (conversation?._id) {
      // Only fetch messages if conversation changed to avoid redundant reloads
      if (conversation._id !== currentConversationId) {
        setCurrentConversationId(conversation._id);
        fetchMessages(conversation._id);
      }
    } else {
      // No existing conversation - this is a new chat
      setCurrentConversationId(null);
      // Messages will be empty until first message is sent
    }
  }, [selectedContact, conversations, fetchMessages]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const scrollToBottom = () => {
    messageEndRef.current?.scrollIntoView({ behavior: "auto" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (message && selectedContact) {
      startTyping(selectedContact?._id);

      if (typingTimoutRef.current) {
        clearTimeout(typingTimoutRef.current);
      }

      typingTimoutRef.current = setTimeout(() => {
        stopTyping(selectedContact?._id);
      }, 2000);
    }
    return () => {
      if (typingTimoutRef.current) {
        clearTimeout(typingTimoutRef.current);
      }
    };
  }, [message, selectedContact, startTyping, stopTyping]);

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setSelectedFile(file);
      setShowFileMenu(false);
      if (file.type.startsWith("image/")) {
        setFilePreview(URL.createObjectURL(file));
      }
      setEncryptSelectedMedia(false);
    }
  };

  const stopAudioMeter = () => {
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setAudioLevel(0);
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    stopAudioMeter();
    setIsRecording(false);
  };

  const startAudioMeter = async (stream) => {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);

    audioContextRef.current = audioContext;
    analyserRef.current = analyser;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (!analyserRef.current) return;
      analyser.getByteFrequencyData(dataArray);
      const average = dataArray.reduce((sum, value) => sum + value, 0) / dataArray.length;
      setAudioLevel(Math.min(1, average / 100));
      animationFrameRef.current = requestAnimationFrame(tick);
    };

    tick();
  };

  const transcribeRecordedAudio = async (audioBlob) => {
    setIsTranscribing(true);
    try {
      const transcript = await transcribeVoiceBlob(audioBlob);
      if (!transcript) {
        toast.error("No speech was detected");
        return;
      }

      // Preserve original transcript separately and don't overwrite composer
      setTranscriptText(transcript);
      setRephrasedText("");
    } catch (error) {
      console.error(error);
      toast.error(error?.response?.data?.message || "Failed to transcribe audio");
    } finally {
      setIsTranscribing(false);
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error("Microphone recording is not supported in this browser");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      await startAudioMeter(stream);

      const preferredMimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";

      const recorder = new MediaRecorder(stream, { mimeType: preferredMimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: preferredMimeType });
        audioChunksRef.current = [];
        await transcribeRecordedAudio(audioBlob);
      };

      recorder.start();
      setIsRecording(true);
      toast.info("Recording started");
    } catch (error) {
      console.error(error);
      toast.error("Microphone permission is required to record audio");
      stopRecording();
    }
  };

  const handleMicClick = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }

    await startRecording();
  };

  const handleEnhance = async (style) => {
    if (!transcriptText.trim()) return;

    setEnhanceStyle(style);
    setIsEnhancing(true);
    try {
      const enhancedText = await enhanceVoiceText(transcriptText, style);
      // Keep original transcript intact, show enhanced text below and populate composer
      setRephrasedText(enhancedText);
      setMessage(enhancedText);
      toast.success("Text enhanced");
    } catch (error) {
      console.error(error);
      toast.error(error?.response?.data?.message || "Failed to enhance text");
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleRephraseTypedText = async (style) => {
    const sourceText = message.trim();
    if (!sourceText) return;

    setEnhanceStyle(style);
    setIsEnhancing(true);
    try {
      if (!typedOriginalText) {
        setTypedOriginalText(sourceText);
      }

      const enhancedText = await enhanceVoiceText(sourceText, style);
      setTypedRephrasedText(enhancedText);
      setMessage(enhancedText);
      toast.success("Text rephrased");
    } catch (error) {
      console.error(error);
      toast.error(error?.response?.data?.message || "Failed to rephrase text");
    } finally {
      setIsEnhancing(false);
    }
  };


  const onEmojiClick = (emojiObject) => {
    setMessage((prevMessage) => prevMessage + emojiObject.emoji);
    setEmojiPicker(false);
  };

  const handleSendMessage = async () => {
    if (!selectedContact) return;
    if (!message.trim() && !selectedFile) return;
    
    try {
      const formData = new FormData();
      formData.append("senderId", user?._id);
      formData.append("receiverId", selectedContact?._id);
      formData.append("messageStatus", online ? "delivered" : "send");

      // Attempt E2E encryption if session exists
      const convId = currentConversationId;

      const ensureSecureConversation = async () => {
        const sessionKey = convId || selectedContact?._id;
        await initializeE2E();
        let prepare = await e2eService.prepareMessageForEncryption("probe", sessionKey);

        if (prepare && prepare.messageKey) {
          return sessionKey;
        }

        const establishResult = await e2eService.establishSessionWithUser(
          selectedContact?._id,
          convId
        );

        if (!establishResult?.success) {
          throw new Error(establishResult?.error || "Failed to establish secure session");
        }

        const nextSessionKey = establishResult.conversationId || sessionKey;
        if (establishResult.conversationId && establishResult.conversationId !== currentConversationId) {
          setCurrentConversationId(establishResult.conversationId);
        }

        prepare = await e2eService.prepareMessageForEncryption("probe", nextSessionKey);
        if (!prepare || !prepare.messageKey) {
          throw new Error("Secure session could not be prepared after establishment");
        }

        return nextSessionKey;
      };

      const isEncryptingMedia = Boolean(selectedFile && encryptSelectedMedia);

      if (message.trim()) {
        // Prepare for encryption (returns { messageKey, myMessageNumber } or null)
        try {
          if (isEncryptingMedia) {
            // Avoid duplicate encrypted fields: media encryption owns ciphertext/nonce/messageNumber.
            formData.append("content", message.trim());
          } else {
            const sessionKey = await ensureSecureConversation();
            const prepare = await e2eService.prepareMessageForEncryption(message.trim(), sessionKey);
            if (prepare && prepare.messageKey) {
              const { messageKey, myMessageNumber } = prepare;
              const encrypted = await cryptoService.encryptMessage(message.trim(), messageKey);
              formData.append("encrypted", "true");
              formData.append("ciphertext", encrypted.ciphertext);
              formData.append("nonce", encrypted.nonce);
              formData.append("messageNumber", myMessageNumber);
            } else {
              formData.append("content", message.trim());
            }
          }
        } catch (err) {
          console.error("E2E encrypt error:", err);
          formData.append("content", message.trim());
        }
      }

      if (selectedFile) {
        formData.append("mediaOriginalName", selectedFile.name);
        formData.append("mediaMimeType", selectedFile.type || "application/octet-stream");
        formData.append("mediaSize", String(selectedFile.size || 0));

        if (encryptSelectedMedia) {
          // Encrypt media only when user explicitly toggles it on.
          try {
            const convIdForFile = await ensureSecureConversation();
            const prepareFile = await e2eService.prepareMediaForEncryption(convIdForFile);

            if (!prepareFile || !prepareFile.messageKey) {
              throw new Error("No secure session available for encrypted media");
            }

            const arrayBuffer = await selectedFile.arrayBuffer();
            const encrypted = await cryptoService.encryptArrayBuffer(arrayBuffer, prepareFile.messageKey);

            const blob = new Blob([encrypted.ciphertextBytes], { type: "application/octet-stream" });
            formData.append("media", blob, selectedFile.name + ".enc");
            formData.append("encrypted", "true");
            formData.append("ciphertext", encrypted.ciphertextHex);
            formData.append("nonce", encrypted.nonceHex);
            formData.append("messageNumber", prepareFile.messageNumber || 0);
          } catch (err) {
            console.error("File encryption failed:", err);
            toast.error("Failed to encrypt media. File was not sent.");
            return;
          }
        } else {
          formData.append("media", selectedFile, selectedFile.name);
        }
      }

      if (replyingTo) {
        formData.append("replyTo", replyingTo._id);
      }

      await sendMessage(formData);

      //clear state
      setMessage("");
      setFilePreview(null);
      setSelectedFile(null);
      setEncryptSelectedMedia(false);
      setShowFileMenu(false);
      setReplyingTo(null);
      setTranscriptText("");
      setRephrasedText("");
      setTypedOriginalText("");
      setTypedRephrasedText("");
      setShowTypedRephrasePanel(false);
      setEnhanceStyle("professional");
    } catch (error) {
      console.error("failed to send message", error);
    }
  };

  const renderDateSeparator = (date) => {
    if (!isValidate(date)) {
      return null;
    }
    let dateString;
    if (isToday(date)) {
      dateString = "Today";
    } else if (isYesterday(date)) {
      dateString = "Yesterday";
    } else {
      dateString = format(date, "EEEE,MMMM,d");
    }

    return (
      <div className="flex justify-center my-4">
        <span
          className={`px-4 py-2 rounded-full text-sm ${
            theme === "dark"
              ? "bg-gray-700 text-gray-300"
              : "bg-gray-200 text-gray-600"
          }`}
        >
          {dateString}
        </span>
      </div>
    );
  };
  //grop message
  const groupedMessages = Array.isArray(messages)
    ? messages.reduce((acc, message) => {
        if (!message.createdAt) return acc;

        const date = new Date(message.createdAt);
        if (isValidate(date)) {
          const dateString = format(date, "yyyy-MM-dd");
          if (!acc[dateString]) acc[dateString] = [];
          acc[dateString].push(message);
        }
        return acc;
      }, {})
    : {};

  const handleReaction = (messageId, emoji) => {
    addReaction(messageId, emoji);
  };

  const handleReply = (message) => {
    setReplyingTo(message);
  };

  const handleDeleteMessage = async (messageId, scope = "everyone") => {
    if (!messageId) return false;

    const confirmed = window.confirm(
      scope === "everyone"
        ? "Delete this message for everyone?"
        : "Delete this message for you only?"
    );

    if (!confirmed) return false;

    const deleted = await deleteMessage(messageId, scope);
    if (!deleted) {
      toast.error("Failed to delete message");
    }
    return deleted;
  };

  const handleDeleteConversation = async () => {
    if (!currentConversationId) {
      toast.info("No existing chat to delete yet.");
      return;
    }

    const confirmed = window.confirm(
      "Delete this chat for both users? This will remove all messages in this conversation."
    );

    if (!confirmed) return;

    const deleted = await deleteConversation(currentConversationId);
    setShowConversationMenu(false);

    if (deleted) {
      toast.success("Chat deleted for both users");
      setCurrentConversationId(null);
      setSelectedContact(null);
    } else {
      toast.error("Failed to delete chat");
    }
  };

  //console.log("this is my contact", selectedContact);

  if (!selectedContact) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center mx-auto h-screen text-center">
        <div className="max-w-md">
          <img src={whatsappImage} alt="chat-app" className="w-full h-auto" />
          <h2
            className={`text-3xl font-semibold mb-4 ${
              theme === "dark" ? "text-white" : "text-black"
            }`}
          >
            Select a conversation to start chatting
          </h2>
          <p
            className={` ${
              theme === "dark" ? "text-gray-400" : "text-gray-600"
            } mb-6`}
          >
            Choose a contact from the list on the left to begain messaging
          </p>

          <p
            className={` ${
              theme === "dark" ? "text-gray-400" : "text-gray-600"
            } text-sm mt-8 flex item-center justify-center gap-2`}
          >
            <FaLock className="h-4 w-4" />
            Your personal message are end-to-end encrypted
          </p>
        </div>
      </div>
    );
  }

  const hasMessages = Array.isArray(messages) && messages.length > 0;
  const isConversationLoading = loading && !hasMessages;

  return (
    <div className="flex-1 h-screen w-full flex flex-col">
      <div
        className={`p-4 flex items-center ${
          theme === "dark"
            ? "bg-[#303430] text-white"
            : "bg-[rgb(239,242,245)] text-gray-600"
        }`}
      >
        <button
          className="mr-2 rounded-full p-2 focus:outline-none focus:ring-2 focus:ring-yellow-500/40"
          onClick={() => setSelectedContact(null)}
          aria-label="Back to chats"
        >
          <FaArrowLeft className="h-6 w-6" />
        </button>

        <img
          src={selectedContact?.profilePicture}
          alt={selectedContact?.username}
          className="h-10 w-10 rounded-full object-cover"
        />

        <div className="ml-3 flex-grow">
          <h2 className="font-semibold text-start">{selectedContact?.username}</h2>

          {isTyping ? (
            <div className="text-sm text-yellow-500">Typing...</div>
          ) : (
            <p className={`text-sm ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}>
              {online ? "Online" : lastSeen ? `Last seen ${format(new Date(lastSeen), "HH:mm")}` : "Offline"}
            </p>
          )}
        </div>

        <div className="flex items-center space-x-2 md:space-x-4">
          {/* close button removed from ChatWindow header per UX request */}
          <button className="rounded-full p-2 focus:outline-none focus:ring-2 focus:ring-yellow-500/40" aria-label="Start video call">
            <FaVideo className="h-5 w-5" />
          </button>
          <div className="relative">
            <button
              className="rounded-full p-2 focus:outline-none focus:ring-2 focus:ring-yellow-500/40"
              onClick={() => setShowConversationMenu((prev) => !prev)}
              aria-label="Conversation options"
            >
              <FaEllipsisV className="h-5 w-5" />
            </button>

            <AnimatePresence>
              {showConversationMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  className={`absolute right-0 mt-2 w-52 rounded-2xl border shadow-lg z-30 overflow-hidden ${
                    theme === "dark" ? "bg-[#2a3942] border-gray-700" : "bg-white border-gray-200"
                  }`}
                >
                  <button
                    className={`w-full text-left px-4 py-3 text-sm ${
                      theme === "dark" ? "text-red-300 hover:bg-gray-700" : "text-red-600 hover:bg-gray-100"
                    }`}
                    onClick={handleDeleteConversation}
                  >
                    Delete Chat (Both Users)
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div
        className={`flex-1 overflow-y-auto p-4 ${theme === "dark" ? "bg-[#191a1a]" : "bg-[rgb(241,236,229)]"}`}
      >
        {isConversationLoading ? (
          <div className="flex h-full items-center justify-center">
            <div className={`w-full max-w-md rounded-2xl border px-6 py-8 text-center shadow-sm ${theme === "dark" ? "border-gray-700 bg-[#111b21] text-gray-100" : "border-gray-200 bg-white text-gray-700"}`}>
              <div className="mx-auto mb-4 h-10 w-10 animate-pulse rounded-full bg-yellow-500/40" />
              <div className="text-lg font-semibold">Loading messages</div>
              <div className="mt-2 text-sm opacity-75">Fetching your conversation history.</div>
            </div>
          </div>
        ) : !hasMessages ? (
          <div className="flex h-full items-center justify-center">
            <div className={`w-full max-w-md rounded-2xl border px-6 py-8 text-center shadow-sm ${theme === "dark" ? "border-gray-700 bg-[#111b21] text-gray-100" : "border-gray-200 bg-white text-gray-700"}`}>
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-yellow-500/15 text-yellow-500">
                <FaPaperPlane className="h-5 w-5 rotate-45" />
              </div>
              <div className="text-lg font-semibold">No messages yet</div>
              <div className="mt-2 text-sm opacity-75">Say hello, send a file, or start with a voice note.</div>
            </div>
          </div>
        ) : (
          Object.entries(groupedMessages).map(([date, msgs]) => (
            <React.Fragment key={date}>
              {renderDateSeparator(new Date(date))}
              {msgs
                .filter((msg) => {
                  if (!currentConversationId) return false;
                  return msg.conversation === currentConversationId;
                })
                .map((msg) => (
                  <MessageBubble
                    key={msg._id || msg.tempId}
                    message={msg}
                    theme={theme}
                    currentUser={user}
                    onReact={handleReaction}
                    onReply={handleReply}
                    onDeleteMessage={handleDeleteMessage}
                  />
                ))}
            </React.Fragment>
          ))
        )}
        <div ref={messageEndRef} />
      </div>

      {replyingTo && (
        <div className={`flex items-center justify-between border-t px-4 py-2 ${theme === "dark" ? "border-gray-700 bg-[#202c33]" : "border-gray-200 bg-gray-100"}`}>
          <div className="flex-1">
            <div className="text-xs font-semibold text-yellow-500">
              Replying to {replyingTo.sender?.username || "User"}
            </div>
            <div className="truncate text-sm opacity-75">{replyingTo.content || "Media"}</div>
          </div>
          <button
            onClick={() => setReplyingTo(null)}
            className="ml-2 rounded-full p-2 text-gray-500 hover:bg-gray-200 hover:text-gray-700"
            aria-label="Cancel reply"
          >
            ✕
          </button>
        </div>
      )}

      {filePreview && (
        <div className={`border-t p-4 ${theme === "dark" ? "border-gray-700 bg-[#202c33]" : "border-gray-200 bg-gray-100"}`}>
          <div className="inline-block">
            <img
              src={filePreview}
              alt="preview"
              className="max-h-64 max-w-xs rounded-lg object-cover shadow-lg"
            />
            <button
              onClick={() => {
                setFilePreview(null);
                setSelectedFile(null);
                setEncryptSelectedMedia(false);
              }}
              className="absolute -right-2 -top-2 rounded-full bg-red-500 p-2 text-white shadow-lg hover:bg-red-600"
              title="Remove image"
              aria-label="Remove attachment"
            >
              <FaTimes size={16} />
            </button>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <input
              id="encrypt-media-toggle"
              type="checkbox"
              checked={encryptSelectedMedia}
              onChange={(e) => setEncryptSelectedMedia(e.target.checked)}
              className="h-4 w-4"
            />
            <label
              htmlFor="encrypt-media-toggle"
              className={`text-sm font-medium ${theme === "dark" ? "text-yellow-300" : "text-yellow-700"}`}
            >
              Encrypt this media (E2E)
            </label>
            {encryptSelectedMedia && (
              <span className={`text-xs ${theme === "dark" ? "text-gray-300" : "text-gray-600"}`}>
                Recipient will use Decrypt preview / Download decrypted.
              </span>
            )}
          </div>
        </div>
      )}

      <div className={`p-3 ${theme === "dark" ? "bg-[#202c33]" : "bg-[#f0f2f5]"}`}>
        {showTypedRephrasePanel && typedOriginalText && !isTranscribing && !selectedFile && (
          <div className={`mb-3 rounded-2xl border px-4 py-3 ${theme === "dark" ? "border-gray-700 bg-[#111b21] text-white" : "border-gray-200 bg-white text-gray-800"}`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wide opacity-70">Rephrase draft</div>
                <div className="mt-1 text-sm leading-relaxed">{typedOriginalText}</div>
              </div>
              <button
                onClick={() => {
                  setShowTypedRephrasePanel(false);
                  setTypedOriginalText("");
                  setTypedRephrasedText("");
                }}
                className="rounded-full p-2 text-gray-400 hover:text-gray-200"
                aria-label="Close rephrase panel"
              >
                <FaTimes />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {[
                ["professional", "Professional"],
                ["casual", "Casual"],
                ["shorten", "Shorten"],
                ["expand", "Expand"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => handleRephraseTypedText(value)}
                  disabled={isEnhancing}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${enhanceStyle === value ? "bg-yellow-500 text-white" : theme === "dark" ? "bg-gray-800 text-gray-200 hover:bg-gray-700" : "bg-gray-100 text-gray-700 hover:bg-gray-200"} ${isEnhancing ? "opacity-60" : ""}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {typedRephrasedText && (
              <div className="mt-3 border-t pt-3">
                <div className="text-xs uppercase tracking-wide opacity-70">Rephrased</div>
                <div className="mt-1 text-sm leading-relaxed">{typedRephrasedText}</div>
              </div>
            )}
          </div>
        )}

        {transcriptText && !isTranscribing && (
          <div className={`mb-3 rounded-2xl border px-4 py-3 ${theme === "dark" ? "border-gray-700 bg-[#111b21] text-white" : "border-gray-200 bg-white text-gray-800"}`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wide opacity-70">Voice transcript</div>
                <div className="mt-1 text-sm leading-relaxed">{transcriptText}</div>
              </div>
              <button onClick={() => { setTranscriptText(""); setRephrasedText(""); setMessage(""); }} className="rounded-full p-2 text-gray-400 hover:text-gray-200" aria-label="Clear transcript">
                <FaTimes />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {[
                ["professional", "Professional"],
                ["casual", "Casual"],
                ["shorten", "Shorten"],
                ["expand", "Expand"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  onClick={() => handleEnhance(value)}
                  disabled={isEnhancing}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${enhanceStyle === value ? "bg-yellow-500 text-white" : theme === "dark" ? "bg-gray-800 text-gray-200 hover:bg-gray-700" : "bg-gray-100 text-gray-700 hover:bg-gray-200"} ${isEnhancing ? "opacity-60" : ""}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {rephrasedText && (
              <div className="mt-3 border-t pt-3">
                <div className="text-xs uppercase tracking-wide opacity-70">Rephrased</div>
                <div className="mt-1 text-sm leading-relaxed">{rephrasedText}</div>
              </div>
            )}
          </div>
        )}

        {(isRecording || isTranscribing || isEnhancing) && (
          <div className={`mb-3 rounded-2xl px-4 py-3 ${theme === "dark" ? "bg-[#111b21] text-white" : "bg-white text-gray-800"}`}>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold">
                  {isRecording && "Listening..."}
                  {isTranscribing && "Transcribing..."}
                  {isEnhancing && "Enhancing..."}
                </div>
                <div className="text-xs opacity-70">
                  {isRecording && "Speak naturally and press the mic again to stop."}
                  {isTranscribing && "Sending audio to Groq for transcription."}
                  {isEnhancing && "Applying your selected tone."}
                </div>
              </div>
              <motion.div
                className="flex items-end gap-1"
                animate={{ opacity: [0.6, 1, 0.6] }}
                transition={{ repeat: Infinity, duration: 1.2 }}
              >
                {[0, 1, 2, 3, 4].map((bar) => (
                  <motion.span
                    key={bar}
                    className={`w-2 rounded-full ${theme === "dark" ? "bg-yellow-400" : "bg-yellow-500"}`}
                    animate={{ height: [12, 20 + audioLevel * 24, 12] }}
                    transition={{ repeat: Infinity, duration: 0.9 + bar * 0.08, ease: "easeInOut" }}
                  />
                ))}
              </motion.div>
            </div>
          </div>
        )}

        <div className={`rounded-3xl border px-3 py-3 shadow-sm ${theme === "dark" ? "border-gray-700 bg-[#111b21]" : "border-gray-200 bg-white"}`}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {replyingTo && <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-xs font-medium text-yellow-600">Replying</span>}
            {selectedFile && <span className={`rounded-full px-3 py-1 text-xs font-medium ${theme === "dark" ? "bg-gray-700 text-gray-200" : "bg-gray-100 text-gray-700"}`}>{selectedFile.name}</span>}
            {encryptSelectedMedia && selectedFile && <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-xs font-medium text-yellow-700">E2E media</span>}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative shrink-0">
              <button
                onClick={() => setShowFileMenu((prev) => !prev)}
                aria-label="Add attachment"
                className={`p-2 rounded-full transition-colors ${theme === "dark" ? "text-gray-400 hover:bg-gray-700 hover:text-gray-200" : "text-gray-500 hover:bg-gray-100 hover:text-gray-700"}`}
              >
                <FaPaperclip />
              </button>
              <AnimatePresence>
                {showFileMenu && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.98 }}
                    transition={{ duration: 0.15 }}
                    className={`absolute bottom-12 left-0 z-50 w-56 rounded-2xl border p-2 shadow-2xl ${theme === "dark" ? "border-gray-700 bg-[#1f2a30]" : "border-gray-200 bg-white"}`}
                  >
                    <label className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${theme === "dark" ? "text-white hover:bg-gray-700" : "text-gray-700 hover:bg-gray-100"}`}>
                      <FaImage className="text-purple-500" />
                      <span>Photos & Videos</span>
                      <input type="file" accept="image/*,video/*" multiple={false} hidden onChange={handleFileChange} ref={fileInputRef} />
                    </label>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className={`relative flex flex-1 items-center rounded-2xl px-4 py-3 ${theme === "dark" ? "bg-[#2a3942]" : "bg-[#f5f7fb]"}`}>
              <button
                onClick={() => setEmojiPicker((prev) => !prev)}
                aria-label="Open emoji picker"
                className={`mr-2 rounded-full p-1 ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}
              >
                <FaSmile className="h-5 w-5" />
              </button>

              <AnimatePresence>
                {showEmojiPicker && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.98 }}
                    transition={{ duration: 0.15 }}
                    ref={emojiPickerRef}
                    className="absolute bottom-16 left-0 z-50"
                  >
                    <EmojiPicker onEmojiClick={onEmojiClick} theme={theme === "dark" ? "dark" : "light"} />
                  </motion.div>
                )}
              </AnimatePresence>

              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type a message"
                aria-label="Message text"
                className={`flex-1 border-none bg-transparent text-md focus:outline-none focus:ring-0 ${theme === "dark" ? "text-white placeholder-gray-400" : "text-gray-800 placeholder-gray-500"}`}
                onKeyDown={(e) => e.key === "Enter" && handleSendMessage()}
              />
            </div>

            {canRephraseTypedText && (
              <button
                type="button"
                onClick={() => {
                  setShowTypedRephrasePanel(true);
                  setTypedOriginalText((prev) => prev || message.trim());
                }}
                aria-label="Rephrase typed text"
                className={`shrink-0 rounded-full px-3 py-3 text-xs font-semibold transition-colors ${theme === "dark" ? "text-white hover:brightness-110" : "text-white hover:brightness-95"}`}
                style={{ backgroundColor: accentColor }}
                title="Rephrase text"
              >
                Rephrase
              </button>
            )}

            <button
              onClick={handleMicClick}
              aria-label={isRecording ? "Stop recording" : "Record voice note"}
              className={`shrink-0 rounded-full p-3 transition-all ${isRecording ? "bg-red-500 text-white shadow-lg shadow-red-500/30" : theme === "dark" ? "text-gray-400 hover:bg-gray-700" : "text-gray-500 hover:bg-gray-200"}`}
              title={isRecording ? "Stop recording" : "Record voice note"}
              disabled={isTranscribing || isEnhancing}
            >
              <FaMicrophone className={isRecording ? "animate-pulse" : ""} />
            </button>

            <button
              onClick={handleSendMessage}
              disabled={!canSendMessage}
              aria-label="Send message"
              className={`shrink-0 rounded-full p-3 shadow-lg transition-colors ${canSendMessage ? "text-white hover:brightness-110" : "cursor-not-allowed text-white/80 opacity-70"}`}
              style={canSendMessage ? { backgroundColor: accentColor } : { backgroundColor: accentColor }}
            >
              <FaPaperPlane />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ChatWindow;
