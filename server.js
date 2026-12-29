const express = require("express");
const path = require("path");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const SYSTEM = "You are Swift GPT, a friendly, helpful assistant. Keep answers short unless asked for more. Be honest when you don't know something.";

app.post("/api/chat", async (req, res) => {
  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const history = Array.isArray(req.body.messages) ? req.body.messages.slice(-6) : [];
  const chat = history.map(m => m.role + ": " + m.content).join("\n").slice(-1500);

  const url = new URL("https://apisite.junex.space/api/ai/gpt");
  url.searchParams.set("q", SYSTEM + "\n\n" + chat + "\nassistant:");
  url.searchParams.set("apikey", process.env.JUNEX_API_KEY || "");

  try {
    const r = await fetch(url);
    const data = await r.json();
    if (!data.status || !data.result) throw new Error("No reply");

    res.setHeader("Content-Type", "text/event-stream");
    res.write("data: " + JSON.stringify({ choices: [{ delta: { content: data.result } }] }) + "\n\n");
    res.end("data: [DONE]\n\n");
  } catch (e) {
    res.status(502).json({ error: "The AI service did not reply." });
  }
});

app.listen(process.env.PORT || 3000);