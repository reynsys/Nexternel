/**
 * The radio on the device's own media controls: the car, the lock screen, headphones and media keys.
 * They show the station, the song and the station's logo, and their buttons work the home's radio.
 *
 * In Nexternel for Android the app shows them (window.NexternelPhone.radioControls; its buttons come
 * back as the event "nexternel-phone-radio"); in a browser the browser does (navigator.mediaSession).
 */
import { radioLogoUrl, type RadioStation } from "../../api";

export type MediaInfo = {
  station: RadioStation;
  /** The first line: the song, else the station. */
  title: string;
  /** The second line. */
  line: string;
  playing: boolean;
};

/** "unplugged": the Bluetooth (or the headphones) went away while playing. */
export type MediaButton = "play" | "pause" | "stop" | "next" | "previous" | "unplugged";

/** What the controls say: the song over the station, or the station alone. */
export function mediaLines(station: string, song: string, problem: boolean): { title: string; line: string } {
  if (problem) return { title: station, line: "Station not answering" };
  return song ? { title: song, line: station } : { title: station, line: "" };
}

type PhoneRadio = { radioControls?: (json: string) => void };
const phone = () => (window as unknown as { NexternelPhone?: PhoneRadio }).NexternelPhone;

const PICTURE_PX = 512;
let picture: { uuid: string; data: string } | null = null;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** The station's logo as a square picture; Nexternel's own icon when it has none. */
async function makePicture(station: RadioStation): Promise<string> {
  const img = await (station.logo ? loadImage(radioLogoUrl(station.uuid)) : Promise.reject(new Error("no logo"))).catch(() => loadImage("/icon-512.png"));
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PICTURE_PX;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, PICTURE_PX, PICTURE_PX);
  const scale = Math.min(PICTURE_PX / img.naturalWidth, PICTURE_PX / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, (PICTURE_PX - w) / 2, (PICTURE_PX - h) / 2, w, h);
  return canvas.toDataURL("image/png");
}

let last = "";
let current: MediaInfo | null = null;

/** Shows this on the media controls (null: the radio leaves them). */
export function showMedia(info: MediaInfo | null): void {
  current = info;
  if (info && picture?.uuid !== info.station.uuid) {
    const station = info.station;
    picture = { uuid: station.uuid, data: "" };
    void makePicture(station)
      .then((data) => {
        if (picture?.uuid !== station.uuid) return;
        picture = { uuid: station.uuid, data };
        send();
      })
      .catch(() => undefined); // the controls show without a picture
  }
  send();
}

function send() {
  const info = current;
  const art = info && picture?.uuid === info.station.uuid ? picture.data : "";
  const key = info ? JSON.stringify([info.station.uuid, info.title, info.line, info.playing, art.length]) : "";
  if (key === last) return;
  last = key;

  const p = phone();
  if (typeof p?.radioControls === "function") {
    p.radioControls(info ? JSON.stringify({ title: info.title, line: info.line, playing: info.playing, picture: art.slice(art.indexOf(",") + 1) }) : "");
    return;
  }
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === "undefined") return;
  ms.metadata = info
    ? new MediaMetadata({ title: info.title, artist: info.line, artwork: art ? [{ src: art, sizes: `${PICTURE_PX}x${PICTURE_PX}`, type: "image/png" }] : [] })
    : null;
  ms.playbackState = !info ? "none" : info.playing ? "playing" : "paused";
}

/** Called once: what the buttons do. */
export function onMediaButton(press: (button: MediaButton) => void): void {
  window.addEventListener("nexternel-phone-radio", (e) => press((e as CustomEvent<MediaButton>).detail));
  const ms = navigator.mediaSession;
  if (!ms) return;
  const actions: [MediaSessionAction, MediaButton][] = [
    ["play", "play"],
    ["pause", "pause"],
    ["stop", "stop"],
    ["nexttrack", "next"],
    ["previoustrack", "previous"],
  ];
  for (const [action, button] of actions) {
    try {
      ms.setActionHandler(action, () => press(button));
    } catch {
      /* not every browser has every button */
    }
  }
}
