const express = require("express");
const path = require("path");

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const SYSTEM = "You are Swift GPT, a friendly, fast, helpful assistant. Keep answers short unless asked for more. Be honest when you don't know something. Ask a quick question when a request is unclear. Use a warm, casual tone.";

app.post("/api/chat", async (req, res) => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "The server has no OPENAI_API_KEY set." });
  }

  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const history = Array.isArray(req.body.messages) ? req.body.messages.slice(-30) : [];
  const controller = new AbortController();
  res.on("close", () => controller.abort());

  try {
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        stream: true,
        temperature: 0.7,
        messages: [{ role: "system", content: SYSTEM }, ...history],
      }),
    });

    if (!upstream.ok) {
      let message = "OpenAI error " + upstream.status;
      try {
        const body = await upstream.json();
        message = body.error.message || message;
      } catch (e) {}
      return res.status(upstream.status).json({ error: message });
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");

    const reader = upstream.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ error: "Could not reach OpenAI." });
    } else {
      res.end();
    }
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log("Swift GPT running on port " + port));