import Constants from "expo-constants";
import { io, type Socket } from "socket.io-client";
import { supabase } from "./supabase";

const DEV_PORT = 4000;

function getDevHostOrigin(): string | null {
  if (!__DEV__) return null;
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;

  const host = hostUri.split(":")[0];
  return host ? `http://${host}:${DEV_PORT}` : null;
}

export const SOCKET_URL =
  process.env.EXPO_PUBLIC_SOCKET_URL ??
  getDevHostOrigin() ??
  "http://localhost:4000";

let socket: Socket | null = null;

export const getSocket = async (): Promise<Socket> => {
  if (socket?.connected) return socket;

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ["websocket"],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
  });

  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};