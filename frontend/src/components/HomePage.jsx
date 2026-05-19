import React, { useEffect, useState } from "react";
import Layout from "./Layout";
import { motion } from "framer-motion";
import ChatList from "../pages/chatSection/ChatList";
import { getAllUsers } from "../services/user.service";
import { getSocket } from "../services/chat.service";

const HomePage = () => {

  const [allUsers, setAllUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const getAllUser = async () => {
    setLoading(true);
    try {
      const result = await getAllUsers();
      if (result.status === "success") {
        setAllUsers(result.data);
      }
    } catch (error) {
      console.log(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getAllUser();
  }, [])

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handleConversationDeleted = () => {
      getAllUser();
    };

    socket.on("conversation_deleted", handleConversationDeleted);

    return () => {
      socket.off("conversation_deleted", handleConversationDeleted);
    };
  }, []);

  //console.log(allUsers)

  return (
    <Layout>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5 }}
        className="h-full"
      >
        <ChatList contacts={allUsers} loading={loading} />
      </motion.div>
    </Layout>
  );
};

export default HomePage;
