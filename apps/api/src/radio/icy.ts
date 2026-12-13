/**
 * Internet radio streams (Icecast/Shoutcast) can carry the song now playing inside the sound:
 * every `metaint` bytes of sound comes one length byte (× 16) and then text such as
 * StreamTitle='Artist - Song';. Screens can't read it, so Nexternel takes it out here and passes on
 * only the sound.
 */
import { Transform, type TransformCallback } from "node:stream";

/** The song from one metadata block ("" when the station sent none). */
export function readStreamTitle(block: Buffer): string {
  const text = block.toString("utf8").replace(/\0+$/, "");
  const m = text.match(/StreamTitle='(.*?)';/s);
  if (!m) return "";
  return m[1]!.replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Passes the sound through and calls onTitle with each new song (and "" when a station clears it). */
export class IcyStrip extends Transform {
  private left: number;
  private metaLeft = -1;
  private meta: Buffer[] = [];
  private metaLength = 0;

  constructor(
    private readonly metaint: number,
    private readonly onTitle: (title: string) => void
  ) {
    super();
    this.left = metaint;
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback): void {
    let i = 0;
    while (i < chunk.length) {
      if (this.left > 0) {
        const n = Math.min(this.left, chunk.length - i);
        this.push(chunk.subarray(i, i + n));
        this.left -= n;
        i += n;
      } else if (this.metaLeft < 0) {
        // The length byte.
        this.metaLength = chunk[i]! * 16;
        this.metaLeft = this.metaLength;
        this.meta = [];
        i += 1;
        if (this.metaLeft === 0) this.endBlock();
      } else {
        const n = Math.min(this.metaLeft, chunk.length - i);
        this.meta.push(chunk.subarray(i, i + n));
        this.metaLeft -= n;
        i += n;
        if (this.metaLeft === 0) this.endBlock();
      }
    }
    done();
  }

  private endBlock() {
    if (this.metaLength > 0) {
      const block = Buffer.concat(this.meta);
      if (/StreamTitle=/.test(block.toString("latin1"))) this.onTitle(readStreamTitle(block));
    }
    this.metaLeft = -1;
    this.left = this.metaint;
  }
}

/** The first stream address in a .pls or .m3u playlist (null: none). */
export function firstPlaylistUrl(text: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    const pls = l.match(/^File\d+=(https?:\/\/\S+)$/i);
    if (pls) return pls[1]!;
    if (/^https?:\/\/\S+$/i.test(l)) return l;
  }
  return null;
}

/** HLS (a list of short pieces) is not one stream: most screens can't play it without extra code. */
export function isHlsPlaylist(text: string): boolean {
  return /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/i.test(text);
}

/** The sound type to tell the screen. "audio/aacp" is AAC to every player. */
export function soundType(contentType: string | undefined): string | null {
  const t = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  if (t === "audio/mpeg" || t === "audio/mp3" || t === "audio/mpeg3") return "audio/mpeg";
  if (t === "audio/aac" || t === "audio/aacp" || t === "audio/x-aac" || t === "audio/mp4" || t === "audio/x-m4a") return "audio/aac";
  if (t === "audio/ogg" || t === "application/ogg" || t === "audio/opus") return "audio/ogg";
  if (t === "audio/flac" || t === "audio/x-flac") return "audio/flac";
  if (t === "audio/wav" || t === "audio/x-wav") return "audio/wav";
  return null;
}

/** Playlist answers (the station's address is a list pointing to the real stream). */
export function isPlaylistType(contentType: string | undefined): boolean {
  const t = (contentType ?? "").split(";")[0]!.trim().toLowerCase();
  return /mpegurl|scpls|playlist|^text\//.test(t);
}

/** For answers without a clear type: does the start look like a playlist rather than sound? */
export function looksLikePlaylist(start: Buffer): boolean {
  const head = start.subarray(0, 64).toString("latin1").trimStart();
  return /^(\[playlist\]|#EXTM3U|https?:\/\/)/i.test(head);
}
