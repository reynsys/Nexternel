import { config } from "../config.js";

function go2rtcBase(): string {
  return config.go2rtcUrl().replace(/\/$/, "");
}

/** Prefer TCP + video-only — many NVRs drop concurrent UDP / backchannel sessions. */
export function withRtspTransportTcp(rtspUrl: string): string {
  const raw = rtspUrl.trim();
  if (!raw) return raw;
  let out = raw;
  if (!/#.*rtsp_transport=/i.test(out)) {
    out = `${out}#rtsp_transport=tcp`;
  }
  if (!/#.*media=/i.test(out)) {
    out = `${out}#media=video`;
  }
  return out;
}

/** YAML double-quoted string (safe for passwords with # : @ etc.). */
function yamlDoubleQuoted(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

async function streamExists(streamId: string): Promise<boolean> {
  try {
    const res = await fetch(`${go2rtcBase()}/api/streams`);
    if (!res.ok) return false;
    const data = (await res.json()) as Record<string, unknown>;
    return Boolean(data && typeof data === "object" && streamId in data);
  } catch {
    return false;
  }
}

/** True when go2rtc has an active producer with at least one video track. */
export async function go2rtcStreamHasProducer(
  streamId: string
): Promise<boolean> {
  try {
    const res = await fetch(`${go2rtcBase()}/api/streams`);
    if (!res.ok) return false;
    const data = (await res.json()) as Record<
      string,
      { producers?: Array<{ medias?: string[] }> }
    >;
    const entry = data?.[streamId];
    const producers = entry?.producers;
    if (!Array.isArray(producers) || producers.length === 0) return false;
    return producers.some((p) =>
      (p.medias ?? []).some((m) => /video/i.test(String(m)))
    );
  } catch {
    return false;
  }
}

/**
 * Fallback when PUT's surgical YAML patch fails (e.g. empty `streams: {}`).
 * PATCH /api/config with a quoted RTSP URL.
 */
async function go2rtcPatchConfigStream(
  streamId: string,
  rtspUrl: string
): Promise<void> {
  const body = `streams:\n  ${streamId}: ${yamlDoubleQuoted(rtspUrl)}\n`;
  const res = await fetch(`${go2rtcBase()}/api/config`, {
    method: "PATCH",
    headers: { "Content-Type": "text/plain" },
    body,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `go2rtc patch config failed (${res.status}): ${text || res.statusText}`
    );
  }
}

/**
 * Register or update a stream in go2rtc.
 * Primary: PUT /api/streams?name=…&src=…
 * Fallback: PATCH /api/config if YAML patch fails; accept if stream is live.
 */
export async function go2rtcPutStream(
  streamId: string,
  rtspUrl: string
): Promise<void> {
  const src = withRtspTransportTcp(rtspUrl);
  const url = `${go2rtcBase()}/api/streams?name=${encodeURIComponent(streamId)}&src=${encodeURIComponent(src)}`;
  const res = await fetch(url, { method: "PUT" });
  if (res.ok) return keepConnectedIfAnswering(streamId);

  const body = await res.text().catch(() => "");

  // PUT may create the in-memory stream then fail while writing YAML.
  if (res.status === 400 && /yaml/i.test(body)) {
    try {
      await go2rtcPatchConfigStream(streamId, src);
      const retry = await fetch(url, { method: "PUT" });
      if (retry.ok || (await streamExists(streamId))) return keepConnectedIfAnswering(streamId);
    } catch {
      if (await streamExists(streamId)) return keepConnectedIfAnswering(streamId);
    }
  }

  if (await streamExists(streamId)) return keepConnectedIfAnswering(streamId);

  throw new Error(
    `go2rtc put stream failed (${res.status}): ${body || res.statusText}`
  );
}

export async function go2rtcDeleteStream(streamId: string): Promise<void> {
  await go2rtcStopKeepingConnected(streamId);
  const url = `${go2rtcBase()}/api/streams?src=${encodeURIComponent(streamId)}`;
  const res = await fetch(url, { method: "DELETE" });
  if (!res.ok && res.status !== 404) {
    const body = await res.text().catch(() => "");
    if (res.status === 400 && /yaml/i.test(body)) {
      if (!(await streamExists(streamId))) return;
    }
    throw new Error(
      `go2rtc delete stream failed (${res.status}): ${body || res.statusText}`
    );
  }
}

export function playUrlsForStream(streamId: string): {
  streamId: string;
  wsUrl: string;
  frameUrl: string;
  hlsUrl: string;
} {
  const explicit = config.go2rtcPublicUrl();
  const base = explicit || "/go2rtc";
  const q = `src=${encodeURIComponent(streamId)}`;
  return {
    streamId,
    // Live video in small pieces over one connection (go2rtc's MSE): starts at the next full picture.
    // The browser turns this address into ws:// or wss://.
    wsUrl: `${base}/api/ws?${q}`,
    // A still picture to show at once; go2rtc keeps it up to a minute, so it is often ready.
    frameUrl: `${base}/api/frame.jpeg?${q}&cache=60s`,
    // Only for browsers without MSE (older iPhones): fMP4 HLS.
    hlsUrl: `${base}/api/stream.m3u8?${q}&mp4`,
  };
}

/**
 * Keep a camera connected all the time (go2rtc's own "preload", saved in go2rtc.yaml so it
 * survives a go2rtc restart): the first picture of a dashboard then never waits for the camera.
 * Must follow every PUT of the stream, because a PUT makes a new stream and drops the old one's
 * preload. Video only, like the stream itself (#media=video).
 */
export async function go2rtcKeepConnected(streamId: string): Promise<void> {
  const url = `${go2rtcBase()}/api/preload?src=${encodeURIComponent(streamId)}&video`;
  const res = await fetch(url, { method: "PUT" });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`go2rtc keep connected failed (${res.status}): ${body || res.statusText}`);
  }
}

/**
 * After a PUT: a camera that does not answer now cannot be kept yet (go2rtc refuses); that must
 * not stop the camera being added or saved. keepCamerasConnected() tries again every minute.
 */
function keepConnectedIfAnswering(streamId: string): void {
  // Not waited for: connecting to a camera that does not answer can take seconds.
  void go2rtcKeepConnected(streamId).catch(() => undefined);
}

/** The cameras go2rtc keeps connected now (empty when go2rtc cannot be asked). */
export async function go2rtcKeptConnected(): Promise<Set<string>> {
  try {
    const res = await fetch(`${go2rtcBase()}/api/preload`);
    if (!res.ok) return new Set();
    return new Set(Object.keys(((await res.json()) as Record<string, unknown>) ?? {}));
  } catch {
    return new Set();
  }
}

/** Stop keeping a camera connected (camera removed, switched off or renamed). */
export async function go2rtcStopKeepingConnected(streamId: string): Promise<void> {
  // 500 "preload not found" is fine: it was not kept.
  await fetch(`${go2rtcBase()}/api/preload?src=${encodeURIComponent(streamId)}`, { method: "DELETE" }).catch(() => undefined);
}

/** One still picture from a camera now (JPEG), for a message; null when the camera does not answer in time. */
export async function go2rtcFrame(streamId: string, timeoutMs = 8_000): Promise<Buffer | null> {
  try {
    const res = await fetch(`${go2rtcBase()}/api/frame.jpeg?src=${encodeURIComponent(streamId)}`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("image")) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length > 0 && bytes.length < 4_000_000 ? bytes : null;
  } catch {
    return null;
  }
}
