import { spawn } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { parseHls } from "./parseHls.js";

const SEGMENT = "SEGMENT";

/**
 * Download all HLS segments, stitch into MP4 via ffmpeg, stream to outputStream.
 *
 * @param {Object} opts
 * @param {string} opts.url              - Segment-level .m3u8 URL
 * @param {Object} [opts.headers]        - HTTP headers forwarded to segment fetches
 * @param {number} [opts.concurrency=10] - Parallel segment download limit
 * @param {number} [opts.maxRetry=5]     - Per-segment retry attempts
 * @param {Function} [opts.onProgress]   - (stage, completed, total) => void
 * @param {import('stream').Writable} opts.outputStream - Response stream
 */
export async function downloadHls({
  url,
  headers = {},
  concurrency = 10,
  maxRetry = 5,
  onProgress = () => {},
  outputStream,
}) {
  // Step 1: Parse manifest
  const parsed = await parseHls({ hlsUrl: url, headers });
  if (parsed.type !== SEGMENT) {
    throw new Error(
      parsed.type === "ERROR"
        ? parsed.data
        : "URL points to a master playlist. Please provide a segment-level .m3u8 URL or use /api/parse first to select a quality."
    );
  }

  const segments = parsed.data;
  if (!segments.length) {
    throw new Error("No segments found in playlist");
  }

  onProgress("PARSED", segments.length, segments.length);

  // Step 2: Create a temp directory for segments
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "hls-"));

  try {
    // Step 3: Download segments with concurrency limit
    let completed = 0;

    await downloadWithLimit(
      segments.map((segment, index) => async () => {
        await downloadSegmentWithRetry({
          url: segment.uri,
          headers,
          destPath: path.join(tmpDir, `${index}.ts`),
          maxRetry,
        });

        completed++;
        onProgress("DOWNLOADING", completed, segments.length);
      }),
      concurrency
    );

    onProgress("STITCHING", 0, 100);

    // Step 4: Build ffmpeg concat list
    const concatListPath = path.join(tmpDir, "concat.txt");
    const concatContent = segments
      .map((_, i) => `file '${path.join(tmpDir, `${i}.ts`)}'`)
      .join("\n");
    await fs.writeFile(concatListPath, concatContent);

    // Step 5: Run ffmpeg and pipe stdout → outputStream
    await ffmpegConcat({
      concatListPath,
      outputStream,
      onProgress: (pct) => onProgress("STITCHING", pct, 100),
    });
  } finally {
    // Cleanup temp files
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function downloadSegmentWithRetry({ url, headers, destPath, maxRetry }) {
  let lastError;
  for (let attempt = 1; attempt <= maxRetry; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);

      const buffer = await res.arrayBuffer();
      await fs.writeFile(destPath, Buffer.from(buffer));
      return;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetry) {
        // Exponential backoff: 200ms, 400ms, 800ms...
        await sleep(200 * Math.pow(2, attempt - 1));
      }
    }
  }
  throw new Error(
    `Failed to download segment after ${maxRetry} attempts: ${lastError.message}`
  );
}

function ffmpegConcat({ concatListPath, outputStream, onProgress }) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", [
      "-f", "concat",
      "-safe", "0",
      "-i", concatListPath,
      "-c", "copy",         // stream copy — no re-encode, very fast
      "-movflags", "frag_keyframe+empty_moov+faststart", // streamable MP4
      "-f", "mp4",
      "pipe:1",             // output to stdout
    ]);

    // Pipe ffmpeg stdout → HTTP response
    ffmpeg.stdout.pipe(outputStream, { end: false });

    // Parse progress from ffmpeg stderr
    ffmpeg.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      // Look for "time=HH:MM:SS" in ffmpeg output
      const match = text.match(/time=(\d+):(\d+):([\d.]+)/);
      if (match) {
        // We don't have total duration easily here, just log
        process.stdout.write(".");
      }
    });

    ffmpeg.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ffmpeg exited with code ${code}`));
      }
    });

    ffmpeg.on("error", (err) => {
      if (err.code === "ENOENT") {
        reject(
          new Error(
            "ffmpeg not found. Please install ffmpeg: https://ffmpeg.org/download.html"
          )
        );
      } else {
        reject(err);
      }
    });

    // If the response stream closes early (client disconnect), kill ffmpeg
    outputStream.on("close", () => {
      ffmpeg.kill("SIGKILL");
      reject(new Error("Client disconnected"));
    });

    outputStream.on("error", (err) => {
      ffmpeg.kill("SIGKILL");
      reject(err);
    });
  });
}

async function downloadWithLimit(tasks, limit) {
  const results = [];
  const executing = new Set();

  for (const task of tasks) {
    const p = Promise.resolve().then(() => task());
    results.push(p);
    executing.add(p);
    p.finally(() => executing.delete(p));

    if (executing.size >= limit) {
      await Promise.race(executing);
    }
  }

  return Promise.all(results);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
