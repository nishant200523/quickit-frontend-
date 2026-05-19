import React, { useEffect } from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { ToastContainer } from "react-toastify";
import Login from "./pages/user-login/Login";
import "./App.css";
import "react-toastify/dist/ReactToastify.css";
import { ProtectedRoute, PublicRoute } from "./Protected";
import HomePage from "./components/HomePage";
import UserDetails from "./components/UserDetails";
import Status from "./pages/StatusSection/Status";
import Setting from "./pages/SettingSection/Setting";
import useUserStore from "./store/useUserStore";
import { disconnectSocket, initializeSocket } from "./services/chat.service";
import { useChatStore } from "./store/chatStore";
import { initializeE2E } from "./services/e2e.service";

function App() {
  const user = useUserStore((state) => state.user);
  const setCurrentUser = useChatStore((state) => state.setCurrentUser);
  const initSocketListeners = useChatStore((state) => state.initSocketListeners);
  const cleanup = useChatStore((state) => state.cleanup);


  useEffect(()=>{
    if(user?._id){
      const socket = initializeSocket();


      if(socket) {
        setCurrentUser(user);

        initSocketListeners();
      }

      initializeE2E().catch((error) => {
        console.warn("[E2E Init] Automatic initialization failed:", error);
      });

    }

    return ()=>{
      cleanup();
      disconnectSocket();
    }
  },[user,setCurrentUser,initSocketListeners,cleanup])
  return (
    <>
      <ToastContainer position="top-right" autoClose={3000} />
      <Router>
        <Routes>
          <Route element={<PublicRoute />}>
            <Route path="/user-login" element={<Login />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/user-profile" element={<UserDetails />} />
            <Route path="/status" element={<Status />} />
            <Route path="/setting" element={<Setting />} />
          </Route>
        </Routes>
      </Router>
    </>
  );
}

export default App;
