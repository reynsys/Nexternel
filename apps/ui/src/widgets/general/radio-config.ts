/** What a Radio panel shows (its Edit menu → Content). Everything is on until switched off. */
export type RadioShow = {
  details: boolean;
  song: boolean;
  bars: boolean;
  recent: boolean;
  stations: boolean;
};

export const RADIO_SHOW_LABELS: Record<keyof RadioShow, string> = {
  details: "Country, language, sound quality",
  song: "Song now playing",
  bars: "Sound bars",
  recent: "Recent songs",
  stations: "My stations",
};

export function readRadioShow(config: Record<string, unknown> | undefined): RadioShow {
  const raw = (config?.radioShow ?? {}) as Record<string, unknown>;
  const on = (k: keyof RadioShow) => raw[k] !== false;
  return { details: on("details"), song: on("song"), bars: on("bars"), recent: on("recent"), stations: on("stations") };
}
