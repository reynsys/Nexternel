import Hls from "hls.js";

/** What the API's /cameras/:id/play gives a screen (addresses go through the page server). */
export type CameraPlay = {
  id: string;
  name: string;
  streamId: string;
  wsUrl: string;
  frameUrl: string;
  hlsUrl: string;
  enabled: boolean;
};

export type LiveHandlers = {
  /** The first live picture is on screen. */
  onLive: () => void;
  /** The live video stopped or never started; the caller tries again. */
  onFailed: () => void;
};

/** Video kinds a camera can send that the browser is asked about (as go2rtc's own player does). */
const CODECS = [
  "avc1.640029", // H.264 High 4.1
  "avc1.64002A", // H.264 High 4.2
  "avc1.640033", // H.264 High 5.1
  "hvc1.1.6.L153.B0", // H.265 Main 5.1
];

/** Not live within this time: give up and let the caller try again. */
const START_LIMIT_MS = 15_000;
/** Kept behind the newest piece; older video is let go so memory stays small. */
const KEEP_SECONDS = 5;
/** Live picture not moving for this long (camera off, network gone): stop and let the caller try again. */
const STILL_LIMIT_MS = 6_000;
/** Further behind live than this: jump to live (after a hidden tab, a slow moment). */
const LATE_SECONDS = 1.5;

type MediaSourceClass = typeof MediaSource;

function mediaSourceClass(): MediaSourceClass | null {
  const w = window as unknown as { ManagedMediaSource?: MediaSourceClass; MediaSource?: MediaSourceClass };
  return w.ManagedMediaSource ?? w.MediaSource ?? null;
}

