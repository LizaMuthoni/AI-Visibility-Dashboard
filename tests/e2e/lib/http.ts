// fetch wrapper that logs in through the app's normal /api/auth/login
// route, keeps the httpOnly session cookies, and captures every response
// for the secret-leak scan.
import { Agent, fetch as undiciFetch } from "undici";
import { env } from "./env";

// No connection reuse: the scenario tests block the event loop for ~40s in
// spawnSync (runner subprocesses); next dev closes idle sockets after ~5s,
// and a pooled socket would then be reused after the server closed it.
const noKeepAlive = new Agent({ pipelining: 0 });
import { capture } from "./secrets";

export interface ApiResult<T = any> { status: number; body: T; text: string }

export class AppClient {
  private cookies = new Map<string, string>();
  constructor(readonly label: string, private bearer?: string) {}

  static baseUrl(): string {
    return env("E2E_BASE_URL").replace(/\/+$/, "");
  }

  static async login(label: string, email: string, password: string): Promise<AppClient> {
    const client = new AppClient(label);
    const res = await client.request("POST", "/api/auth/login", { identifier: email, password }, { captureBody: false });
    if (res.status !== 200) throw new Error(`Login failed for ${label}: HTTP ${res.status} ${res.body?.error ?? ""}`);
    return client;
  }

  static withBearer(label: string, token: string): AppClient {
    return new AppClient(label, token);
  }

  async request<T = any>(
    method: string,
    pathname: string,
    body?: unknown,
    opts: { captureBody?: boolean; headers?: Record<string, string> } = {}
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (this.bearer) headers.authorization = `Bearer ${this.bearer}`;
    const res = await undiciFetch(AppClient.baseUrl() + pathname, {
      dispatcher: noKeepAlive,
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const idx = pair.indexOf("=");
      this.cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
    }
    const text = await res.text();
    if (opts.captureBody !== false) capture(`${this.label} ${method} ${pathname} -> ${res.status}`, text);
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch { /* non-JSON */ }
    return { status: res.status, body: parsed as T, text };
  }

  get = <T = any>(p: string) => this.request<T>("GET", p);
  post = <T = any>(p: string, b?: unknown) => this.request<T>("POST", p, b ?? {});
  put = <T = any>(p: string, b?: unknown) => this.request<T>("PUT", p, b ?? {});
  del = <T = any>(p: string, b?: unknown) => this.request<T>("DELETE", p, b ?? {});
}
