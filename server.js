import Fastify from "fastify";
import { fetch } from "undici";

const app = Fastify({ logger: true });

app.get("/", async (req, reply) => {
  const videoUrl = req.query?.url;

  if (!videoUrl) {
    reply.code(400).send("Missing url parameter");
    return;
  }

  // Simplified security checks (ONLY keep api_key block)
  try {
    const decodedUrl = decodeURIComponent(videoUrl);

    // Removed errorflo.tech check ✅
    if (decodedUrl.includes("api_key=")) {
      reply.code(403).send("Unauthorized request");
      return;
    }
  } catch (error) {
    console.error("URL parsing error:", error);
  }

  try {
    const headers = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36",
      Referer: "https://www.terabox.app/",
      Origin: "https://www.terabox.app",
      Accept: "*/*",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "keep-alive",
    };

    // Range Support
    const rangeHeader = req.headers["range"];
    if (rangeHeader) headers["Range"] = rangeHeader;

    const upstream = await fetch(videoUrl, {
      headers,
      method: "GET",
      redirect: "follow",
    });

    if (!upstream.ok && upstream.status !== 206) {
      throw new Error(`HTTP error! status: ${upstream.status}`);
    }

    const contentType = upstream.headers.get("content-type") || "";

    // Handle m3u8
    if (
      contentType.includes("application/vnd.apple.mpegurl") ||
      contentType.includes("application/x-mpegURL") ||
      videoUrl.endsWith(".m3u8")
    ) {
      const text = await upstream.text();

      if (!text.startsWith("#EXTM3U")) {
        reply
          .code(500)
          .header("Content-Type", "text/plain")
          .header("Access-Control-Allow-Origin", "*")
          .send(text);
        return;
      }

      let firstSegmentReplaced = false;
      const origin = `${req.protocol}://${req.headers.host}`;

      const modifiedText = text.replace(/(https?:\/\/[^\s"']+\.ts)/g, (match) => {
        if (!firstSegmentReplaced) {
          firstSegmentReplaced = true;
          return `${origin}/?url=${encodeURIComponent(match)}`;
        }
        return match;
      });

      reply
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
        .header("Access-Control-Allow-Headers", "Range")
        .header("Content-Type", "application/vnd.apple.mpegurl")
        .header("Cache-Control", "no-cache")
        .send(modifiedText);

      return;
    }

    // For TS segments/other content: stream response
    reply
      .code(upstream.status)
      .header("Access-Control-Allow-Origin", "*")
      .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
      .header("Access-Control-Allow-Headers", "Range")
      .header("Access-Control-Expose-Headers", "Content-Length, Content-Range");

    // keep some headers
    const headersToKeep = [
      "content-type",
      "content-length",
      "content-range",
      "content-encoding",
    ];

    for (const h of headersToKeep) {
      const v = upstream.headers.get(h);
      if (v) reply.header(h, v);
    }

    // stream directly
    reply.send(upstream.body);
  } catch (error) {
    reply
      .code(500)
      .header("Access-Control-Allow-Origin", "*")
      .header("Content-Type", "text/plain")
      .send(`Error fetching content: ${error.message}`);
  }
});

// Preflight
app.options("/*", async (req, reply) => {
  reply
    .header("Access-Control-Allow-Origin", "*")
    .header("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
    .header("Access-Control-Allow-Headers", "Range")
    .send();
});

const port = process.env.PORT || 8000;
app.listen({ port: Number(port), host: "0.0.0.0" }).catch((err) => {
  console.error(err);
  process.exit(1);
});
