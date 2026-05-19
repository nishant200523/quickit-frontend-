import axiosInstance from "./url.service";

export const transcribeVoiceBlob = async (audioBlob) => {
  const formData = new FormData();
  formData.append("audio", audioBlob, "voice-note.webm");

  const { data } = await axiosInstance.post("/ai/transcribe", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

  return data?.data?.transcript || "";
};

export const enhanceVoiceText = async (text, style) => {
  const { data } = await axiosInstance.post("/ai/enhance", {
    text,
    style,
  });

  return data?.data?.enhancedText || text;
};