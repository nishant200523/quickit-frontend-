import React, { useEffect, useMemo, useState, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import useThemeStore from "../store/themeStore";
import useUserStore from "../store/useUserStore";
import useLayoutStore from "../store/layoutStore";
import { TbMessage2Heart, TbUserCircle } from "react-icons/tb";
import { motion } from "framer-motion";
import { MdOutlineRadioButtonChecked } from "react-icons/md";
import { FaCog, FaMoon, FaPalette, FaSun, FaSignOutAlt } from "react-icons/fa";
import { disconnectSocket, getSocket } from "../services/chat.service";
import { getStatuses } from "../services/status.service";

const Sidebar = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [statusHasUnread, setStatusHasUnread] = useState(false);
  const settingsMenuRef = useRef(null);
  const drawerRef = useRef(null);
  const { theme, setTheme } = useThemeStore();
  const { user, logout } = useUserStore();
  const { activeTab, setActiveTab, selectedContact } = useLayoutStore();

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (location.pathname === "/") {
      setActiveTab("chats");
    } else if (location.pathname === "/status") {
      setActiveTab("status");
    } else if (location.pathname === "/user-profile") {
      setActiveTab("profile");
    } else if (location.pathname === "/setting") {
      setActiveTab("setting");
    }
  }, [location, setActiveTab]);

  // Close settings menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(event.target)) {
        setShowSettingsMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [showAccentPicker, setShowAccentPicker] = useState(false);
  const { accentColor, setAccentColor } = useThemeStore();

  const refreshStatusUnread = async () => {
    if (!user?._id) return;

    try {
      const response = await getStatuses();
      const statuses = response?.data || [];
      const grouped = new Map();

      statuses.forEach((status) => {
        const ownerId = status.user?._id;
        if (!ownerId || ownerId === user._id) return;
        const existing = grouped.get(ownerId);
        const nextStatuses = existing ? [...existing, status] : [status];
        grouped.set(ownerId, nextStatuses);
      });

      const unreadExists = Array.from(grouped.values()).some((ownerStatuses) => {
        const latest = ownerStatuses.sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt)).at(-1);
        return latest && !latest.viewers?.some((viewer) => viewer?._id === user._id);
      });

      setStatusHasUnread(unreadExists);
    } catch (error) {
      console.error(error);
    }
  };

  useEffect(() => {
    refreshStatusUnread();
    const socket = getSocket();
    if (!socket) return undefined;

    const handleRefresh = () => refreshStatusUnread();
    socket.on("new_status", handleRefresh);
    socket.on("status_deleted", handleRefresh);

    return () => {
      socket.off("new_status", handleRefresh);
      socket.off("status_deleted", handleRefresh);
    };
  }, [user?._id]);

  const ACCENT_COLORS = [
    { name: "Amber", value: "#f59e0b" },
    { name: "Blue", value: "#3b82f6" },
    { name: "Emerald", value: "#10b981" },
    { name: "Rose", value: "#f43f5e" },
    { name: "Violet", value: "#8b5cf6" },
    { name: "Cyan", value: "#06b6d4" },
  ];

  const handleLogout = () => {
    disconnectSocket();
    logout();
    navigate("/login");
  };

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  const navButtonClass = (tabName) => {
    const isActive = activeTab === tabName;
    return `relative flex items-center justify-center rounded-full transition-all duration-200 ${
      isMobile ? "h-11 w-11" : "h-12 w-12"
    } ${
      isActive
        ? "shadow-lg ring-2 ring-offset-2"
        : theme === "dark"
        ? "hover:bg-gray-700"
        : "hover:bg-gray-200"
    }`;
  };

  const activeButtonStyle = (tabName) =>
    activeTab === tabName ? { backgroundColor: accentColor, color: "white", boxShadow: `0 0 0 2px ${accentColor}66` } : {};

  const MobileToggleButton = (
    <motion.button
      onClick={() => setShowMobileDrawer((current) => !current)}
      className={`fixed bottom-4 left-4 z-50 flex h-12 w-12 items-center justify-center rounded-full border shadow-xl ${theme === "dark" ? "border-gray-700 bg-gray-800 text-white" : "border-gray-200 bg-white text-gray-800"}`}
      style={{ boxShadow: `0 10px 30px ${theme === "dark" ? "rgba(0,0,0,0.35)" : "rgba(0,0,0,0.12)"}` }}
      whileHover={{ scale: 1.04 }}
      whileTap={{ scale: 0.96 }}
      aria-label="Open sidebar"
    >
      <FaCog className="h-5 w-5" />
    </motion.button>
  );

  const SidebarContent = (
    <>
      <Link to="/" className={`${navButtonClass("chats")} ${isMobile ? "" : "mb-8"}`} style={activeButtonStyle("chats")}>
        <TbMessage2Heart className="h-6 w-6" />
      </Link>

      <Link to="/status" className={`${navButtonClass("status")} ${isMobile ? "" : "mb-8"}`} style={activeButtonStyle("status")}>
        <span className="relative flex items-center justify-center">
          <MdOutlineRadioButtonChecked className="h-6 w-6" />
          {statusHasUnread && (
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border border-white bg-red-500" aria-label="Unread statuses" />
          )}
        </span>
      </Link>

      {!isMobile && <div className="flex-grow" />}

      <Link to="/user-profile" className={`${navButtonClass("profile")} ${isMobile ? "" : "mb-8"} focus:outline-none`} style={activeButtonStyle("profile")}>
        {user?.profilePicture ? (
          <img
            src={user?.profilePicture}
            alt="user"
            className="h-6 w-6 rounded-full object-cover"
          />
        ) : (
          <TbUserCircle
            className="h-6 w-6"
          />
        )}
      </Link>

      {/* Settings Icon with Dropdown */}
      <div className={`${isMobile ? "" : "mb-8"} relative`} ref={settingsMenuRef}>
        <button
          onClick={() => setShowSettingsMenu(!showSettingsMenu)}
          className={`${navButtonClass("setting")} focus:outline-none`}
          style={activeButtonStyle("setting")}
        >
          <FaCog
            className="h-6 w-6"
          />
        </button>

        {/* Settings Dropdown Menu */}
        {showSettingsMenu && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className={`absolute ${
              isMobile ? "bottom-full mb-2 right-0" : "left-full ml-2 bottom-0"
            } w-56 rounded-lg shadow-xl ${
              theme === "dark"
                ? "bg-gray-800 border border-gray-700"
                : "bg-white border border-gray-200"
            } py-2 z-50`}
          >
            {/* User Info */}
            <div className={`px-4 py-3 border-b ${theme === "dark" ? "border-gray-700" : "border-gray-200"}`}>
              <div className="flex items-center space-x-3">
                {user?.profilePicture ? (
                  <img
                    src={user.profilePicture}
                    alt="user"
                    className="h-10 w-10 rounded-full"
                  />
                ) : (
                  <TbUserCircle className="h-10 w-10 text-gray-400" />
                )}
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium truncate ${theme === "dark" ? "text-white" : "text-gray-900"}`}>
                    {user?.username || "User"}
                  </p>
                  <p className={`text-xs truncate ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}>
                    {user?.email || ""}
                  </p>
                </div>
              </div>
            </div>

            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className={`w-full px-4 py-3 flex items-center space-x-3 ${
                theme === "dark"
                  ? "hover:bg-gray-700 text-gray-200"
                  : "hover:bg-gray-100 text-gray-700"
              } transition-colors`}
            >
              {theme === "dark" ? (
                <FaSun className="h-5 w-5 text-yellow-400" />
              ) : (
                <FaMoon className="h-5 w-5 text-blue-500" />
              )}
              <span className="text-sm font-medium">
                {theme === "dark" ? "Light Mode" : "Dark Mode"}
              </span>
            </button>

            {/* Accent Colors (inline panel) */}
            {!showAccentPicker ? (
              <button
                onClick={() => setShowAccentPicker(true)}
                className={`w-full px-4 py-3 flex items-center space-x-3 border-t ${
                  theme === "dark" ? "border-gray-700 hover:bg-gray-700 text-gray-200" : "border-gray-200 hover:bg-gray-100 text-gray-700"
                } transition-colors`}
              >
                <FaPalette className="h-5 w-5" />
                <span className="text-sm font-medium">Accent colors</span>
              </button>
            ) : (
              <div className={`px-4 py-3 border-t ${theme === "dark" ? "border-gray-700" : "border-gray-200"}`}>
                <div className="flex items-center justify-between mb-3">
                  <div className="text-sm font-medium">Accent colors</div>
                  <button className="text-sm text-gray-400" onClick={() => setShowAccentPicker(false)} aria-label="Back">Back</button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ACCENT_COLORS.map((accent) => (
                    <button
                      key={accent.value}
                      onClick={() => setAccentColor(accent.value)}
                      className={`rounded-lg p-2 flex items-center justify-between gap-3 text-left transition ${accent.value === accentColor ? "scale-105" : "hover:scale-102"}`}
                      style={{ boxShadow: accent.value === accentColor ? `0 0 0 2px ${accent.value} inset` : "none" }}
                    >
                      <div className="text-xs font-semibold">{accent.name}</div>
                      <span className="h-6 w-6 rounded-full border" style={{ backgroundColor: accent.value }} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Logout */}
            <button
              onClick={handleLogout}
              className={`w-full px-4 py-3 flex items-center space-x-3 border-t ${
                theme === "dark"
                  ? "border-gray-700 hover:bg-red-900/20 text-red-400"
                  : "border-gray-200 hover:bg-red-50 text-red-600"
              } transition-colors`}
            >
              <FaSignOutAlt className="h-5 w-5" />
              <span className="text-sm font-medium">Logout</span>
            </button>
          </motion.div>
        )}
      </div>
    </>
  );

  if (isMobile) {
    return (
      <>
        {MobileToggleButton}
        {showMobileDrawer && (
          <div className="fixed inset-0 z-40 bg-black/45" onClick={() => setShowMobileDrawer(false)}>
            <motion.div
              ref={drawerRef}
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: "tween", duration: 0.18 }}
              className={`absolute bottom-0 left-0 top-0 w-72 border-r p-4 shadow-2xl ${theme === "dark" ? "border-gray-700 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-900"}`}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold">Menu</div>
                  <div className={`text-xs ${theme === "dark" ? "text-gray-400" : "text-gray-500"}`}>Quick navigation</div>
                </div>
                <button onClick={() => setShowMobileDrawer(false)} className={`rounded-full px-3 py-2 text-sm ${theme === "dark" ? "bg-gray-800" : "bg-gray-100"}`}>
                  Close
                </button>
              </div>

              <div className="flex flex-col gap-3">{SidebarContent}</div>

              <div className="mt-6 border-t pt-4">
                <button
                  onClick={handleLogout}
                  className={`w-full rounded-xl px-4 py-3 text-left text-sm font-medium ${theme === "dark" ? "bg-red-900/20 text-red-300" : "bg-red-50 text-red-600"}`}
                >
                  Logout
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className={`${
        isMobile
          ? "fixed bottom-0 left-0 right-0 h-16"
          : "w-16 h-screen border-r-2"
      }
      ${
        theme === "dark"
          ? "bg-gray-800 border-gray-600"
          : "bg-[rgb(239,242,254)] border-gray-300"
      }

      bg-opacity-90 flex items-center py-4 shadow-lg
      ${isMobile ? "flex-row justify-around" : "flex-col justify-between"}
      
      `}
    >
      {SidebarContent}
    </motion.div>
  );
};

export default Sidebar;
