const API_BASE = (
  import.meta.env.VITE_API_URL || "http://localhost:5173"
    ? import.meta.env.VITE_API_URL || "http://localhost:5000/api"
    : "http://localhost:5000/api"
).replace(/\/+$/, "");

export async function apiRequest(path, options = {}, token = null) {
  const isFormData = options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { "Content-Type": "application/json" }),
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const res = await fetch(`${API_BASE}${normalizedPath}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}