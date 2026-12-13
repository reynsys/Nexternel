/**
 * The Radio panel. Big: the station (logo, flag, country and place, language and kinds, sound
 * quality, how long it has played), the song now playing, sound bars, Previous / Play-Stop / Next,
 * volume, the Sound window, the sleep timer, Recent songs and My stations. Smaller panels keep the
 * station and the buttons. All Radio panels on a screen show the one player of that screen.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box, Button, IconButton, Menu, MenuItem, Slider, Typography } from "@mui/material";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import StopRoundedIcon from "@mui/icons-material/StopRounded";
import SkipPreviousRoundedIcon from "@mui/icons-material/SkipPreviousRounded";
import SkipNextRoundedIcon from "@mui/icons-material/SkipNextRounded";
import VolumeUpRoundedIcon from "@mui/icons-material/VolumeUpRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import TuneRoundedIcon from "@mui/icons-material/TuneRounded";
import BedtimeOutlinedIcon from "@mui/icons-material/BedtimeOutlined";
import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import KeyboardArrowUpRoundedIcon from "@mui/icons-material/KeyboardArrowUpRounded";
import KeyboardArrowDownRoundedIcon from "@mui/icons-material/KeyboardArrowDownRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { api, type RadioStation, type WidgetInstance } from "../../api";
import { panelContentRootSx, panelScrollSx } from "../../components/DashboardTileBody";
import { PanelNotice } from "../../components/PanelNotice";
import { ListHeading, listRowsSx } from "../../components/ListHeading";
import { Flag, SoundBars, StationLogo, StationRow, musicKinds, quality } from "../../components/radio/RadioParts";
import { RadioFindDialog } from "../../components/radio/RadioFindDialog";
import { RadioSoundDialog } from "../../components/radio/RadioSoundDialog";
import { announceLocalChange, useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { insetSx } from "../../skins/surfaceStyles";
import { play, retry, setSleep, setSound, stop, stopElsewhere, useRadioElsewhere, useRadioPlayer } from "../../lib/radio/player";
import { readRadioShow } from "./radio-config";
import { ICON_SIZE } from "../../lib/appearance/type";

const LAST_KEY = "nx.radio.last";
const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Can’t reach Nexternel right now.");

/** My stations, loaded again whenever anyone changes them (on any screen). */
function useMyStations() {
  const [stations, setStations] = useState<RadioStation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api
      .radioStations()
      .then((r) => {
        setStations(r.stations);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useLiveChanges(["radio"], load, true);
  return { stations, setStations, error, setError };
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const r = e!.contentRect;
      setSize((s) => (Math.abs(s.w - r.width) < 1 && Math.abs(s.h - r.height) < 1 ? s : { w: r.width, h: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, ...size };
}

/** Ticks once a minute (for "Playing for" and the sleep timer). */
function useMinute() {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setN((n) => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
}

function duration(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Pill({ icon, label, onClick, active = false }: { icon: React.ReactNode; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; active?: boolean }) {
  return (
    <Button variant={active ? "contained" : "outlined"} size="small" startIcon={icon} onClick={onClick} sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>
      {label}
    </Button>
  );
}

export function RadioWidget({ widget }: { widget: WidgetInstance }) {
  const show = readRadioShow(widget.config);
  const player = useRadioPlayer();
  /** The radio on another screen (the latest one), shown while this screen is not playing. */
  const elsewhereAll = useRadioElsewhere();
  const elsewhere = elsewhereAll.length ? elsewhereAll[elsewhereAll.length - 1]! : null;
  const { stations, setStations, error, setError } = useMyStations();
  const box = useSize<HTMLDivElement>();
  const [finding, setFinding] = useState(false);
  const [sounding, setSounding] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [sleepMenu, setSleepMenu] = useState<HTMLElement | null>(null);
  useMinute();

  // The station on show: the one playing on this screen, else the one playing on another screen,
  // else the last one played here, else the first.
  const playingHere = Boolean(player.station && player.status !== "stopped");
  const shown = useMemo(() => {
    if (player.station && playingHere) return player.station;
    const there = elsewhere ? stations?.find((s) => s.uuid === elsewhere.station.uuid) : undefined;
    if (there) return there;
    if (player.station) return player.station;
    const last = typeof localStorage !== "undefined" ? localStorage.getItem(LAST_KEY) : null;
    return stations?.find((s) => s.uuid === last) ?? stations?.[0] ?? null;
  }, [player.station, playingHere, elsewhere, stations]);

  useEffect(() => {
    if (player.station) localStorage.setItem(LAST_KEY, player.station.uuid);
  }, [player.station]);

  const isShown = (st: RadioStation | null) => Boolean(st && player.station?.uuid === st.uuid);
  const on = isShown(shown) && (player.status === "playing" || player.status === "starting");
  const problem = isShown(shown) && player.status === "problem";
  const needsTouch = isShown(shown) && player.status === "needsTouch";

  const step = (dir: 1 | -1) => {
    if (!stations?.length) return;
    const i = shown ? stations.findIndex((s) => s.uuid === shown.uuid) : -1;
    const next = stations[(i + dir + stations.length) % stations.length]!;
    void play(next);
  };

  const toggle = () => {
    if (!shown) return;
    if (on) stop();
    else if (needsTouch || problem) retry();
    else void play(shown);
  };

  async function move(uuid: string, dir: -1 | 1) {
    if (!stations) return;
    const i = stations.findIndex((s) => s.uuid === uuid);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= stations.length) return;
    const next = [...stations];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setStations(next);
    try {
      await api.orderRadioStations(next.map((s) => s.uuid));
      announceLocalChange("radio");
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function remove(uuid: string) {
    if (!stations) return;
    setStations(stations.filter((s) => s.uuid !== uuid));
    try {
      await api.removeRadioStation(uuid);
      announceLocalChange("radio");
    } catch (err) {
      setError(errorText(err));
    }
  }

  // Panel size decides how much fits. Under 200 high or 250 wide: only logo, name and buttons.
  // Otherwise the whole player, in the middle of the panel; all details from 230 high,
  // Sound and Sleep timer as words from 310 high (icons below that), the lists from 420 high.
  const compact = box.w > 0 && (box.w < 250 || box.h < 200);
  const big = !compact && box.h >= 420;
  const lean = !compact && box.h < 230;
  const tight = !compact && box.h < 310;
  /** A narrow panel (a phone): the list's buttons go under the list instead of in its heading. */
  const narrow = box.w > 0 && box.w < 400;

  // The last 10 songs of this station (Nexternel keeps no more). The song playing now stays in the
  // list, marked, so pressing Play or Stop never changes how many lines there are.
  const recent = player.now.recent.slice(0, 10);
  const showRecent = big && show.recent && isShown(shown) && recent.length > 0;
  const showStations = big && show.stations;
  useReportPanelItems(
    stations ? { ...ITEM_NEEDS.listRow, itemPx: 52, count: (showStations ? Math.max(1, stations.length) : 0) + (showRecent ? recent.length : 0), across: 1, extraPx: 330 + (showStations ? 40 : 0) + (showRecent ? 40 : 0) } : null,
    true
  );

  const playButton = (size: number) => (
    <IconButton
      onClick={toggle}
      disabled={!shown}
      aria-label={on ? "Stop" : "Play"}
      sx={(t) => ({
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: `${Math.max(8, t.nx.radiusUnit * 1.25)}px`,
        bgcolor: "primary.main",
        color: "primary.contrastText",
        "&:hover": { bgcolor: "primary.dark" },
        "&.Mui-disabled": { bgcolor: "action.disabledBackground" },
      })}
    >
      {on ? <StopRoundedIcon sx={{ fontSize: size * 0.5 }} /> : <PlayArrowRoundedIcon sx={{ fontSize: size * 0.55 }} />}
    </IconButton>
  );

  const stepButton = (dir: 1 | -1, size = 44) => (
    <IconButton
      onClick={() => step(dir)}
      disabled={!stations || stations.length < 2}
      aria-label={dir < 0 ? "Previous station" : "Next station"}
      sx={(t) => ({ width: size, height: size, flexShrink: 0, borderRadius: `${Math.max(6, t.nx.radiusUnit)}px`, border: `1px solid ${t.palette.primary.main}`, color: "primary.main" })}
    >
      {dir < 0 ? <SkipPreviousRoundedIcon /> : <SkipNextRoundedIcon />}
    </IconButton>
  );

  const warning = (
    <Typography variant="body2" color="error" sx={{ display: "flex", alignItems: "center", gap: 0.75 }} role="status">
      <WarningAmberRoundedIcon fontSize="small" />
      Station not answering
    </Typography>
  );
  const touchNote = (
    <Typography variant="body2" color="text.secondary" role="status">
      Press to play
    </Typography>
  );
  const song = on && player.now.title ? player.now.title : "";
  const away = !on && !problem && !needsTouch && elsewhere ? elsewhere : null;
  /** The station's name is said only when it is not the one on show (one found outside My stations). */
  const awayStation = away && away.station.uuid !== shown?.uuid ? away.station.name : "";

  const dialogs = (
    <>
      <RadioFindDialog open={finding} onClose={() => setFinding(false)} mine={stations ?? []} />
      <RadioSoundDialog open={sounding} onClose={() => setSounding(false)} />
    </>
  );

  if (!stations && error) return <PanelNotice>{error}</PanelNotice>;

  // No stations yet: one button to find some.
  if (stations && !stations.length && !player.station) {
    return (
      <Box ref={box.ref} sx={panelContentRootSx({ p: 1.5, gap: 1.5, alignItems: "center", justifyContent: "center" })}>
        <Typography variant="body2" color="text.secondary">
          No stations yet
        </Typography>
        <Button variant="contained" onClick={() => setFinding(true)}>
          Find stations
        </Button>
        {dialogs}
      </Box>
    );
  }

  if (compact) {
    // Narrow and tall: logo, name and buttons one under the other. Wide enough and tall enough:
    // logo and name, then the buttons and sound bars under them. Otherwise one row.
    const column = box.w < 250 && box.h >= 130;
    const stack = !column && box.w >= 250 && box.h >= 150;
    const steps = column ? box.w >= 150 : stack || box.w >= 360;
    const buttons = column && box.h < 240 ? 40 : 48;
    const logo = column
      ? Math.max(36, Math.min(120, box.h - buttons - 80, box.w - 24))
      : stack
        ? Math.max(40, Math.min(96, box.h - buttons - 24))
        : Math.max(36, Math.min(96, box.h - 8, box.w * 0.25));
    const name = (
      <Box sx={{ minWidth: 0, flex: column ? "0 0 auto" : 1, textAlign: column ? "center" : "left", maxWidth: "100%" }}>
        <Typography variant={stack ? "h6" : "subtitle1"} sx={{ fontWeight: "fontWeightBold" }} noWrap>
          {shown?.name ?? ""}
        </Typography>
        {problem ? (
          warning
        ) : needsTouch ? (
          touchNote
        ) : show.song && song ? (
          <Typography variant="body2" color="primary" noWrap>
            {song}
          </Typography>
        ) : away ? (
          <Typography variant="body2" color="primary" noWrap>
            On {away.screen}
          </Typography>
        ) : show.details && shown?.country ? (
          <Typography variant="body2" color="text.secondary" noWrap sx={{ display: "flex", alignItems: "center", justifyContent: column ? "center" : "flex-start", gap: 0.75 }}>
            <Flag code={shown.countryCode} />
            {shown.country}
          </Typography>
        ) : null}
      </Box>
    );
    const controls = (
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0, alignSelf: stack ? "stretch" : "auto" }}>
        {steps ? stepButton(-1, buttons) : null}
        {playButton(column ? buttons + 8 : 56)}
        {steps ? stepButton(1, buttons) : null}
        {stack && show.bars ? (
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", ml: 1 }}>
            <SoundBars height={40} active={on} grow />
          </Box>
        ) : null}
      </Box>
    );
    return (
      <Box
        ref={box.ref}
        sx={panelContentRootSx({
          p: 1.5,
          gap: column ? 0.75 : 1.5,
          overflow: "hidden",
          maskImage: "none",
          display: "flex",
          flexDirection: column || stack ? "column" : "row",
          alignItems: stack ? "stretch" : "center",
          justifyContent: "center",
        })}
      >
        {stack ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
            {shown ? <StationLogo station={shown} size={logo} dim={problem} /> : null}
            {name}
          </Box>
        ) : (
          <>
            {shown ? <StationLogo station={shown} size={logo} dim={problem} /> : null}
            {/* Too narrow for a readable name in one row: logo and Play only. */}
            {column || box.w >= 200 ? name : null}
          </>
        )}
        {controls}
        {dialogs}
      </Box>
    );
  }

  const kinds = shown ? musicKinds(shown.tags) : "";
  // On a narrow panel both rows of buttons fill the width in equal halves, so they line up.
  const half = narrow ? { flex: 1 } : {};
  const stationButtons = (
    <Box sx={{ display: "flex", gap: 1, flexShrink: 0, width: narrow ? "100%" : "auto" }}>
      {stations?.length ? (
        <Button size="small" variant="outlined" onClick={() => setArranging((a) => !a)} sx={{ ...half, minHeight: 0, height: narrow ? 36 : 30, py: 0 }}>
          {arranging ? "Done" : "Change"}
        </Button>
      ) : null}
      <Button size="small" variant="outlined" onClick={() => setFinding(true)} sx={{ ...half, minHeight: 0, height: narrow ? 36 : 30, py: 0 }}>
        Find stations
      </Button>
    </Box>
  );
  return (
    <Box ref={box.ref} sx={panelContentRootSx({ p: 1.5, gap: 1.25, overflow: "hidden", maskImage: "none", justifyContent: big ? "flex-start" : "center" })} data-nx-radio>
      {shown ? (
        <Box sx={{ display: "flex", gap: 2, alignItems: "flex-start", flexShrink: 0 }}>
          <StationLogo station={shown} size={lean ? 64 : box.w >= 420 && box.h >= 300 ? 112 : 84} dim={problem} />
          <Box sx={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
            <Typography variant="h5" sx={{ fontWeight: "fontWeightBold", lineHeight: 1.2 }} noWrap>
              {shown.name}
            </Typography>
            {show.details ? (
              <>
                {shown.country ? (
                  <Typography variant="body2" color="text.secondary" noWrap sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                    <Flag code={shown.countryCode} />
                    {[shown.country, shown.place].filter(Boolean).join(" · ")}
                  </Typography>
                ) : null}
                {!lean && (shown.language || kinds) ? (
                  <Typography variant="body2" color="text.secondary" noWrap>
                    {[shown.language.replace(/(^|,)\s*\p{L}/gu, (m) => m.toUpperCase()), kinds].filter(Boolean).join(" · ")}
                  </Typography>
                ) : null}
                <Box sx={{ display: lean ? "none" : "flex", flexWrap: "wrap", gap: 0.75, mt: 0.25 }}>
                  {quality(shown) ? <Chip>{quality(shown)}</Chip> : null}
                  {on && player.status === "playing" && player.since && Date.now() - player.since >= 60_000 ? (
                    <Chip>
                      <ScheduleRoundedIcon sx={{ fontSize: ICON_SIZE.inline }} /> Playing for {duration(Date.now() - player.since)}
                    </Chip>
                  ) : null}
                </Box>
              </>
            ) : null}
          </Box>
        </Box>
      ) : null}

      {/* One line that is always there (song, Playing, playing on another screen, or Stopped), so nothing below ever moves. */}
      <Box sx={{ minHeight: 28, display: "flex", alignItems: "center", flexShrink: 0, minWidth: 0 }}>
        {problem ? (
          warning
        ) : needsTouch ? (
          touchNote
        ) : show.song && song ? (
          <Typography variant="body1" noWrap>
            Now:{" "}
            <Box component="span" sx={{ color: "primary.main", fontWeight: "fontWeightMedium" }}>
              {song}
            </Box>
          </Typography>
        ) : away ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flex: 1 }}>
            <Typography variant="body1" noWrap sx={{ minWidth: 0, flex: 1 }}>
              Playing on{" "}
              <Box component="span" sx={{ color: "primary.main", fontWeight: "fontWeightMedium" }}>
                {away.screen}
              </Box>
              {awayStation ? `: ${awayStation}` : ""}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<StopRoundedIcon />}
              onClick={() => void stopElsewhere(away.id)}
              sx={{ flexShrink: 0, minHeight: 0, height: 28, py: 0 }}
            >
              Stop
            </Button>
          </Box>
        ) : (
          <Typography variant="body1" color="text.secondary" noWrap>
            {on ? "Playing" : "Stopped"}
          </Typography>
        )}
      </Box>

      {/* The buttons, with the sound bars in the free space beside them. */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
        {stepButton(-1)}
        {playButton(60)}
        {stepButton(1)}
        {show.bars ? (
          <Box sx={{ flex: 1, minWidth: 0, display: "flex", ml: 1 }}>
            <SoundBars height={44} active={on} grow />
          </Box>
        ) : null}
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
        <IconButton aria-label={player.sound.volume ? "Sound off" : "Sound on"} onClick={() => setSound({ volume: player.sound.volume ? 0 : 60 })} sx={{ color: "primary.main", ml: -1 }}>
          {player.sound.volume ? <VolumeUpRoundedIcon /> : <VolumeOffRoundedIcon />}
        </IconButton>
        <Slider size="small" value={player.sound.volume} min={0} max={100} onChange={(_, v) => setSound({ volume: v as number })} aria-label="Volume" sx={{ flex: 1, minWidth: 60, mr: 1 }} />
        {narrow ? null : (
          <Typography variant="body2" color="text.secondary" sx={{ width: 40, textAlign: "right", flexShrink: 0 }}>
            {player.sound.volume}%
          </Typography>
        )}
        {tight ? (
          // Not much height: Sound and Sleep timer as two icons at the end of the volume line.
          <>
            <IconButton aria-label="Sound" onClick={() => setSounding(true)} sx={{ color: "primary.main" }}>
              <TuneRoundedIcon />
            </IconButton>
            <IconButton
              aria-label={player.sleepAt ? `Sleep: off in ${duration(player.sleepAt - Date.now() + 59_000)}` : "Sleep timer"}
              onClick={(e) => setSleepMenu(e.currentTarget)}
              sx={player.sleepAt ? { bgcolor: "primary.main", color: "primary.contrastText", "&:hover": { bgcolor: "primary.dark" } } : { color: "primary.main" }}
            >
              <BedtimeOutlinedIcon />
            </IconButton>
          </>
        ) : null}
      </Box>

      <Box sx={{ display: tight ? "none" : "flex", gap: 1, flexShrink: 0, "& > button": half }}>
        <Pill icon={<TuneRoundedIcon />} label="Sound" onClick={() => setSounding(true)} />
        <Pill
          icon={<BedtimeOutlinedIcon />}
          label={player.sleepAt ? `Sleep: off in ${duration(player.sleepAt - Date.now() + 59_000)}` : "Sleep timer"}
          active={Boolean(player.sleepAt)}
          onClick={(e) => setSleepMenu(e.currentTarget)}
        />
      </Box>
      <Menu anchorEl={sleepMenu} open={Boolean(sleepMenu)} onClose={() => setSleepMenu(null)}>
        {[0, 15, 30, 45, 60, 90, 120, 180].map((m) => (
          <MenuItem
            key={m}
            selected={m === 0 ? !player.sleepAt : false}
            onClick={() => {
              setSleep(m);
              setSleepMenu(null);
            }}
          >
            {m === 0 ? "Off" : m < 120 ? `${m} min` : `${m / 60} h`}
          </MenuItem>
        ))}
      </Menu>

      {error ? <PanelNotice>{error}</PanelNotice> : null}

      {showRecent || showStations ? (
        // The framed lists: only this part scrolls when they are longer than the panel.
        <Box sx={[insetSx(), { flex: "1 1 0", minHeight: 96, overflow: "hidden", display: "flex", flexDirection: "column" }]}>
          <Box sx={{ ...panelScrollSx, minHeight: 0, display: "flex", flexDirection: "column" }}>
            {showStations && stations ? (
              <Box component="section" sx={{ flexShrink: 0 }}>
                <ListHeading label="My stations" count={stations.length} action={narrow ? undefined : stationButtons} />
                <Box component="ul" sx={listRowsSx}>
                  {stations.map((st, i) => (
                    <StationRow
                      key={st.uuid}
                      station={st}
                      playing={!arranging && isShown(st) && on}
                      onPress={arranging ? undefined : () => (isShown(st) && on ? stop() : void play(st))}
                      end={
                        arranging ? (
                          <Box sx={{ display: "flex", flexShrink: 0 }}>
                            <IconButton aria-label="Move up" disabled={i === 0} onClick={() => void move(st.uuid, -1)}>
                              <KeyboardArrowUpRoundedIcon />
                            </IconButton>
                            <IconButton aria-label="Move down" disabled={i === stations.length - 1} onClick={() => void move(st.uuid, 1)}>
                              <KeyboardArrowDownRoundedIcon />
                            </IconButton>
                            <IconButton aria-label="Remove" onClick={() => void remove(st.uuid)}>
                              <CloseRoundedIcon />
                            </IconButton>
                          </Box>
                        ) : null
                      }
                    />
                  ))}
                </Box>
              </Box>
            ) : null}
            {showRecent ? (
              <Box component="section" sx={{ flexShrink: 0 }}>
                <ListHeading label="Recent songs" />
                <Box component="ul" sx={listRowsSx}>
                  {recent.map((r, i) => {
                    const now = on && i === 0 && r.title === player.now.title;
                    return (
                      <Box
                        component="li"
                        key={`${r.at}-${r.title}`}
                        sx={(t) => ({
                          display: "flex",
                          gap: 1.5,
                          alignItems: "center",
                          px: 1.5,
                          minHeight: 40,
                          flexShrink: 0,
                          bgcolor: now ? `color-mix(in srgb, ${t.palette.primary.main} 14%, transparent)` : "transparent",
                          "&:not(:last-of-type)": { borderBottom: `1px solid ${t.palette.divider}` },
                        })}
                      >
                        <Typography variant="caption" color="text.secondary" sx={{ width: 40, flexShrink: 0 }}>
                          {time(r.at)}
                        </Typography>
                        <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>
                          {r.title}
                        </Typography>
                        {now ? (
                          <Typography variant="caption" color="primary" sx={{ flexShrink: 0 }}>
                            Playing
                          </Typography>
                        ) : null}
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            ) : null}
          </Box>
        </Box>
      ) : null}
      {showStations && narrow ? <Box sx={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>{stationButtons}</Box> : null}
      {dialogs}
    </Box>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      component="span"
      sx={(t) => ({ display: "inline-flex", alignItems: "center", gap: 0.5, border: `1px solid ${t.palette.divider}`, borderRadius: `${Math.max(4, t.nx.radiusUnit * 0.6)}px`, px: 0.75, py: 0.25 })}
    >
      {children}
    </Typography>
  );
}
