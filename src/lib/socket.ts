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
let pendingSocketPromise: Promise<Socket> | null = null;
let socketGeneration = 0;

export const getSocket = async (): Promise<Socket> => {
  if (socket?.connected) return socket;

  if (socket && socket.active) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      socket.auth = { token };
    }
    return socket;
  }

  if (pendingSocketPromise) return pendingSocketPromise;

  const gen = socketGeneration;
  const createdPromise: Promise<Socket> = (async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;

    if (gen !== socketGeneration) {
      return (
        socket ??
        io(SOCKET_URL, {
          autoConnect: false,
          transports: ["websocket"],
        })
      );
    }

    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
    }

    const nextSocket = io(SOCKET_URL, {
      auth: { token },
      transports: ["websocket"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1500,
    });

    socket = nextSocket;
    return nextSocket;
  })().finally(() => {
    if (pendingSocketPromise === createdPromise) {
      pendingSocketPromise = null;
    }
  });

  pendingSocketPromise = createdPromise;
  return createdPromise;
};

export const disconnectSocket = () => {
  socketGeneration += 1;
  pendingSocketPromise = null;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
};
