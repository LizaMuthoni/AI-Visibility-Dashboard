// POST /api/mcp - a Model Context Protocol server (Streamable HTTP
// transport, stateless - no Mcp-Session-Id needed since every call is
// fully self-contained given its bearer token, so there's no server-side
// session state to track between requests). This is the reverse of
// AgentSq Sandbox (app/agentsq-sandbox - pushes a prompt OUT to a client's
// own LLM): it lets a client's own Claude Desktop, Claude.ai, ChatGPT
// connector, or Cursor pull AgentSq's data IN as a tool, scoped to
// their category via the same personal-access-token pattern as VS Code's
// Connect Tools (see /api/integrations/mcp/token).
import { NextRequest, NextResponse } from "next/server";
import { MCP_TOOLS, MCP_EXPENSIVE_TOOLS, describeMcpToolCall, callMcpTool } from "@/lib/mcpTools";
import { MCP_INSTRUCTIONS } from "@/lib/mcpOutput";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROTOCOL_VERSION = "2025-06-18";

async function resolveCategoryFromBearer(req: NextRequest): Promise<{ category: string; tokenId: string } | null> {
  // Some MCP clients (notably Claude's simplified "Add custom connector"
  // dialog) only expose a URL field and attempt OAuth auto-registration
  // against any server that isn't already authenticated, with no option to
  // send a plain Authorization header or skip auth. Accepting the token as
  // a ?token= query param on the same URL sidesteps that entirely - there's
  // no auth flow for the client to probe, it's just part of the URL.
  const bearer =
    req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? req.nextUrl.searchParams.get("token") ?? undefined;
  if (!bearer) return null;
  const { getIssuedToken } = await import("@/lib/supabase");
  return getIssuedToken("mcp", bearer);
}

function rpcResult(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
}

/** JSON-RPC errors are conveyed in the response body, not the HTTP status,
 *  except for transport-level failures (malformed body) and auth, which
 *  the MCP spec explicitly says should use real HTTP status codes. */
function rpcError(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status });
}

export async function GET() {
  // No server-initiated streams to offer - a server without that need can
  // simply 405 GET per the Streamable HTTP transport spec.
  return NextResponse.json({ error: "This MCP server only supports POST." }, { status: 405 });
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return rpcError(null, -32700, "Parse error", 400);
  }

  const id = body.id;
  const method = typeof body.method === "string" ? body.method : undefined;
  const params = (body.params as Record<string, unknown>) ?? {};

  if (!method) return rpcError(id, -32600, "Invalid Request", 400);

  // Notifications (no "id") don't get a JSON-RPC response body - just an
  // empty acknowledgement.
  if (method.startsWith("notifications/")) {
    return new NextResponse(null, { status: 202 });
  }

  if (method === "initialize") {
    // No auth failure on a bad/missing token here on purpose - lets a
    // connector's UI get past setup and show a clear "invalid token" error
    // on the first real tool call below, instead of failing to even
    // initialize. Still counts as "connected" for a valid token, since
    // initialize is the literal handshake proving the client reached us.
    const issued = await resolveCategoryFromBearer(req);
    if (issued) {
      const { touchIntegrationUsage } = await import("@/lib/supabase");
      touchIntegrationUsage(issued.category, "mcp").catch(() => {});
    }
    return rpcResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: "agentsq", version: "1.0.0" },
      instructions: MCP_INSTRUCTIONS,
    });
  }

  if (method === "ping") return rpcResult(id, {});
  if (method === "resources/list") return rpcResult(id, { resources: [] });
  if (method === "prompts/list") return rpcResult(id, { prompts: [] });
  if (method === "tools/list") return rpcResult(id, { tools: MCP_TOOLS });

  if (method === "tools/call") {
    const issued = await resolveCategoryFromBearer(req);
    if (!issued) return rpcError(id, -32001, "Invalid or missing bearer token", 401);
    const { category } = issued;

    const { touchIntegrationUsage, checkMcpMinuteRateLimit, checkMcpHourlyRateLimit, logMcpUsage, truncateMcpPreview } = await import(
      "@/lib/supabase"
    );
    touchIntegrationUsage(category, "mcp").catch(() => {});

    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments as Record<string, unknown>) ?? {};

    const minuteLimit = await checkMcpMinuteRateLimit(category);
    if (!minuteLimit.allowed) {
      return rpcError(id, -32003, `Rate limit exceeded - try again in ${minuteLimit.retryAfterSeconds}s`, 429);
    }
    if (MCP_EXPENSIVE_TOOLS.has(name)) {
      const hourlyLimit = await checkMcpHourlyRateLimit(category);
      if (!hourlyLimit.allowed) {
        return rpcError(id, -32003, `Hourly limit for ${name} exceeded - try again in ${hourlyLimit.retryAfterSeconds}s`, 429);
      }
    }

    logMcpUsage(category, name, truncateMcpPreview(describeMcpToolCall(name, args) ?? name)).catch(() => {});

    const result = await callMcpTool(category, name, args, issued.tokenId);
    return rpcResult(id, result);
  }

  return rpcError(id, -32601, `Method not found: ${method}`);
}
