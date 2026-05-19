import axios from "axios";
const apiBaseUrl = process.env.REACT_APP_API_URL || "http://localhost:8000";
const apiUrl = `${apiBaseUrl}/api`;

const axiosInstance = axios.create({
  baseURL: apiUrl,
  withCredentials: true,
});

export default axiosInstance;
