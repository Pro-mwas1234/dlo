import express from "express";
import cors from "cors";
import { downloadRoute } from "./routes/download.js";
import { parseRoute } from "./routes/parse.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "hls-downloader-api" });
});

// Routes
app.use("/api", parseRoute);
app.use("/api", downloadRoute);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("[Error]", err.message);
  res.status(500).json({ error: err.message || "Internal server error" });
});

app.listen(PORT, () => {
  console.log(`HLS Downloader API running on http://localhost:${PORT}`);
  console.log(`Endpoints:`);
  console.log(`  GET  /health`);
  console.log(`  POST /api/parse    - Parse HLS manifest`);
  console.log(`  POST /api/download - Download & stream MP4`);
});
