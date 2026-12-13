/**
 * The sound of a station, passed through Nexternel to the screen. Going through Nexternel lets the
 * screen show the song now playing, draw the sound bars and use the equaliser for every station
 * (screens are not allowed to look inside sound from other places), and works the same with the
 * padlock (Nexternel Anywhere).
 */
import type { IncomingMessage } from "node:http";
import type { FastifyReply } from "fastify";
import { getOutside, OutsideError, readSmall } from "./fetch-outside.js";
import { IcyStrip, firstPlaylistUrl, isHlsPlaylist, isPlaylistType, looksLikePlaylist, soundType } from "./icy.js";

/** Enough for every screen in a home; protects a small server from a runaway page. */
const MAX_STREAMS = 12;
let open = 0;

export type NowPlaying = { title: string; recent: { title: string; at: string }[] };
const RECENT_MAX = 10;
const now = new Map<string, NowPlaying>();

export function nowPlaying(uuid: string): NowPlaying {
  return now.get(uuid) ?? { title: "", recent: [] };
}

/** A new song from a station: it becomes "now", and the one before goes to Recent songs. */
export function noteTitle(uuid: string, title: string): void {
  const n = now.get(uuid) ?? { title: "", recent: [] };
  if (title === n.title) return;
  if (title) n.recent = [{ title, at: new Date().toISOString() }, ...n.recent.filter((r) => r.title !== title)].slice(0, RECENT_MAX);
  n.title = title;
  if (now.size > 300 && !now.has(uuid)) now.clear();
  now.set(uuid, n);
}

export class StreamError extends Error {}

/** The first piece of the answer, without losing it. */
function firstChunk(res: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const done = (chunk: Buffer | null) => {
      res.off("data", onData);
      res.off("end", onEnd);
      res.off("error", onEnd);
      res.pause();
      resolve(chunk);
    };
    const onData = (c: Buffer) => done(c);
    const onEnd = () => done(null);
    res.on("data", onData);
    res.once("end", onEnd);
    res.once("error", onEnd);
  });
}

/** Opens the station's sound, following playlists (.pls, .m3u) to the stream itself. */
async function openSound(url: string, signal: AbortSignal, depth = 0): Promise<{ res: IncomingMessage; type: string; head: Buffer | null }> {
  if (depth > 2) throw new StreamError("This station can’t be played.");
  const { res } = await getOutside(url, { headers: { "icy-metadata": "1" }, timeoutMs: 10_000, signal });
  const status = res.statusCode ?? 0;
  if (status !== 200) {
    res.resume();
    throw new StreamError("Station not answering");
  }
  const ct = res.headers["content-type"];
  const playlist = async () => {
    const text = (await readSmall(res, 256 * 1024)).toString("utf8");
    if (isHlsPlaylist(text)) throw new StreamError("This station can’t be played.");
    const next = firstPlaylistUrl(text);
    if (!next) throw new StreamError("This station can’t be played.");
    return openSound(next, signal, depth + 1);
  };
  if (isPlaylistType(ct)) return playlist();
  const type = soundType(ct);
  if (type) return { res, type, head: null };
  // No clear type: look at the start.
  const head = await firstChunk(res);
  if (!head) throw new StreamError("Station not answering");
  if (looksLikePlaylist(head)) {
    res.unshift(head);
    res.resume();
    return playlist();
  }
  return { res, type: "audio/mpeg", head };
}

/**
 * Plays the station to this screen until the screen stops listening. `started` hears when the
 * sound starts (with a way to end it) and returns what to call when it ends.
 */
export async function sendStation(
  reply: FastifyReply,
  uuid: string,
  url: string,
  started?: (close: () => void) => () => void
): Promise<void> {
  if (open >= MAX_STREAMS) throw new StreamError("Too many screens are playing the radio at once.");
  const abort = new AbortController();
  let sound: Awaited<ReturnType<typeof openSound>>;
  try {
    sound = await openSound(url, abort.signal);
  } catch (err) {
    abort.abort();
    if (err instanceof StreamError || err instanceof OutsideError) throw new StreamError(err.message);
    throw new StreamError("Station not answering");
  }
  const { res, type, head } = sound;
  open++;
  const metaint = Number(res.headers["icy-metaint"]);
  reply.hijack();
  const out = reply.raw;
  out.writeHead(200, {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  let closed = false;
  let ended: (() => void) | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    open--;
    ended?.();
    abort.abort();
    res.destroy();
    if (!out.writableEnded) out.end();
  };
  ended = started?.(close);
  out.on("close", close);
  res.on("error", close);
  res.on("end", close);

  if (Number.isInteger(metaint) && metaint > 0 && metaint < 1_000_000) {
    const strip = new IcyStrip(metaint, (title) => noteTitle(uuid, title));
    strip.on("error", close);
    if (head) strip.write(head);
    res.pipe(strip).pipe(out);
  } else {
    if (head) out.write(head);
    res.pipe(out);
  }
  res.resume();
}
