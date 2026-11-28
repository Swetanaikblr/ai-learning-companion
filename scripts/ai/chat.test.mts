// Tests the provider switch's OpenAI-compatible path (Gemini, Groq, Ollama)
// against a local fake server: streaming, refusals and errors. No API key needed.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";

let server: Server;
let lastBody: { model?: string; messages?: { role: string; content: string }[]; stream?: boolean } = {};
let reply: { chunks: string[]; finish: string; status?: number } = { chunks: [], finish: "stop" };

before(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      lastBody = JSON.parse(raw || "{}");
      if (req.url !== "/v1/chat/completions" || reply.status) {
        res.writeHead(reply.status ?? 404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: "model not found" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const c of reply.chunks) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reply.finish }], usage: { prompt_tokens: 12, completion_tokens: 5 } })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.AI_PROVIDER = "ollama";
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.OLLAMA_MODEL = "test-model";
});
after(() => server.close());

const chat = () => import("../../src/lib/ai/chat");

describe("AI provider switch", () => {
  test("uses the chosen provider and model", async () => {
    const { describeChatProvider, isChatConfigured } = await chat();
    assert.equal(isChatConfigured(), true);
    assert.deepEqual(describeChatProvider(), { provider: "ollama", model: "test-model" });
  });

  test("streams text as it arrives and reports usage", async () => {
    const { streamChat } = await chat();
    reply = { chunks: ["Friction ", "slows ", "things down!"], finish: "stop" };
    const pieces: string[] = [];
    const result = await streamChat({
      system: "Be kind.",
      messages: [{ role: "user", content: "What is friction?" }],
      maxTokens: 500,
      onText: (t) => pieces.push(t),
    });
    assert.deepEqual(pieces, ["Friction ", "slows ", "things down!"]);
    assert.equal(result.text, "Friction slows things down!");
    assert.equal(result.stopReason, "end");
    assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 5 });
    assert.equal(lastBody.model, "test-model");
    assert.equal(lastBody.stream, true);
    assert.deepEqual(lastBody.messages?.map((m) => m.role), ["system", "user"]);
  });

  test("maps a safety stop to a refusal", async () => {
    const { streamChat } = await chat();
    reply = { chunks: [], finish: "content_filter" };
    const result = await streamChat({ system: "x", messages: [{ role: "user", content: "hi" }], maxTokens: 100 });
    assert.equal(result.stopReason, "refusal");
  });

  test("reports provider errors without leaking keys", async () => {
    const { streamChat } = await chat();
    reply = { chunks: [], finish: "stop", status: 404 };
    await assert.rejects(streamChat({ system: "x", messages: [{ role: "user", content: "hi" }], maxTokens: 100 }), /ollama returned HTTP 404: .*model not found/);
  });
});
