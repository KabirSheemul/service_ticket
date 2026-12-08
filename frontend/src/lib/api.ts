export type ApiErrorBody = {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

export async function api<T>(
  path: string,
  init?: RequestInit & { body?: unknown },
): Promise<T> {
  const headers = new Headers(init?.headers);
  let body = init?.body;
  if (body !== undefined && body !== null && typeof body !== "string") {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    body = JSON.stringify(body);
  }

  const response = await fetch(path.startsWith("/") ? path : `/${path}`, {
    ...init,
    credentials: "include",
    headers,
    body: body as BodyInit | undefined,
  });

  const data: unknown = await response.json();
  if (!response.ok) {
    throw data as ApiErrorBody;
  }
  return data as T;
}