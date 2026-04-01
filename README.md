# HLS Downloader API

A REST API that downloads HLS video streams (`.m3u8`) and streams the result as an MP4 file directly to the client. No frontend required — integrates into any website or backend.

---

## Prerequisites

- **Node.js** >= 18
- **ffmpeg** installed and available in your system PATH
  - macOS: `brew install ffmpeg`
  - Ubuntu/Debian: `sudo apt install ffmpeg`
  - Windows: https://ffmpeg.org/download.html

---

## Setup

```bash
npm install
cp .env.example .env
npm start
# API runs on http://localhost:3001
```

For development with auto-reload:
```bash
npm run dev
```

---

## Endpoints

### `GET /health`
Check if the server is running.

**Response:**
```json
{ "status": "ok", "service": "hls-downloader-api" }
```

---

### `POST /api/parse`
Parse an HLS manifest URL. Use this to check if a URL is a master playlist (multiple quality options) or a direct segment playlist.

**Request body:**
```json
{
  "url": "https://example.com/stream.m3u8",
  "headers": { "Authorization": "Bearer token" }
}
```

**Response — Master Playlist:**
```json
{
  "type": "PLAYLIST",
  "data": [
    { "name": "1920x1080", "bandwidth": 5000000, "uri": "https://..." },
    { "name": "1280x720",  "bandwidth": 2800000, "uri": "https://..." },
    { "name": "640x360",   "bandwidth": 800000,  "uri": "https://..." }
  ]
}
```

**Response — Segment Playlist (ready to download):**
```json
{
  "type": "SEGMENT",
  "data": [
    { "uri": "https://example.com/seg0.ts", "duration": 6 },
    { "uri": "https://example.com/seg1.ts", "duration": 6 }
  ]
}
```

---

### `POST /api/download`
Download the HLS stream and receive the MP4 file as a binary stream.

**Request body:**
```json
{
  "url": "https://example.com/720p/index.m3u8",
  "headers": { "Authorization": "Bearer token" },
  "concurrency": 10,
  "maxRetry": 5
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `url` | string | required | Segment-level `.m3u8` URL |
| `headers` | object | `{}` | HTTP headers forwarded to segment requests |
| `concurrency` | number | `10` | Parallel segment downloads |
| `maxRetry` | number | `5` | Retry attempts per segment |

**Response:**
- `Content-Type: video/mp4`
- `Content-Disposition: attachment; filename="hls-{timestamp}.mp4"`
- Body: MP4 binary stream

---

## Integration Examples

### Trigger a download from a browser (HTML button)

```html
<button onclick="downloadVideo()">Download Video</button>

<script>
async function downloadVideo() {
  const response = await fetch("http://localhost:3001/api/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"
    })
  });

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "video.mp4";
  a.click();
  URL.revokeObjectURL(url);
}
</script>
```

### React integration

```jsx
import { useState } from "react";

const API = "http://localhost:3001";

export function HlsDownloadButton({ m3u8Url }) {
  const [loading, setLoading] = useState(false);

  async function handleDownload() {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/download`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: m3u8Url }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "video.mp4";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert("Download failed: " + err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <button onClick={handleDownload} disabled={loading}>
      {loading ? "Downloading..." : "Download MP4"}
    </button>
  );
}
```

### Handle master playlists (quality selection)

```js
const API = "http://localhost:3001";

async function downloadWithQualityPicker(m3u8Url) {
  // 1. Parse the manifest
  const parseRes = await fetch(`${API}/api/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: m3u8Url }),
  });
  const parsed = await parseRes.json();

  let targetUrl = m3u8Url;

  if (parsed.type === "PLAYLIST") {
    // 2. Pick a quality (here: highest bandwidth)
    const best = parsed.data.sort((a, b) => b.bandwidth - a.bandwidth)[0];
    targetUrl = best.uri;
  }

  // 3. Download
  const dlRes = await fetch(`${API}/api/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: targetUrl }),
  });

  const blob = await dlRes.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "video.mp4";
  a.click();
}
```

### cURL

```bash
# Parse a manifest
curl -X POST http://localhost:3001/api/parse \
  -H "Content-Type: application/json" \
  -d '{"url": "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"}'

# Download directly to file
curl -X POST http://localhost:3001/api/download \
  -H "Content-Type: application/json" \
  -d '{"url": "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"}' \
  --output video.mp4
```

---

## Deployment Notes

- When deploying, make sure `ffmpeg` is installed on the server.
- For Render.com / Railway: add a build command `apt-get install -y ffmpeg` or use a Docker image with ffmpeg pre-installed.
- For Docker, use `FROM node:20` and add `RUN apt-get update && apt-get install -y ffmpeg`.
- Large streams can take time; consider setting a long timeout on your reverse proxy (nginx: `proxy_read_timeout 600s`).

---

## Error Responses

All errors return JSON:
```json
{ "error": "Description of what went wrong" }
```

| Status | Meaning |
|---|---|
| 400 | Bad request (missing URL, parse failure, master playlist passed to /download) |
| 500 | ffmpeg failure, network error, or segment download failure |
