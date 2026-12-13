import { useEffect, useState } from "react";
import { Alert, Box, CircularProgress, Typography } from "@mui/material";
import { api, type AnywhereView, type SystemInfo, type SystemReading } from "../../../api";
import { GroupHeading, Spark, Tile, TileGrid, duration, when, type Tone } from "./system-parts";

/** Readings come once a minute; the page asks again at the same pace while it is open. */
const REFRESH_MS = 60_000;

const gb = (mb: number) => (mb / 1024).toFixed(1);

/** The highest value of the last 24 hours and when it was, e.g. "Highest 38 % at 13 Dec, 03:00". */
function highest(readings: SystemReading[], pick: (r: SystemReading) => number | null, unit: string): string | null {
  let best: SystemReading | null = null;
  let bestValue = -Infinity;
  for (const r of readings) {
    const v = pick(r);
    if (v != null && v > bestValue) {
      bestValue = v;
      best = r;
    }
  }
  return best ? `Highest ${Math.round(bestValue)} ${unit} at ${when(best.at)}` : null;
}

const ANYWHERE_TONE: Record<AnywhereView["light"], Tone> = { green: "good", orange: "warn", red: "bad", off: "off" };

/** Settings → System → Overview: Health (one tile per part), Readings of the last 24 hours, the Computer. */
export function SystemOverview() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [readings, setReadings] = useState<SystemReading[]>([]);
  const [anywhere, setAnywhere] = useState<AnywhereView | null>(null);
  const [localName, setLocalName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = () => {
      if (document.visibilityState !== "visible") return;
      api
        .system()
        .then((i) => {
          setInfo(i);
          setError(null);
        })
        .catch((err) => setError(err instanceof Error ? err.message : "Could not load the system information"));
      api.systemReadings().then((r) => setReadings(r.readings)).catch(() => undefined);
      api.anywhere().then(setAnywhere).catch(() => setAnywhere(null));
    };
    load();
    api
      .httpsStatus()
      .then((s) => setLocalName(s.localAddresses[0]?.replace(/^https?:\/\//, "") ?? null))
      .catch(() => undefined);
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, []);

  if (!info) return error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24} />;

  const db = info.database === "ok";
  const mqtt = info.mqtt === "connected";
  const devices = info.devices;
  const temps = readings.map((r) => r.temperatureC).filter((v): v is number => v != null);
  const storage = info.storage;

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Health
      </Typography>
      {error ? (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          {error}
        </Alert>
      ) : null}
      <TileGrid min={140}>
        <Tile label="Nexternel" tone="good" value="Running" sub={`for ${duration(info.uptimeSeconds)}`} />
        <Tile label="Computer" tone="good" value="On" sub={info.hostUptimeSeconds != null ? `for ${duration(info.hostUptimeSeconds)}` : undefined} />
        <Tile label="Database" tone={db ? "good" : "bad"} value={db ? "Answering" : "Not answering"} />
        <Tile
          label="Device messages"
          tone={mqtt ? "good" : "bad"}
          value={mqtt ? "Connected" : "Not connected"}
          sub={mqtt ? (devices ? `${devices.online} of ${devices.total} devices sending` : undefined) : info.mqttError ?? undefined}
        />
        {anywhere ? (
          <Tile
            label="Nexternel Anywhere"
            tone={ANYWHERE_TONE[anywhere.light]}
            value={anywhere.setUp ? anywhere.text.replace(/\.$/, "") : "Not set up"}
            sub={anywhere.setUp && anywhere.name ? `${anywhere.name}${anywhere.domain}` : undefined}
          />
        ) : null}
      </TileGrid>

      <GroupHeading>Readings, last 24 hours</GroupHeading>
      <TileGrid min={220}>
        <Tile
          big
          label="Processor busy"
          value={info.cpu.loadPercent}
          unit="%"
          sub={highest(readings, (r) => r.cpuPercent, "%")}
        >
          <Spark values={readings.map((r) => r.cpuPercent)} colour="primary" low={0} high={100} />
        </Tile>
        {info.temperatureC != null || temps.length > 0 ? (
          <Tile
            big
            label="Temperature"
            value={info.temperatureC != null ? Math.round(info.temperatureC) : "—"}
            unit="°C"
            sub={highest(readings, (r) => r.temperatureC, "°C")}
          >
            <Spark values={temps} colour="warning" minSpan={10} />
          </Tile>
        ) : null}
        <Tile
          big
          label="Memory in use"
          value={gb(info.memory.usedMb)}
          unit={`of ${gb(info.memory.totalMb)} GB`}
          sub={info.memory.percent != null ? `${info.memory.percent} %` : undefined}
        >
          <Spark values={readings.map((r) => r.memoryUsedMb)} colour="secondary" low={0} high={info.memory.totalMb} />
        </Tile>
        {storage ? (
          <Tile big label="Storage in use" value={Math.round(storage.usedGb)} unit={`of ${Math.round(storage.totalGb)} GB`} sub={`${storage.percent} %`}>
            <Spark values={readings.map((r) => r.storageUsedGb).filter((v): v is number => v != null)} colour="success" low={0} high={storage.totalGb} />
          </Tile>
        ) : null}
      </TileGrid>

      <GroupHeading>Computer</GroupHeading>
      <TileGrid min={140}>
        <Tile label="Processor" value={info.cpu.model} />
        <Tile label="Cores" value={info.cpu.cores} />
        <Tile label="Address on the network" value={info.lanIp ?? "—"} />
        {localName ? <Tile label="Name on the network" value={localName} /> : null}
      </TileGrid>
    </Box>
  );
}
