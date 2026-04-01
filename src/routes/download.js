import { Router } from "express";
import { downloadHls } from "../lib/downloader.js";

export const downloadRoute = Router();

// Shared download handler used by both GET and POST
async function handleDownload({ url, headers, concurrency, maxRetry, res, next }) {
  try {
    console.log(`[Download] Starting: ${url}`);

    const filename = `hls-${Date.now()}.mp4`;

    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Transfer-Encoding", "chunked");

    await downloadHls({
      url,
      headers,
      concurrency,
      maxRetry,
      onProgress: (stage, completed, total) => {
        console.log(`[${stage}] ${completed}/${total}`);
      },
      outputStream: res,
    });

    console.log(`[Download] Done: ${filename}`);
  } catch (err) {
    if (!res.headersSent) {
      next(err);
    } else {
      console.error("[Download] Stream error after headers sent:", err.message);
      res.end();
    }
  }
}

/**
 * GET /api/download?url=...
 *
 * The simplest way to trigger a download — paste the URL straight into
 * a browser, an <a href>, or a fetch() call.
 *
 * Query params:
 *   url         (required) — the .m3u8 playlist URL
 *   concurrency (optional) — parallel segment downloads, default 10
 *   maxRetry    (optional) — retries per segment, default 5
 *
 * Examples:
 *   GET /api/download?url=https://example.com/stream/index.m3u8
 *   GET /api/download?url=https://example.com/stream/index.m3u8&concurrency=5
 */
downloadRoute.get("/download", async (req, res, next) => {
  const { url, concurrency = 10, maxRetry = 5 } = req.query;

  if (!url) {
    return res.status(400).json({ error: "'url' query parameter is required" });
  }

  await handleDownload({
    url,
    headers: {},
    concurrency: Number(concurrency),
    maxRetry: Number(maxRetry),
    res,
    next,
  });
});

/**
 * POST /api/download
 *
 * Same result as GET, but accepts a JSON body — useful when you need to
 * pass custom request headers along to the HLS server.
 *
 * Body:
 *   {
 *     url:          string,               (required)
 *     headers?:     Record<string,string>,
 *     concurrency?: number,               default 10
 *     maxRetry?:    number,               default 5
 *   }
 */
downloadRoute.post("/download", async (req, res, next) => {
  const { url, headers = {}, concurrency = 10, maxRetry = 5 } = req.body;

  if (!url) {
    return res.status(400).json({ error: "'url' is required in request body" });
  }

  await handleDownload({
    url,
    headers,
    concurrency: Number(concurrency),
    maxRetry: Number(maxRetry),
    res,
    next,
  });
});
