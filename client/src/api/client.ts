import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? ""
});

/** For public pages (e.g. owner consent signing): no admin token, no sign-out on errors. */
export const publicApi = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? ""
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("adminToken");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(undefined, (error) => {
  const status = error.response?.status;
  const url: string = error.config?.url ?? "";
  // Session is no longer valid (expired token, deactivated account or mosque): sign out.
  const sessionInvalid = status === 401 || (status === 403 && url.endsWith("/api/admin/me"));
  if (sessionInvalid && !url.endsWith("/api/admin/auth/login") && localStorage.getItem("adminToken")) {
    localStorage.removeItem("adminToken");
    window.location.assign("/login");
  }
  return Promise.reject(error);
});

export type Paged<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export async function uploadImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post<{ url: string }>("/api/admin/uploads", form);
  return data.url;
}
