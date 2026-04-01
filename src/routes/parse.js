import { Router } from "express";
import { parseHls } from "../lib/parseHls.js";

export const parseRoute = Router();

/**
 * POST /api/parse
 * Parse an HLS manifest URL and return its type + contents.
 *
 * Body:
 *   { url: string, headers?: Record<string, string> }
 *
 * Response:
 *   { type: "PLAYLIST" | "SEGMENT", data: Playlist[] | Segment[] }
 */
parseRoute.post("/parse", async (req, res, next) => {
  try {
    const { url, headers = {} } = req.body;

    if (!url) {
      return res.status(400).json({ error: "url is required" });
    }

    const result = await parseHls({ hlsUrl: url, headers });

    if (result.type === "ERROR") {
      return res.status(400).json({ error: result.data });
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});
