import React from "react";
import { useNavigate } from "react-router-dom";
import useThemeStore from "../../store/themeStore";
import useLayoutStore from "../../store/layoutStore";

const Setting = () => {
  const { theme, accentColor, setAccentColor, setTheme, compactMode, setCompactMode } = useThemeStore();
  const navigate = useNavigate();
  const { setActiveTab } = useLayoutStore();

  return (
    <div className={`min-h-screen p-6 ${theme === "dark" ? "bg-[#111b21] text-white" : "bg-gray-100 text-gray-900"}`}>
      <div className="mx-auto w-full max-w-3xl">
        <div className="flex justify-end mb-4">
          <button
            onClick={() => {
              setActiveTab("chats");
              navigate("/");
            }}
            aria-label="Close settings"
            title="Back to chats"
            className={`rounded-full p-2 focus:outline-none shadow-sm ${theme === "dark" ? "bg-gray-700 text-white" : "bg-white text-gray-800"}`}
          >
            ✕
          </button>
        </div>
        <div className={`rounded-3xl border p-6 shadow-sm ${theme === "dark" ? "border-gray-700 bg-[#202c33]" : "border-gray-200 bg-white"}`}>
          <div className="mb-6">
            <h1 className="text-3xl font-semibold">Accent colors</h1>
            <p className={`mt-2 text-sm ${theme === "dark" ? "text-gray-300" : "text-gray-600"}`}>
              Pick an accent color for buttons, highlights, and composer actions.
            </p>
          </div>

          <div className={`p-6 rounded-lg border ${theme === "dark" ? "bg-[#111b21]" : "bg-white"}`}>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <div className="text-sm font-medium mb-2">Theme</div>
                <div className="space-y-2">
                  <label className="flex items-center gap-3">
                    <input type="radio" name="theme" value="light" checked={theme === "light"} onChange={() => setTheme("light")} />
                    <span>Light</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input type="radio" name="theme" value="dark" checked={theme === "dark"} onChange={() => setTheme("dark")} />
                    <span>Dark</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="text-sm font-medium mb-2">UI Density</div>
                <div className="space-y-2">
                  <label className="flex items-center gap-3">
                    <input type="radio" name="density" value="comfortable" checked={!compactMode} onChange={() => setCompactMode(false)} />
                    <span>Comfortable</span>
                  </label>
                  <label className="flex items-center gap-3">
                    <input type="radio" name="density" value="compact" checked={compactMode} onChange={() => setCompactMode(true)} />
                    <span>Compact</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <div className="text-sm">Accent preview</div>
              <div className="mt-2">
                <button className="px-3 py-2 rounded text-white" style={{ backgroundColor: accentColor }}>Primary</button>
                <span className="ml-3 text-xs text-gray-500">Current accent color</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Setting