function absoluteWs(path: string): string {
  const url = new URL(path, window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/**
 * Plays one camera live in `video`. Live pieces come over one WebSocket from go2rtc (MSE): the
 * picture starts at the camera's next full picture, normally within a second, because go2rtc keeps
 * every camera connected. Browsers without MSE (older iPhones) get HLS. Returns the stop function.
 */
export function playLive(video: HTMLVideoElement, play: CameraPlay, handlers: LiveHandlers): () => void {
  let stopped = false;
  let live = false;
  const cleanups: Array<() => void> = [];

  const startTimer = setTimeout(() => fail(), START_LIMIT_MS);
  cleanups.push(() => clearTimeout(startTimer));

  /** Live only once a real frame is drawn: the size is known earlier, and the screen would go black. */
  function markLive() {
    if (stopped || live || video.videoWidth === 0 || video.readyState < 2 || video.paused) return;
    live = true;
    clearTimeout(startTimer);
    const v = video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => !stopped && handlers.onLive());
    else handlers.onLive();
  }
  function fail() {
    if (stopped) return;
    stop();
    handlers.onFailed();
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    for (const c of cleanups.splice(0).reverse()) {
      try {
        c();
      } catch {
        /* already gone */
      }
    }
  }

  // A frozen picture must not pass for live: go2rtc keeps the line open while the camera is gone.
  let lastTime = -1;
  let lastMove = Date.now();
  const watch = setInterval(() => {
    if (video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      lastMove = Date.now();
    } else if (live && Date.now() - lastMove > STILL_LIMIT_MS) {
      fail();
    }
  }, 1000);
  cleanups.push(() => clearInterval(watch));

  const onPlaying = () => markLive();
  video.addEventListener("playing", onPlaying);
  video.addEventListener("timeupdate", onPlaying);
  cleanups.push(() => {
    video.removeEventListener("playing", onPlaying);
    video.removeEventListener("timeupdate", onPlaying);
  });

  const MS = mediaSourceClass();
  if (MS) playMse(MS);
  else playHls();

  return stop;

  function startPlaying() {
    void video.play().catch(() => {
      /* muted autoplay is allowed; anything else waits for a tap */
    });
  }

  function playMse(MSClass: MediaSourceClass) {
    const ms = new MSClass();
    const managed = MSClass !== (window as unknown as { MediaSource?: MediaSourceClass }).MediaSource;
    let objectUrl: string | null = null;
    if (managed) {
      video.disablePictureInPicture = true;
      (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
      video.srcObject = ms as unknown as MediaProvider;
    } else {
      objectUrl = URL.createObjectURL(ms);
      video.src = objectUrl;
    }
    cleanups.push(() => {
      video.removeAttribute("src");
      video.srcObject = null;
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });

    const ws = new WebSocket(absoluteWs(play.wsUrl));
    ws.binaryType = "arraybuffer";
    cleanups.push(() => {
      ws.onclose = null;
      ws.close();
    });

    let sb: SourceBuffer | null = null;
    const waiting: Uint8Array[] = [];

    const opened = new Promise<void>((resolve) => ms.addEventListener("sourceopen", () => resolve(), { once: true }));
    ws.onopen = () => {
      void opened.then(() => {
        if (stopped) return;
        const codecs = CODECS.filter((c) => MSClass.isTypeSupported(`video/mp4; codecs="${c}"`)).join();
        ws.send(JSON.stringify({ type: "mse", value: codecs }));
      });
    };
    ws.onclose = () => fail();
    ws.onerror = () => fail();
    ws.onmessage = (ev) => {
      if (stopped) return;
      if (typeof ev.data === "string") {
        let msg: { type?: string; value?: string };
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === "mse" && msg.value && !sb) {
          try {
            sb = ms.addSourceBuffer(msg.value);
          } catch {
            fail();
            return;
          }
          sb.mode = "segments";
          sb.addEventListener("updateend", afterAppend);
          startPlaying();
        } else if (msg.type === "error") {
          fail();
        }
        return;
      }
      append(new Uint8Array(ev.data as ArrayBuffer));
    };

    function append(piece: Uint8Array) {
      if (!sb) return;
      if (sb.updating || waiting.length) {
        waiting.push(piece);
        return;
      }
      try {
        sb.appendBuffer(piece as BufferSource);
      } catch {
        fail();
      }
    }

    function afterAppend() {
      if (!sb || stopped || sb.updating) return;
      if (waiting.length) {
        const total = waiting.reduce((n, p) => n + p.byteLength, 0);
        const joined = new Uint8Array(total);
        let at = 0;
        for (const p of waiting.splice(0)) {
          joined.set(p, at);
          at += p.byteLength;
        }
        try {
          sb.appendBuffer(joined as BufferSource);
        } catch {
          fail();
        }
        return;
      }
      const buffered = sb.buffered;
      if (!buffered.length) return;
      const end = buffered.end(buffered.length - 1);
      const first = buffered.start(0);
      if (end - KEEP_SECONDS > first) {
        try {
          sb.remove(first, end - KEEP_SECONDS);
        } catch {
          /* tried again after the next piece */
        }
      }
      if (end - video.currentTime > LATE_SECONDS) video.currentTime = Math.max(end - 0.3, 0);
      if (video.paused) startPlaying();
    }
  }

  function playHls() {
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = play.hlsUrl;
      cleanups.push(() => {
        video.removeAttribute("src");
        video.load();
      });
      startPlaying();
      return;
    }
    if (!Hls.isSupported()) {
      fail();
      return;
    }
    const hls = new Hls({ lowLatencyMode: false, maxBufferLength: 10, liveSyncDurationCount: 2 });
    cleanups.push(() => hls.destroy());
    hls.on(Hls.Events.MANIFEST_PARSED, () => startPlaying());
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data.fatal) fail();
    });
    hls.loadSource(play.hlsUrl);
    hls.attachMedia(video);
  }
}

/**
 * The last picture each camera showed in this browser, so a camera panel opened again shows it at
 * once (until the live picture takes over a moment later). Kept for this page only, never saved.
 */
const lastPictures = new Map<string, string>();

export function lastPicture(cameraId: string): string | undefined {
  return lastPictures.get(cameraId);
}

export function keepLastPicture(cameraId: string, video: HTMLVideoElement): void {
  if (!video.videoWidth || !video.videoHeight) return;
  try {
    // Small is enough for the moment before live returns.
    const scale = Math.min(1, 960 / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    lastPictures.set(cameraId, canvas.toDataURL("image/jpeg", 0.75));
  } catch {
    /* no picture kept; the camera's still picture is used instead */
  }
}
