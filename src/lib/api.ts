import axios from "axios";
import Constants from "expo-constants";
import { supabase } from "./supabase";

const DEV_PORT = 4000;

function getDevHostOrigin(): string | null {
  if (!__DEV__) return null;
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return null;

  const host = hostUri.split(":")[0];
  return host ? `http://${host}:${DEV_PORT}` : null;
}

const resolvedApiUrl = (
  process.env.EXPO_PUBLIC_API_URL ??
  (getDevHostOrigin()
    ? `${getDevHostOrigin()}/api/v1`
    : __DEV__
    ? "http://localhost:4000/api/v1"
    : "")
).trim();

if (!resolvedApiUrl || (!__DEV__ && !resolvedApiUrl.startsWith("https://"))) {
  throw new Error("EXPO_PUBLIC_API_URL must be an https:// URL in release builds");
}

export const API_URL = resolvedApiUrl;

export const api = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(async (config) => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});
