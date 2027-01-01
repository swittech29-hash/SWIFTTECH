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

  // This API takes text in the link, so only recent messages are sent
  const history = Array.isArray(req.body.messages) ? req.body.messages.slice(-6) : [];
  const chat = history.map(m => m.role + ": " + m.content).join("\n").slice(-1500);

  const url = new URL("https://obitotechapis.devs.surf/ai/chat");
  url.searchParams.set("prompt", SYSTEM + "\n\n" + chat + "\nassistant:");

  if (req.body.model === "groq") {
    url.pathname = "/ai/groq";
    url.search = "";
    url.searchParams.set("q", SYSTEM + " Do not use tables.\n\n" + chat + "\nassistant:");
    url.searchParams.set("model", "openai/gpt-oss-20b");
  }

  const last = history.length ? String(history[history.length - 1].content) : "";
  if (last.startsWith("/deep ")) {
    url.pathname = "/ai/compound";
    url.search = "";
    url.searchParams.set("q", last.slice(6, 1500) + "\nUse short paragraphs and lists, no tables.");
  }

  const ask = async target => {
    const r = await fetch(target, { signal: AbortSignal.timeout(60000) });
    const data = await r.json();
    const answer = data.result && data.result.response;
    if (!data.status || !answer) throw new Error("No reply");
    return answer;
  };

  try {
    let answer;
    if (last.startsWith("/weather ")) {
      const w = new URL("https://obitotechapis.devs.surf/tools/weather");
      w.searchParams.set("city", last.slice(9).split("\n")[0].trim());
      const d = await (await fetch(w, { signal: AbortSignal.timeout(30000) })).json();
      if (!d.status) throw new Error("No weather");
      const { location: l, current: c, today: t, tomorrow: m, requested_city } = d.result;
      answer = [
        "**Weather for " + requested_city + ", " + l.country + "**",
        "Now: " + c.temp_C + "°C (feels " + c.feels_like_C + "°C), " + c.description,
        "Humidity " + c.humidity + "%, wind " + c.wind_kmph + " km/h " + c.wind_dir,
        "Today (" + t.date + "): " + t.min_C + "–" + t.max_C + "°C",
        "Tomorrow (" + m.date + "): " + m.min_C + "–" + m.max_C + "°C",
      ].join("\n");
    } else if (last.startsWith("/define ")) {
      const u = new URL("https://obitotechapis.devs.surf/tools/dictionary");
      u.searchParams.set("word", last.slice(8).split("\n")[0].trim());
      const d = await (await fetch(u, { signal: AbortSignal.timeout(30000) })).json();
      if (!d.status) {
        answer = "I couldn't find that word. Check the spelling.";
      } else {
        const { word, phonetic, meaning } = d.result;
        answer = [
          "**" + word + "** " + (phonetic || "") + " (" + meaning.partOfSpeech + ")",
          ...meaning.definitions.map((x, i) => i + 1 + ". " + x),
        ].join("\n");
      }
    } else try {
      answer = await ask(url);
    } catch (e) {
      // Backup for Standard only: same kind of reply, different address
      if (url.pathname !== "/ai/chat") throw e;
      url.pathname = "/ai/gpt";
      answer = await ask(url);
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.write("data: " + JSON.stringify({ choices: [{ delta: { content: answer } }] }) + "\n\n");
    res.end("data: [DONE]\n\n");
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ error: "The AI service did not reply. Try again." });
  }
});

app.post("/api/videos", async (req, res) => {
  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const url = new URL("https://obitotechapis.devs.surf/api/search");
  url.searchParams.set("q", String(req.body.prompt || "").slice(0, 200));
  url.searchParams.set("type", "video");
  url.searchParams.set("limit", "8");

  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const data = await r.json();
    const videos = data.result.results
      .filter(v => /^[\w-]{11}$/.test(v.video_id))
      .slice(0, 8)
      .map(v => ({ id: v.video_id, title: v.title, channel: v.channel, duration: v.duration }));
    if (!videos.length) throw new Error("No videos");
    res.json({ videos });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ error: "Could not find videos. Try other words." });
  }
});

app.post("/api/song", async (req, res) => {
  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const input = String(req.body.prompt || "").trim().slice(0, 200);
  const get = async url => (await fetch(url, { signal: AbortSignal.timeout(30000) })).json();

  try {
    // Accept a video ID or YouTube link; otherwise search by name and take the first result
    const match = input.match(/(?:v=|youtu\.be\/|^)([\w-]{11})(?:[&?]|$)/);
    let id = match && match[1];
    if (!id) {
      const search = new URL("https://obitotechapis.devs.surf/api/search");
      search.searchParams.set("q", input);
      search.searchParams.set("type", "video");
      search.searchParams.set("limit", "1");
      id = (await get(search)).result.results[0].video_id;
    }
    const d = await get("https://obitotechapis.devs.surf/youtube/music/song/" + encodeURIComponent(id));
    if (!d.status) throw new Error("No song");
    const s = d.result;
    res.json({ videos: [{
      id: s.video_id,
      title: s.title,
      channel: s.artist ? s.artist.name : "Unknown artist",
      duration: s.duration + (s.album ? " · " + s.album.name : ""),
      img: s.thumbnail,
    }] });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ error: "Could not find that song." });
  }
});

app.post("/api/ttp", async (req, res) => {
  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const input = String(req.body.prompt || "").trim();
  const color = input.match(/\s#([0-9a-f]{6})$/i);
  const url = new URL("https://obitotechapis.devs.surf/tools/ttp");
  url.searchParams.set("text", (color ? input.slice(0, color.index) : input).slice(0, 30));
  url.searchParams.set("color", color ? color[1] : "30F4EF");

  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const data = await r.json();
    const image = data.result && data.result.image;
    if (!data.status || !String(image).startsWith("data:image/")) throw new Error("No image");
    res.json({ url: image });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ error: "Could not create the text picture. Try again." });
  }
});

app.post("/api/image", async (req, res) => {
  const code = process.env.ACCESS_CODE;
  if (code && req.get("x-access-code") !== code) {
    return res.status(401).json({ error: "Wrong access code." });
  }

  const url = new URL("https://obitotechapis.devs.surf/ai/imagine");
  url.searchParams.set("q", String(req.body.prompt || "").slice(0, 500));

  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
    const data = await r.json();
    const image = data.result && data.result.url;
    if (!data.status || !image) throw new Error("No image");
    res.json({ url: image });
  } catch (e) {
    console.error(e.message);
    res.status(502).json({ error: "Could not create the image. Try again." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log("Swift GPT running on port " + port));
