import { Parser } from "m3u8-parser";

const PLAYLIST = "PLAYLIST";
const SEGMENT = "SEGMENT";
const ERROR = "ERROR";

/**
 * Fetch and parse an HLS manifest URL.
 * Works identically to the browser-side parseHls but runs in Node.js.
 *
 * @param {Object} opts
 * @param {string} opts.hlsUrl  - The .m3u8 URL
 * @param {Object} [opts.headers] - Optional HTTP headers to forward
 * @returns {Promise<{ type: string, data: any }>}
 */
export async function parseHls({ hlsUrl, headers = {} }) {
  try {
    const url = new URL(hlsUrl);

    const response = await fetch(url.href, { headers });
    if (!response.ok) {
      throw new Error(
        `Failed to fetch manifest: ${response.status} ${response.statusText}`
      );
    }

    const manifest = await response.text();

    const parser = new Parser();
    parser.push(manifest);
    parser.end();

    // Build base path for resolving relative URIs
    let path = hlsUrl;
    try {
      const pathBase = url.pathname.split("/");
      pathBase.pop();
      pathBase.push("{{URL}}");
      path = pathBase.join("/");
    } catch (e) {
      console.warn("[parseHls] Path parse error:", e.message);
    }

    const base = url.origin + path;

    const resolveUri = (uri) =>
      uri.startsWith("http") ? uri : base.replace("{{URL}}", uri);

    // Master playlist → multiple quality variants
    if (parser.manifest.playlists?.length) {
      const groups = parser.manifest.playlists.map((g) => ({
        name: g.attributes.NAME
          ? g.attributes.NAME
          : g.attributes.RESOLUTION
          ? `${g.attributes.RESOLUTION.width}x${g.attributes.RESOLUTION.height}`
          : `AUDIO:${g.attributes.BANDWIDTH}`,
        bandwidth: g.attributes.BANDWIDTH,
        uri: resolveUri(g.uri),
      }));

      return { type: PLAYLIST, data: groups };
    }

    // Media playlist → list of .ts segments
    if (parser.manifest.segments?.length) {
      const segments = parser.manifest.segments.map((s) => ({
        ...s,
        uri: resolveUri(s.uri),
      }));

      return { type: SEGMENT, data: segments };
    }

    throw new Error("No playlists or segments found in manifest");
  } catch (error) {
    return { type: ERROR, data: error.message };
  }
}
