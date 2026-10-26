#!/usr/bin/env tsx
// One-off diagnostic: calls every model in lib/openrouter.ts's OPENROUTER_MODELS
// with a trivial prompt to see which ones actually respond vs error out.
import fs from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { OPENROUTER_MODELS } from "../lib/openrouter";

if (fs.existsSync(path.join(process.cwd(), ".env.local"))) {
  const envContent = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8");
  envContent.split("\n").forEach((line) => {
    const [key, ...rest] = line.split("=");
    if (key && key.trim() && !key.startsWith("#")) {
      process.env[key.trim()] = rest.join("=").trim();
    }
  });
}

const client = new OpenAI({ apiKey: process.env.OPENROUTER_API_KEY, baseURL: "https://openrouter.ai/api/v1" });

async function main() {
  for (const [agentId, model] of Object.entries(OPENROUTER_MODELS)) {
    try {
      const res = await client.chat.completions.create({
        model,
        max_tokens: 20,
        messages: [{ role: "user", content: "Say OK." }],
      });
      console.log(`OK   ${agentId.padEnd(20)} ${model.padEnd(35)} -> ${res.choices[0]?.message?.content?.trim()}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.log(`FAIL ${agentId.padEnd(20)} ${model.padEnd(35)} -> ${message}`);
    }
  }
}

main();
