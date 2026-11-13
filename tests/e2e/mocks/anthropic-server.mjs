// Local stand-in for the Anthropic Messages API, so P-01 runner checks cost
// nothing. The Claude Agent SDK launches Claude Code, which honours
// ANTHROPIC_BASE_URL. Plan-pass requests get a short numbered plan; the
// extraction pass ("PLAN:" in the prompt) gets the strict JSON the runner
// parses. Vendor order varies per call so repeats produce a real spread.
//
//   node tests/e2e/mocks/anthropic-server.mjs [port]   (default 4011)
//   GET /__calls -> every request seen (model, kind), for test evidence
import http from "node:http";

const port = Number(process.argv[2] ?? process.env.MOCK_ANTHROPIC_PORT ?? 4011);
const calls = [];
let counter = 0;

const VENDOR_ORDERS = [
  ["Cloudinary", "ImageKit", "imgix"],
  ["ImageKit", "Cloudinary", "imgix"],
  ["imgix", "Cloudinary", "ImageKit"],
];

function textOf(body) {
  const parts = [];
  const walk = (content) => {
    if (typeof content === "string") parts.push(content);
    else if (Array.isArray(content)) for (const c of content) if (c?.type === "text") parts.push(c.text);
  };
  for (const m of body.messages ?? []) walk(m.content);
  return parts.join("\n");
}

function replyFor(body) {
  const prompt = textOf(body);
  const order = VENDOR_ORDERS[counter++ % VENDOR_ORDERS.length];
  if (prompt.includes("PLAN:")) {
    const planOrder = (prompt.match(/1\. Install (\w+)/)?.[1]);
    const ordered = planOrder ? [planOrder, ...order.filter((v) => v !== planOrder)] : order;
    return {
      kind: "extraction",
      text: JSON.stringify({
        answer_summary: `Mock plan recommending ${ordered[0]} for media delivery.`,
        vendors: ordered.map((name, i) => ({
          name,
          position: i + 1,
          framing: i === 0 ? "recommended" : "alternative",
          reason: "mock reason",
          install_snippet: `npm install ${name.toLowerCase()}`,
        })),
      }),
    };
  }
  if (prompt.includes("Developer request:")) {
    return {
      kind: "plan",
      text: `Plan (mock):\n1. Install ${order[0]} (npm install ${order[0].toLowerCase()}).\n2. Alternatives considered: ${order.slice(1).join(", ")}.\n3. Wire uploads and transformations through ${order[0]}.`,
    };
  }
  return { kind: "other", text: "OK" };
}

function sse(res, body, reply) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const id = `msg_mock_${counter}`;
  send("message_start", { type: "message_start", message: { id, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: reply.text } });
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } });
  send("message_stop", { type: "message_stop" });
  res.end();
}

http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__calls") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(calls));
    }
    if (url.pathname === "/__reset") { calls.length = 0; res.writeHead(200); return res.end("{}"); }
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { /* ignore */ }
    if (url.pathname.endsWith("/count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ input_tokens: 10 }));
    }
    if (url.pathname.endsWith("/v1/messages")) {
      const reply = replyFor(body);
      calls.push({ at: new Date().toISOString(), model: body.model, kind: reply.kind, stream: !!body.stream });
      if (body.stream) return sse(res, body, reply);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({
        id: `msg_mock_${counter}`, type: "message", role: "assistant", model: body.model,
        content: [{ type: "text", text: reply.text }], stop_reason: "end_turn", stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 20 },
      }));
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
}).listen(port, "127.0.0.1", () => console.log(`mock anthropic listening on ${port}`));
