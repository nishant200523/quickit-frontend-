import React, { useEffect, useRef, useState } from "react";
import useLayoutStore from "../../store/layoutStore";
import useThemeStore from "../../store/themeStore";
import useUserStore from "../../store/useUserStore";
import { FaPlus, FaSearch } from "react-icons/fa";
import { motion } from "framer-motion";
import formatTimestamp from "../../utils/formateTime";
import { createStatus } from "../../services/status.service";
import { toast } from "react-toastify";
import { useNavigate } from "react-router-dom";

const ChatList = ({ contacts, loading = false }) => {
  const setSelectedContact = useLayoutStore(
    (state) => state.setSelectedContact
  );
  const selectedContact = useLayoutStore((state) => state.selectedContact);
  const navigate = useNavigate();
  const { theme, accentColor } = useThemeStore();
  const { user } = useUserStore();
  const [searchTerms, setSearchTerms] = useState("");
  const statusUploadRef = useRef(null);
  const menuRef = useRef(null);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const sortedContacts = [...(contacts || [])].sort((left, right) => {
    const leftTime = left?.conversation?.lastMessage?.createdAt
      ? new Date(left.conversation.lastMessage.createdAt).getTime()
      : left?.conversation?.updatedAt
      ? new Date(left.conversation.updatedAt).getTime()
      : 0;

    const rightTime = right?.conversation?.lastMessage?.createdAt
      ? new Date(right.conversation.lastMessage.createdAt).getTime()
      : right?.conversation?.updatedAt
      ? new Date(right.conversation.updatedAt).getTime()
      : 0;

    return rightTime - leftTime;
  });

  const filteredContacts = sortedContacts.filter((contact) =>
    contact?.username?.toLowerCase().includes(searchTerms.toLowerCase())
  );

  const formatPreviewText = (conversation) => {
    const lastMessage = conversation?.lastMessage;
    if (!lastMessage) return "";

    const preview = getLastMessagePreview(conversation);
    const isMyMessage = String(lastMessage?.sender?._id || lastMessage?.sender) === String(user?._id);

    if (!preview) return "";
    return isMyMessage ? `You: ${preview}` : preview;
  };

  const getLastMessagePreview = (conversation) => {
    const lastMessage = conversation?.lastMessage;
    if (!lastMessage) return "";

    if (lastMessage.deletedForEveryone || lastMessage._localDeletedForMe) return "This message was deleted";
    if (lastMessage.content) return lastMessage.content;
    if (lastMessage.encryptedContent?.isEncrypted) return "Encrypted message";
    if (lastMessage.contentType === "image") return lastMessage.mediaOriginalName || "Photo";
    if (lastMessage.contentType === "video") return lastMessage.mediaOriginalName || "Video";
    return "Media";
  };

  const skeletonRows = Array.from({ length: 6 }, (_, index) => index);

  const handlePlusClick = () => {
    setShowPlusMenu((current) => !current);
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setShowPlusMenu(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleStatusUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image to post as status");
      return;
    }

    const formData = new FormData();
    formData.append("media", file);

    try {
      await createStatus(formData);
      toast.success("Image status uploaded");
    } catch (error) {
      console.error(error);
      toast.error("Failed to upload status");
    }
  };

  const handleNewChat = () => {
    setSelectedContact(null);
    setSearchTerms("");
    setShowPlusMenu(false);
    navigate("/");
  };

  const openStatusUpload = () => {
    setShowPlusMenu(false);
    statusUploadRef.current?.click();
  };

  // console.log(filteredContacts);

  return (
    <div
      className={`w-full border-r h-screen ${
        theme === "dark"
          ? "bg-[rgb(17,27,33)] border-gray-600"
          : "bg-white border-gray-200"
      }`}
    >
      <div className={`p-4 flex justify-between ${theme === "dark" ? "text-white" : "text-gray-800"}`}>
        <h2 className="text-xl font-semibold">Chats</h2>

        <div className="relative" ref={menuRef}>
          <input ref={statusUploadRef} type="file" accept="image/*" hidden onChange={handleStatusUpload} />
          <motion.button
            onClick={handlePlusClick}
            className="p-2 rounded-full text-white transition-colors hover:brightness-110"
            style={{ backgroundColor: accentColor }}
            aria-label="Open quick actions"
            title="Open quick actions"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <FaPlus />
          </motion.button>

          {showPlusMenu && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className={`absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-2xl border shadow-xl ${theme === "dark" ? "border-gray-700 bg-gray-800 text-white" : "border-gray-200 bg-white text-gray-900"}`}
            >
              <button
                onClick={openStatusUpload}
                className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium ${theme === "dark" ? "hover:bg-gray-700" : "hover:bg-gray-100"}`}
              >
                <span>Upload status image</span>
                <span className="text-xs text-gray-400">Story</span>
              </button>
              <button
                onClick={handleNewChat}
                className={`flex w-full items-center justify-between border-t px-4 py-3 text-left text-sm font-medium ${theme === "dark" ? "border-gray-700 hover:bg-gray-700" : "border-gray-200 hover:bg-gray-100"}`}
              >
                <span>New chat</span>
                <span className="text-xs text-gray-400">List</span>
              </button>
            </motion.div>
          )}
        </div>
      </div>
      <div className="p-2">
        <div className="relative">
          <FaSearch
            className={`absolute left-3 top-1/2 transform -translate-y-1/2 ${
              theme === "dark" ? "text-gray-400" : "text-gray-800"
            }`}
          />
          <input
            type="text"
            placeholder="Search or start new chat"
            className={`w-full pl-10 pr-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500 ${
              theme === "dark"
                ? "bg-gray-800 text-white border-gray-700 placeholder-gray-500"
                : "bg-gray-100 text-black border-gray-200 placeholder-gray-400"
            }`}
            value={searchTerms}
            onChange={(e) => setSearchTerms(e.target.value)}
          />
        </div>
      </div>
      <div className="overflow-y-auto h-[calc(100vh-120px)]">
        {loading ? (
          <div className="space-y-3 p-3">
            {skeletonRows.map((row) => (
              <div key={row} className={`flex items-center gap-3 rounded-lg p-3 ${theme === "dark" ? "bg-gray-800/70" : "bg-gray-100"}`}>
                <div className={`h-12 w-12 rounded-full animate-pulse ${theme === "dark" ? "bg-gray-700" : "bg-gray-300"}`} />
                <div className="flex-1 space-y-2">
                  <div className={`h-4 w-1/2 rounded animate-pulse ${theme === "dark" ? "bg-gray-700" : "bg-gray-300"}`} />
                  <div className={`h-3 w-3/4 rounded animate-pulse ${theme === "dark" ? "bg-gray-700" : "bg-gray-300"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : filteredContacts.length === 0 ? (
          <div className="p-4">
            <div className={`rounded-xl border p-6 text-center ${theme === "dark" ? "border-gray-700 bg-gray-800 text-gray-300" : "border-gray-200 bg-gray-50 text-gray-600"}`}>
              <div className="text-lg font-semibold mb-1">No chats yet</div>
              <div className="text-sm">Start a conversation or use the plus button to share a status image.</div>
            </div>
          </div>
        ) : filteredContacts.map((contact) => (
          <motion.div
            key={contact?._id}
            onClick={() => setSelectedContact(contact)}
            whileHover={{ scale: 1.01, x: 2 }}
            whileTap={{ scale: 0.99 }}
            className={`p-3 flex items-center cursor-pointer transition-colors relative ${
              theme === "dark"
                ? selectedContact?._id === contact?._id
                  ? "bg-gray-700"
                  : "hover:bg-gray-800"
                : selectedContact?._id === contact?._id
                ? "bg-gray-200"
                : "hover:bg-gray-100"
            }`}
          >
            <img
              src={contact?.profilePicture}
              alt={contact?.username}
              className="w-12 h-12 rounded-full"
            />

            <div className="ml-3 flex-1">
              <div className="flex justify-between items-baseline">
                <h2
                  className={`font-semibold ${
                    theme === "dark" ? "text-white" : "text-black"
                  }`}
                >
                  {contact?.username}
                </h2>
                {contact?.conversation && (
                  <span className={`text-xs ${ theme === "dark" ? "text-gray-400" : "text-gray-500"}`}>
                    {formatTimestamp(contact?.conversation?.lastMessage?.createdAt)}

                  </span>
                )}
              </div>
              <div className="mt-1 relative">
                <p className={`text-sm ${theme === "dark" ? "text-gray-400" : "text-gray-500"} truncate pr-10 text-left`}>
                  {formatPreviewText(contact?.conversation)}
                </p>

                {contact?.conversation && contact?.conversation?.unreadCount > 0 && contact?.conversation?.lastMessage?.receiver === user?._id && (
                  <div className="absolute right-3 top-2">
                    <div className={`w-6 h-6 flex items-center justify-center bg-yellow-500 rounded-full font-semibold ${theme === "dark" ? "text-gray-800" : "text-gray-800"}`}>
                      {contact?.conversation?.unreadCount}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
};
export default ChatList;
