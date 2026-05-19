import { io } from "socket.io-client";
import useUserStore from "../store/useUserStore";

let socket = null;
let disconnectTimer = null;

export const initializeSocket = () => {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
    disconnectTimer = null;
  }

  if (socket) return socket;

  const BACKEND_URL = process.env.REACT_APP_API_URL;

  socket = io(BACKEND_URL, {
    withCredentials: true,
    transports: ["websocket", "polling"],
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
  });

  //connection event
  socket.on("connect", () => {
    console.log("socket connected", socket.id);
    const currentUser = useUserStore.getState().user;
    if (currentUser?._id) {
      socket.emit("user_connected", currentUser._id);
    }
  });

  socket.on("connect_error", (error) => {
    console.error("socket connection error", error);
  });

  //disconnect event
  socket.on("disconnect", (reason) => {
    console.log("socket disconnected", reason);
  });

  return socket;
};

export const getSocket = () => {
  if (!socket) {
    return initializeSocket();
  }
  return socket;
};

export const disconnectSocket = () => {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer);
  }

  disconnectTimer = setTimeout(() => {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
    disconnectTimer = null;
  }, 250);
};
