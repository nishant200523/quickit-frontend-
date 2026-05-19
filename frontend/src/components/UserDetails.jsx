import React, { useEffect, useState, useRef } from "react";
import { useNavigate } from "react-router-dom";
import useLayoutStore from "../store/layoutStore";
import { FaTimes } from "react-icons/fa";
import useUserStore from "../store/useUserStore";
import useThemeStore from "../store/themeStore";
import Layout from "./Layout";
import axiosInstance from "../services/url.service";
import { toast } from "react-toastify";
import { motion } from "framer-motion";

const UserDetails = () => {
  const { user, setUser } = useUserStore();
  const [username, setUsername] = useState(user?.username || "");
  const [preview, setPreview] = useState(user?.profilePicture || "");
  const [file, setFile] = useState(null);
  const fileRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [successBanner, setSuccessBanner] = useState("");
  const navigate = useNavigate();
  const { setActiveTab } = useLayoutStore();

  const handleFileChange = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
    setSuccessBanner("");
  };

  useEffect(() => {
    if (!successBanner) return undefined;

    const timeoutId = window.setTimeout(() => {
      setSuccessBanner("");
    }, 2500);

    return () => window.clearTimeout(timeoutId);
  }, [successBanner]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setUploadProgress(0);
    const prevUser = user;
    try {
      // optimistic UI: apply local preview immediately
      const optimistic = {
        ...user,
        username: username || user?.username,
        profilePicture: preview || user?.profilePicture,
      };
      setUser(optimistic);

      const formData = new FormData();
      if (username) formData.append("username", username);
      if (file) formData.append("media", file);

      const { data } = await axiosInstance.put("/auth/update-profile", formData, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (progressEvent) => {
          if (!progressEvent.total) return;
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          setUploadProgress(percent);
        },
      });

      if (data) {
        const updatedUser = data.data || data;
        setUser(updatedUser);
        setSuccessBanner("Profile updated successfully");
      }
    } catch (err) {
      console.error(err);
      // revert optimistic
      setUser(prevUser);
      toast.error(err?.response?.data?.message || "Failed to update profile");
    } finally {
      setLoading(false);
      setUploadProgress(0);
    }
  };

  const { accentColor, theme } = useThemeStore();

  const isDark = theme === "dark";

  return (
    <Layout>
      <div className={`min-h-screen p-6 ${isDark ? "bg-gray-900 text-white" : "bg-gray-50 text-gray-900"}`}>
        <div className="mx-auto w-full max-w-2xl">
          <div className="flex items-center gap-3 mb-4">
            <motion.button
              onClick={() => {
                setActiveTab("chats");
                navigate("/");
              }}
              aria-label="Close profile"
              title="Back to chats"
              className={`rounded-full p-2 focus:outline-none shadow-sm ${isDark ? "bg-gray-800 text-white" : "bg-white text-gray-800"}`}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
            >
              <FaTimes />
            </motion.button>
            <h1 className="text-2xl font-semibold">Edit Profile</h1>
          </div>
          {successBanner && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className={`mb-4 rounded-xl border px-4 py-3 text-sm shadow-sm ${isDark ? "border-green-900/50 bg-green-950/60 text-green-200" : "border-green-200 bg-green-50 text-green-800"}`}
            >
              {successBanner}
            </motion.div>
          )}

          <form onSubmit={handleSubmit} className={`rounded-2xl border p-6 shadow-sm ${isDark ? "bg-gray-800 border-gray-700" : "bg-white border-gray-200"}`}>
            <div className="grid gap-6 md:grid-cols-[220px_1fr]">
              <div className={`rounded-2xl border p-4 ${isDark ? "border-gray-700 bg-gray-900/40" : "border-gray-200 bg-gray-50"}`}>
                <div className="text-sm font-medium mb-3">Photo preview</div>
                <div className="flex flex-col items-center gap-3">
                  <div className={`relative h-36 w-36 overflow-hidden rounded-full border ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-white"}`}>
                    {preview ? (
                      <img src={preview} alt="avatar preview" className="h-full w-full object-cover object-center" />
                    ) : (
                      <div className={`flex h-full w-full items-center justify-center text-sm ${isDark ? "text-gray-500" : "text-gray-400"}`}>
                        No photo
                      </div>
                    )}
                  </div>
                  <div className={`w-full rounded-xl border p-3 ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-white"}`}>
                    <div className="text-xs uppercase tracking-wide text-gray-500">How it fits</div>
                    <div className="mt-2 h-20 overflow-hidden rounded-lg border border-dashed border-gray-300">
                      {preview ? (
                        <img src={preview} alt="fit preview" className="h-full w-full object-cover object-center" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-gray-400">Square fit preview</div>
                      )}
                    </div>
                  </div>
                  <div className="w-full">
                    <input type="file" accept="image/*" hidden ref={fileRef} onChange={handleFileChange} />
                    <div className="flex flex-wrap items-center gap-2">
                      <motion.button type="button" onClick={() => fileRef.current.click()} className="rounded-full px-4 py-2 text-sm font-medium text-white" style={{ backgroundColor: accentColor }} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                        {file ? "Change photo" : "Choose photo"}
                      </motion.button>
                      {preview && (
                        <button
                          type="button"
                          onClick={() => {
                            setPreview("");
                            setFile(null);
                          }}
                          className={`text-sm ${isDark ? "text-red-300" : "text-red-500"}`}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    {file && <div className={`mt-2 text-xs ${isDark ? "text-gray-400" : "text-gray-500"}`}>{file.name}</div>}
                  </div>
                </div>
              </div>

              <div className="space-y-5">
                <div className={`rounded-2xl border p-4 ${isDark ? "border-gray-700 bg-gray-900/40" : "border-gray-200 bg-gray-50"}`}>
                  <div className="text-sm font-medium mb-1">Live profile preview</div>
                  <div className="flex items-center gap-3">
                    <div className={`h-14 w-14 overflow-hidden rounded-full border ${isDark ? "border-gray-700 bg-gray-800" : "border-gray-200 bg-white"}`}>
                      {preview ? (
                        <img src={preview} alt="live preview" className="h-full w-full object-cover" />
                      ) : (
                        <div className={`flex h-full w-full items-center justify-center text-xs ${isDark ? "text-gray-500" : "text-gray-400"}`}>Avatar</div>
                      )}
                    </div>
                    <div>
                      <div className="text-base font-semibold">{username || user?.username}</div>
                      <div className={`text-sm ${isDark ? "text-gray-400" : "text-gray-500"}`}>{user?.email || "Your profile details update here before saving"}</div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-sm font-medium">Display name</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className={`w-full rounded-xl border px-4 py-3 outline-none transition ${isDark ? "border-gray-600 bg-gray-700 text-white placeholder:text-gray-400 focus:border-gray-500" : "border-gray-300 bg-white text-gray-900 placeholder:text-gray-400 focus:border-gray-400"}`}
                    placeholder="Enter display name"
                  />
                </div>

                <div className={`rounded-xl border p-4 ${isDark ? "border-gray-700 bg-gray-900/40" : "border-gray-200 bg-gray-50"}`}>
                  <div className="flex items-center justify-between text-sm">
                    <span className={isDark ? "text-gray-300" : "text-gray-600"}>Upload progress</span>
                    <span className={isDark ? "text-gray-400" : "text-gray-500"}>{loading ? `${uploadProgress}%` : "Ready"}</span>
                  </div>
                  <div className={`mt-3 h-2 overflow-hidden rounded-full ${isDark ? "bg-gray-700" : "bg-gray-200"}`}>
                    <div className="h-full rounded-full transition-all duration-200" style={{ width: `${loading ? uploadProgress : 0}%`, backgroundColor: accentColor }} />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <motion.button type="submit" disabled={loading} className="rounded-full px-5 py-2.5 text-white disabled:cursor-not-allowed disabled:opacity-70" style={{ backgroundColor: accentColor }} whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}>
                    {loading ? "Saving..." : "Save changes"}
                  </motion.button>
                </div>
              </div>
            </div>
          </form>
        </div>
      </div>
    </Layout>
  );
};

export default UserDetails;
