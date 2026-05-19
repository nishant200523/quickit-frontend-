import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FaEye, FaPause, FaPlay, FaSearch, FaTimes, FaVolumeMute, FaVolumeUp } from "react-icons/fa";
import { motion } from "framer-motion";
import { toast } from "react-toastify";
import Layout from "../../components/Layout";
import { getSocket } from "../../services/chat.service";
import { createStatus, deleteStatus, getStatuses, viewStatus } from "../../services/status.service";
import useLayoutStore from "../../store/layoutStore";
import useThemeStore from "../../store/themeStore";
import useUserStore from "../../store/useUserStore";

const IMAGE_DURATION_MS = 5000;
const DEFAULT_VIDEO_DURATION_MS = 12000;

const wrapText = (ctx, text, maxWidth) => {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const lines = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const testLine = `${currentLine} ${words[i]}`;
    const width = ctx.measureText(testLine).width;
    if (width <= maxWidth) {
      currentLine = testLine;
    } else {
      lines.push(currentLine);
      currentLine = words[i];
    }
  }

  lines.push(currentLine);
  return lines;
};

const formatTime = (seconds) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const rounded = Math.max(1, Math.round(seconds));
  if (rounded < 60) return `${rounded}s`;
  const minutes = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
};

const Status = () => {
  const [statuses, setStatuses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showViewer, setShowViewer] = useState(false);
  const [viewerItems, setViewerItems] = useState([]);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerProgress, setViewerProgress] = useState(0);
  const [viewerPaused, setViewerPaused] = useState(false);
  const [viewerMuted, setViewerMuted] = useState(true);
  const [videoDurations, setVideoDurations] = useState({});
  const [showViewersList, setShowViewersList] = useState(false);
  const [activeViewers, setActiveViewers] = useState([]);
  const [viewersSearch, setViewersSearch] = useState("");
  const [showComposer, setShowComposer] = useState(false);
  const [composerFile, setComposerFile] = useState(null);
  const [composerPreview, setComposerPreview] = useState("");
  const [composerText, setComposerText] = useState("");
  const [composerUploading, setComposerUploading] = useState(false);
  const [composerError, setComposerError] = useState("");
  const [composerMode, setComposerMode] = useState("image");

  const fileRef = useRef(null);
  const viewerVideoRef = useRef(null);
  const viewerPausedRef = useRef(false);
  const user = useUserStore((state) => state.user);
  const { accentColor, theme } = useThemeStore();
  const isDark = theme === "dark";
  const navigate = useNavigate();
  const { setActiveTab } = useLayoutStore();

  const fetchStatuses = async () => {
    setLoading(true);
    try {
      const res = await getStatuses();
      if (res?.data) setStatuses(res.data);
    } catch (err) {
      console.error(err);
      toast.error("Failed to load statuses");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatuses();

    const socket = getSocket();
    if (!socket) return undefined;

    const handleNew = (status) => {
      setStatuses((current) => [status, ...current]);
      toast.info(`${status.user.username} posted a new status`);
    };

    const handleDeleted = (statusId) => {
      setStatuses((current) => current.filter((status) => status._id !== statusId));
    };

    const handleViewed = ({ statusId, viewers }) => {
      setStatuses((current) =>
        current.map((status) => {
          if (status._id !== statusId) return status;
          if (user && status.user?._id === user._id) {
            return { ...status, viewers };
          }
          return status;
        })
      );
    };

    socket.on("new_status", handleNew);
    socket.on("status_deleted", handleDeleted);
    socket.on("status_viewed", handleViewed);

    return () => {
      socket.off("new_status", handleNew);
      socket.off("status_deleted", handleDeleted);
      socket.off("status_viewed", handleViewed);
    };
  }, [user]);

  useEffect(() => {
    viewerPausedRef.current = viewerPaused;
  }, [viewerPaused]);

  const groupedStatuses = useMemo(() => {
    const groups = new Map();

    statuses.forEach((status) => {
      const ownerId = status.user?._id;
      if (!ownerId) return;

      const existing = groups.get(ownerId);
      const nextStatuses = existing ? [...existing.statuses, status] : [status];

      groups.set(ownerId, {
        user: status.user,
        statuses: nextStatuses.sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt)),
      });
    });

    return Array.from(groups.values()).sort((left, right) => {
      const leftLatest = left.statuses[left.statuses.length - 1];
      const rightLatest = right.statuses[right.statuses.length - 1];
      return new Date(rightLatest.createdAt) - new Date(leftLatest.createdAt);
    });
  }, [statuses]);

  const currentViewerItem = viewerItems[viewerIndex] || null;

  const currentViewerDuration = useMemo(() => {
    if (!currentViewerItem) return IMAGE_DURATION_MS;
    if (currentViewerItem.contentType === "video") {
      const loaded = videoDurations[currentViewerItem._id];
      return loaded ? Math.max(loaded * 1000, 4000) : DEFAULT_VIDEO_DURATION_MS;
    }
    return IMAGE_DURATION_MS;
  }, [currentViewerItem, videoDurations]);

  useEffect(() => {
    if (!showViewer || !currentViewerItem) return undefined;

    setViewerProgress(0);
    setViewerPaused(false);

    let progress = 0;
    const stepMs = 50;
    const timer = window.setInterval(() => {
      if (viewerPausedRef.current) return;

      progress += stepMs / currentViewerDuration;
      if (progress >= 1) {
        window.clearInterval(timer);
        setViewerProgress(1);
        nextViewer();
        return;
      }

      setViewerProgress(progress);
    }, stepMs);

    return () => window.clearInterval(timer);
  }, [showViewer, viewerIndex, currentViewerItem?._id, currentViewerDuration]);

  useEffect(() => {
    if (!viewerVideoRef.current) return;
    if (viewerPaused) {
      viewerVideoRef.current.pause();
    } else {
      viewerVideoRef.current.play().catch(() => undefined);
    }
  }, [viewerPaused, viewerIndex, showViewer]);

  const statusSkeletons = Array.from({ length: 6 }, (_, index) => index);

  const openUploader = () => {
    setComposerMode("image");
    setComposerFile(null);
    setComposerPreview("");
    setComposerText("");
    setComposerError("");
    setShowComposer(true);
  };

  const readFilePreview = (file) => {
    if (!file) return;
    setComposerFile(file);
    setComposerError("");
    if (composerPreview) {
      URL.revokeObjectURL(composerPreview);
    }
    setComposerPreview(URL.createObjectURL(file));
    setComposerMode(file.type.startsWith("video/") ? "video" : "image");
  };

  const closeComposer = () => {
    setShowComposer(false);
    setComposerUploading(false);
    setComposerError("");
    if (composerPreview) {
      URL.revokeObjectURL(composerPreview);
    }
    setComposerPreview("");
    setComposerFile(null);
    setComposerText("");
  };

  const handleFileInputChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    readFilePreview(file);
    event.target.value = "";
  };

  const composeImageWithText = (file, overlayText) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      const objectUrl = URL.createObjectURL(file);

      image.onload = () => {
        const canvas = document.createElement("canvas");
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Canvas is not available"));
          return;
        }

        ctx.drawImage(image, 0, 0, width, height);

        const text = overlayText.trim();
        if (text) {
          const padding = Math.max(24, Math.round(width * 0.04));
          const fontSize = Math.max(28, Math.round(width * 0.05));
          ctx.font = `700 ${fontSize}px Arial`;
          ctx.fillStyle = "#ffffff";
          ctx.textBaseline = "top";

          const maxTextWidth = width - padding * 2;
          const lines = wrapText(ctx, text, maxTextWidth);
          const lineHeight = Math.round(fontSize * 1.25);
          const boxHeight = lines.length * lineHeight + padding;
          const boxTop = height - boxHeight - padding;

          ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
          ctx.fillRect(0, boxTop, width, boxHeight + padding);

          ctx.fillStyle = "#ffffff";
          lines.forEach((line, lineIndex) => {
            ctx.fillText(line, padding, boxTop + padding / 2 + lineIndex * lineHeight);
          });
        }

        canvas.toBlob((blob) => {
          URL.revokeObjectURL(objectUrl);
          if (!blob) {
            reject(new Error("Failed to render image"));
            return;
          }
          resolve(blob);
        }, "image/jpeg", 0.92);
      };

      image.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Failed to load image"));
      };

      image.src = objectUrl;
    });

  const handleComposerSubmit = async (event) => {
    event.preventDefault();
    if (!composerFile) {
      setComposerError("Please choose an image or video first.");
      return;
    }

    setComposerUploading(true);
    setComposerError("");

    try {
      const formData = new FormData();

      if (composerMode === "image" && composerText.trim()) {
        const blob = await composeImageWithText(composerFile, composerText);
        const overlayFile = new File([blob], composerFile.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
        formData.append("media", overlayFile);
      } else {
        formData.append("media", composerFile);
      }

      const response = await createStatus(formData);
      if (response?.data) {
        setStatuses((current) => [response.data, ...current]);
        toast.success("Status posted");
        closeComposer();
      }
    } catch (error) {
      console.error(error);
      setComposerError("Failed to upload status");
      toast.error("Failed to upload status");
    } finally {
      setComposerUploading(false);
    }
  };

  const openViewerForUser = (userId) => {
    const items = statuses
      .filter((status) => status.user?._id === userId)
      .sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt));

    if (!items.length) return;

    setViewerItems(items);
    setViewerIndex(0);
    setViewerProgress(0);
    setViewerPaused(false);
    setViewerMuted(true);
    setShowViewer(true);
    markViewed(items[0]._id);
  };

  const openViewersListForStatus = (status) => {
    if (!user || user._id !== status.user?._id) return;
    setActiveViewers(status.viewers || []);
    setViewersSearch("");
    setShowViewersList(true);
  };

  const markViewed = async (statusId) => {
    try {
      await viewStatus(statusId);
    } catch (error) {
      console.error(error);
    }
  };

  const nextViewer = () => {
    const nextIndex = viewerIndex + 1;
    if (nextIndex < viewerItems.length) {
      setViewerIndex(nextIndex);
      setViewerProgress(0);
      markViewed(viewerItems[nextIndex]._id);
    } else {
      setShowViewer(false);
    }
  };

  const prevViewer = () => {
    const previousIndex = viewerIndex - 1;
    if (previousIndex >= 0) {
      setViewerIndex(previousIndex);
      setViewerProgress(0);
      markViewed(viewerItems[previousIndex]._id);
    }
  };

  const handleDelete = async (statusId) => {
    if (!window.confirm("Delete this status?")) return;
    try {
      await deleteStatus(statusId);
      setStatuses((current) => current.filter((status) => status._id !== statusId));
      toast.success("Status deleted");
    } catch (error) {
      console.error(error);
      toast.error("Failed to delete status");
    }
  };

  const toggleViewerPause = () => {
    setViewerPaused((current) => !current);
  };

  const toggleViewerMute = () => {
    setViewerMuted((current) => !current);
  };

  const getRingColor = (group) => {
    if (!user) return isDark ? "#374151" : "#d1d5db";
    if (group.user?._id === user._id) {
      return isDark ? "#374151" : "#d1d5db";
    }
    const latest = group.statuses[group.statuses.length - 1];
    const seen = latest?.viewers?.some((viewer) => viewer?._id === user._id);
    return seen ? (isDark ? "#374151" : "#d1d5db") : accentColor;
  };

  const sortedViewers = useMemo(
    () => [...activeViewers].reverse().filter((viewer) => viewer?.username?.toLowerCase().includes(viewersSearch.toLowerCase())),
    [activeViewers, viewersSearch]
  );

  const currentStoryDurationLabel = formatTime(currentViewerDuration / 1000);

  const renderStatusContent = (status) => {
    if (status.contentType === "image") {
      return <img src={status.content} alt="status" className="h-full w-full object-cover" />;
    }

    if (status.contentType === "video") {
      return (
        <div className="flex h-full w-full items-center justify-center bg-black text-white">
          <span className="rounded-full bg-black/40 px-3 py-1 text-xs">Video {formatTime(videoDurations[status._id] || DEFAULT_VIDEO_DURATION_MS / 1000)}</span>
        </div>
      );
    }

    return (
      <div className={`flex h-full w-full items-center justify-center px-2 text-center text-sm font-medium ${isDark ? "bg-gray-700 text-white" : "bg-gray-200 text-gray-900"}`}>
        {status.content}
      </div>
    );
  };

  return (
    <Layout>
      <div className={`min-h-screen p-6 ${isDark ? "bg-gray-900 text-white" : "bg-gray-50 text-gray-900"}`}>
        <div className="mx-auto max-w-4xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <motion.button
                onClick={() => {
                  setActiveTab("chats");
                  navigate("/");
                }}
                aria-label="Close status"
                title="Back to chats"
                className={`rounded-full p-2 shadow-sm ${isDark ? "bg-gray-800 text-white" : "bg-white text-gray-800"}`}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
              >
                <FaTimes />
              </motion.button>
              <div>
                <h2 className="text-2xl font-semibold">Status</h2>
                <p className={`text-sm ${isDark ? "text-gray-400" : "text-gray-500"}`}>Stories are shown newest first and progress automatically like WhatsApp.</p>
              </div>
            </div>

            <motion.button
              onClick={openUploader}
              className="rounded-full px-4 py-2 text-sm font-medium text-white"
              style={{ backgroundColor: accentColor }}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
            >
              Add Status
            </motion.button>
          </div>

          {loading ? (
            <div className="grid grid-cols-3 gap-4">
              {statusSkeletons.map((item) => (
                <div key={item} className="flex flex-col items-center gap-2">
                  <div className={`h-24 w-24 rounded-full animate-pulse ${isDark ? "bg-gray-700" : "bg-gray-300"}`} />
                  <div className={`h-3 w-20 rounded animate-pulse ${isDark ? "bg-gray-700" : "bg-gray-300"}`} />
                  <div className={`h-3 w-14 rounded animate-pulse ${isDark ? "bg-gray-700" : "bg-gray-300"}`} />
                </div>
              ))}
            </div>
          ) : groupedStatuses.length === 0 ? (
            <div className={`rounded-2xl border p-8 text-center ${isDark ? "border-gray-700 bg-gray-800 text-gray-300" : "border-gray-200 bg-white text-gray-600"}`}>
              <div className="text-lg font-semibold mb-2">No statuses yet</div>
              <div className="text-sm">Create your first story from the Add Status button.</div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
              {groupedStatuses.map((group) => {
                const latestStatus = group.statuses[group.statuses.length - 1];
                const seenCount = latestStatus?.viewers?.length || 0;

                return (
                  <motion.div key={group.user._id} className="flex flex-col items-center" whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }}>
                    <div className="relative">
                      <motion.button
                        onClick={() => openViewerForUser(group.user._id)}
                        className="focus:outline-none"
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                      >
                        <div className="h-24 w-24 overflow-hidden rounded-full border-2" style={{ borderColor: getRingColor(group) }}>
                          {renderStatusContent(latestStatus)}
                        </div>
                      </motion.button>

                      {user && user._id === group.user._id && (
                        <motion.button
                          onClick={() => openViewersListForStatus(latestStatus)}
                          title="Viewers"
                          className="absolute -bottom-1 -right-1 rounded-full bg-white p-1 text-sm shadow"
                          whileHover={{ scale: 1.1 }}
                          whileTap={{ scale: 0.9 }}
                        >
                          <FaEye />
                        </motion.button>
                      )}
                    </div>

                    <div className="mt-2 text-xs font-medium">{group.user.username}</div>
                    <div className={`text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                      {user && user._id === group.user._id ? `${seenCount} views` : latestStatus?.contentType === "video" ? `Video ${formatTime(videoDurations[latestStatus._id] || DEFAULT_VIDEO_DURATION_MS / 1000)}` : latestStatus?.contentType === "image" ? "Image story" : "Text story"}
                    </div>

                    {user?._id === group.user._id && (
                      <motion.button onClick={() => handleDelete(latestStatus._id)} className="mt-1 text-xs text-red-500" whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}>
                        Delete
                      </motion.button>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}

          {showViewer && currentViewerItem && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
              <div className={`w-full max-w-4xl overflow-hidden rounded-2xl ${isDark ? "bg-gray-900 text-white" : "bg-white text-black"}`}>
                <div className="px-4 pt-4">
                  <div className="mb-3 grid gap-2">
                    <div className="grid grid-cols-1 gap-1">
                      {viewerItems.map((story, index) => (
                        <div key={story._id} className="h-1 rounded-full bg-white/15">
                          <div
                            className="h-full rounded-full transition-all duration-75"
                            style={{
                              width: index < viewerIndex ? "100%" : index === viewerIndex ? `${Math.max(0, Math.min(100, viewerProgress * 100))}%` : "0%",
                              backgroundColor: accentColor,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold">{currentViewerItem.user.username}</div>
                        <div className={`text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                          {currentViewerItem.contentType === "video" ? `Video ${currentStoryDurationLabel}` : currentViewerItem.contentType === "image" ? `Image ${currentStoryDurationLabel}` : `Text ${currentStoryDurationLabel}`}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <motion.button onClick={toggleViewerPause} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                          {viewerPaused ? <FaPlay /> : <FaPause />}
                        </motion.button>
                        <motion.button onClick={toggleViewerMute} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                          {viewerMuted ? <FaVolumeMute /> : <FaVolumeUp />}
                        </motion.button>
                        {user?._id === currentViewerItem.user._id && (
                          <motion.button onClick={() => handleDelete(currentViewerItem._id)} className="rounded-full bg-red-500 px-3 py-2 text-sm text-white" whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                            Delete
                          </motion.button>
                        )}
                        <motion.button onClick={() => setShowViewer(false)} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                          Close
                        </motion.button>
                      </div>
                    </div>
                  </div>

                  <div className="relative">
                    {currentViewerItem.contentType === "image" && (
                      <button onClick={toggleViewerPause} className="block w-full cursor-pointer">
                        <img src={currentViewerItem.content} alt="story" className="h-[70vh] w-full object-contain bg-black" />
                      </button>
                    )}

                    {currentViewerItem.contentType === "video" && (
                      <button onClick={toggleViewerPause} className="block w-full cursor-pointer bg-black">
                        <video
                          ref={viewerVideoRef}
                          src={currentViewerItem.content}
                          className="h-[70vh] w-full object-contain"
                          muted={viewerMuted}
                          playsInline
                          onLoadedMetadata={(event) => {
                            setVideoDurations((current) => ({
                              ...current,
                              [currentViewerItem._id]: event.currentTarget.duration || 0,
                            }));
                          }}
                        />
                      </button>
                    )}

                    {currentViewerItem.contentType === "text" && (
                      <button onClick={toggleViewerPause} className={`flex h-[70vh] w-full items-center justify-center px-6 text-center text-2xl font-semibold ${isDark ? "bg-gray-800 text-white" : "bg-gray-100 text-gray-900"}`}>
                        {currentViewerItem.content}
                      </button>
                    )}

                    <div className="absolute left-4 bottom-4 rounded-full bg-black/50 px-3 py-1 text-xs text-white">
                      {viewerPaused ? "Paused" : "Playing"}
                    </div>
                  </div>
                </div>

                <div className={`flex items-center justify-between gap-3 border-t px-4 py-3 ${isDark ? "border-gray-800" : "border-gray-200"}`}>
                  <button onClick={prevViewer} disabled={viewerIndex === 0} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`}>
                    Prev
                  </button>
                  <button onClick={nextViewer} className="rounded-full px-3 py-2 text-sm text-white" style={{ backgroundColor: accentColor }}>
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}

          {showViewersList && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className={`w-full max-w-md rounded-2xl p-4 ${isDark ? "bg-gray-800 text-white" : "bg-white text-black"}`}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">Viewers</div>
                    <div className={`text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>Newest viewers appear first</div>
                  </div>
                  <button onClick={() => setShowViewersList(false)} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-700" : "bg-gray-100"}`}>
                    Close
                  </button>
                </div>

                <div className={`mb-3 flex items-center gap-2 rounded-xl border px-3 py-2 ${isDark ? "border-gray-700 bg-gray-900" : "border-gray-200 bg-white"}`}>
                  <FaSearch className={isDark ? "text-gray-400" : "text-gray-500"} />
                  <input
                    value={viewersSearch}
                    onChange={(event) => setViewersSearch(event.target.value)}
                    placeholder="Search viewers"
                    className={`w-full bg-transparent outline-none ${isDark ? "text-white placeholder:text-gray-500" : "text-black placeholder:text-gray-400"}`}
                  />
                </div>

                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {sortedViewers.length === 0 ? (
                    <div className={`rounded-xl border px-4 py-6 text-center text-sm ${isDark ? "border-gray-700 bg-gray-900 text-gray-400" : "border-gray-200 bg-gray-50 text-gray-500"}`}>
                      {activeViewers.length === 0 ? "No viewers yet" : "No viewers match your search"}
                    </div>
                  ) : (
                    sortedViewers.map((viewer) => (
                      <div key={viewer._id} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${isDark ? "hover:bg-gray-700" : "hover:bg-gray-100"}`}>
                        <img src={viewer.profilePicture} alt={viewer.username} className="h-9 w-9 rounded-full object-cover" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{viewer.username}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {showComposer && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
              <form
                onSubmit={handleComposerSubmit}
                className={`w-full max-w-3xl rounded-2xl border p-4 shadow-xl ${isDark ? "border-gray-700 bg-gray-900 text-white" : "border-gray-200 bg-white text-black"}`}
              >
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-lg font-semibold">Create status</div>
                    <div className={`text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>Add a photo, optional overlay text, and post it as a story.</div>
                  </div>
                  <button type="button" onClick={closeComposer} className={`rounded-full px-3 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`}>
                    Close
                  </button>
                </div>

                <div className="grid gap-4 md:grid-cols-[1.2fr_0.8fr]">
                  <div className={`rounded-2xl border p-4 ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-gray-50"}`}>
                    <input type="file" accept="image/*,video/*" hidden ref={fileRef} onChange={handleFileInputChange} />
                    <div className="mb-3 flex items-center gap-2">
                      <motion.button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        className="rounded-full px-4 py-2 text-sm text-white"
                        style={{ backgroundColor: accentColor }}
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.97 }}
                      >
                        Choose media
                      </motion.button>
                      {composerFile && (
                        <div className={`text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>{composerFile.name}</div>
                      )}
                    </div>

                    <div className={`relative overflow-hidden rounded-2xl border ${isDark ? "border-gray-700" : "border-gray-200"}`}>
                      {composerPreview ? (
                        composerMode === "video" ? (
                          <video src={composerPreview} controls className="h-[420px] w-full object-contain bg-black" />
                        ) : (
                          <div className="relative h-[420px] bg-black">
                            <img src={composerPreview} alt="composer preview" className="h-full w-full object-contain" />
                            {composerText.trim() && (
                              <div className="absolute inset-x-0 bottom-0 bg-black/45 px-4 py-3 text-center text-lg font-semibold text-white">
                                {composerText}
                              </div>
                            )}
                          </div>
                        )
                      ) : (
                        <div className={`flex h-[420px] items-center justify-center text-sm ${isDark ? "bg-gray-900 text-gray-500" : "bg-gray-100 text-gray-400"}`}>
                          Preview appears here
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className={`rounded-2xl border p-4 ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-gray-50"}`}>
                      <label className="mb-2 block text-sm font-medium">Overlay text</label>
                      <textarea
                        value={composerText}
                        onChange={(event) => setComposerText(event.target.value)}
                        rows={6}
                        placeholder="Write a message to overlay on the image..."
                        className={`w-full resize-none rounded-xl border px-3 py-2 outline-none ${isDark ? "border-gray-600 bg-gray-900 text-white placeholder:text-gray-500" : "border-gray-300 bg-white text-black placeholder:text-gray-400"}`}
                        disabled={!composerFile || composerMode === "video"}
                      />
                      <div className={`mt-2 text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                        {composerMode === "video" ? "Overlay text is only applied to images." : "Text is baked into the image before uploading."}
                      </div>
                    </div>

                    <div className={`rounded-2xl border p-4 ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-gray-50"}`}>
                      <div className="flex items-center justify-between text-sm">
                        <span className={isDark ? "text-gray-300" : "text-gray-600"}>Status type</span>
                        <span className={`rounded-full px-3 py-1 text-xs ${isDark ? "bg-gray-700 text-gray-200" : "bg-white text-gray-700"}`}>
                          {composerMode === "video" ? "Video" : "Image"}
                        </span>
                      </div>
                      <div className={`mt-3 text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>
                        Pick an image to add text overlay, or upload a video without overlay.
                      </div>
                    </div>

                    {composerError && (
                      <div className={`rounded-xl border px-4 py-3 text-sm ${isDark ? "border-red-900/50 bg-red-950/50 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`}>
                        {composerError}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-3">
                      <button type="button" onClick={closeComposer} className={`rounded-full px-4 py-2 text-sm ${isDark ? "bg-gray-800" : "bg-gray-100"}`}>
                        Cancel
                      </button>
                      <motion.button
                        type="submit"
                        disabled={composerUploading || !composerFile}
                        className="rounded-full px-4 py-2 text-sm text-white disabled:opacity-60"
                        style={{ backgroundColor: accentColor }}
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.97 }}
                      >
                        {composerUploading ? "Posting..." : "Post status"}
                      </motion.button>
                    </div>
                  </div>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default Status;
