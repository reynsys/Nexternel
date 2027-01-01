import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Button, LinearProgress, Typography } from "@mui/material";
import { alpha, type Theme } from "@mui/material/styles";
import GppGoodRoundedIcon from "@mui/icons-material/GppGoodRounded";
import GppMaybeRoundedIcon from "@mui/icons-material/GppMaybeRounded";
import ShieldRoundedIcon from "@mui/icons-material/ShieldRounded";
import { Link } from "react-router-dom";
import { SECURITY_MODE_WORDS, type SecurityMode, type SecurityNow, type SecurityProblem } from "@nexternel/domain";
import { api } from "../api";
import { ButtonRow } from "../components/ButtonRow";
import { panelContentRootSx, panelScrollSx } from "../components/DashboardTileBody";
import { PanelNotice } from "../components/PanelNotice";
import { PanelTile } from "../components/PanelTile";
import { CodeWindow } from "../components/security/CodeWindow";
import { useDashboardTileChrome } from "../lib/dashboard-tile-context";
import { clockTime, shortDate } from "../lib/full-date";
import { useLiveChanges } from "../lib/live-changes";
import { usePanelItemsLink, useReportPanelItems } from "../lib/panel-items-context";
import { usePanelSize } from "../lib/panel-size-context";
import { hasPermission } from "../lib/permissions";
import { secondsLeft, securityLine, securityTitle, securityTone, sensorOrder, sensorTone, type SecurityTone } from "../lib/security-view";
import { useShellAuth } from "../skins/useShellAuth";

type Action = { what: "arm"; mode: SecurityMode; without?: string[] } | { what: "disarm" } | { what: "sirenOff" };
/** Something in the way: the code typed is kept for "Arm without it", and forgotten with the question. */
type Question = { mode: SecurityMode; problems: SecurityProblem[]; code?: string };

const QUESTION_MS = 60_000;
/** From this width the sensors stand beside the state; under it, below. */
const BESIDE_PX = 440;
const STATE_PX = 176;
const ROW_PX = 36;
const PHONE_ROWS = 8;

const COLOUR: Record<SecurityTone, string> = { off: "text.secondary", on: "primary.main", warn: "warning.main", alarm: "error.main" };
const ICON = { off: ShieldRoundedIcon, on: GppGoodRoundedIcon, warn: GppMaybeRoundedIcon, alarm: GppMaybeRoundedIcon };

/** "08:12", with its date when that is another day. */
const moment = (serverNow: number) => (iso: string) => (shortDate(iso) === shortDate(serverNow) ? clockTime(iso) : `${shortDate(iso, false)}, ${clockTime(iso)}`);

/** The Security panel: armed or not, who did it, the sensors, and the buttons. */
export function SecurityPanel({ title }: { title?: string }) {
  const { showBodyHeading } = useDashboardTileChrome();
  const { isAdmin, permissions } = useShellAuth();
  const may = hasPermission(permissions, "controlRelays", Boolean(isAdmin));
  const maySettings = hasPermission(permissions, "viewSystem", Boolean(isAdmin));
  const { width, height } = usePanelSize();
  const link = usePanelItemsLink();
  const narrow = link?.narrow ?? false;

  const [now, setNow] = useState<SecurityNow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<{ action: Action; error: string | null } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  /** The server's clock minus this screen's: a wall screen's clock may be wrong. */
  const ahead = useRef(0);
  const [, setSecond] = useState(0);

  const load = useCallback(async () => {
    try {
      const next = await api.security();
      ahead.current = new Date(next.now).getTime() - Date.now();
      setNow(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not load");
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveChanges(["security", "capabilities", "devices"], load);

  const counting = now?.phase === "leaving" || now?.phase === "entering";
  useEffect(() => {
    if (!counting) return undefined;
    const t = setInterval(() => setSecond((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [counting]);
  useEffect(() => {
    if (!question) return undefined;
    const t = setTimeout(() => setQuestion(null), QUESTION_MS);
    return () => clearTimeout(t);
  }, [question]);
  const phase = now?.phase;
  useEffect(() => {
    // Armed on another screen meanwhile, or it did not work a while ago.
    setFailed(null);
    if (phase !== "disarmed") setQuestion(null);
  }, [phase]);

  const rows = now?.sensors.length ?? 0;
  const besideOnPhone = (link?.rowPx ?? 0) >= BESIDE_PX + 60;
  const listPx = rows ? Math.min(rows, PHONE_ROWS) * ROW_PX + 24 : 0;
  useReportPanelItems(now ? { minPx: 280, count: 1, across: 1, itemPx: besideOnPhone ? Math.max(STATE_PX, listPx) : STATE_PX + listPx } : null, true);

  async function run(action: Action, code?: string) {
    setBusy(true);
    setFailed(null);
    try {
      if (action.what === "arm") {
        const { problems } = await api.securityArm({ mode: action.mode, without: action.without, code });
        setQuestion(problems.length ? { mode: action.mode, problems, code } : null);
      } else if (action.what === "disarm") await api.securityDisarm(code);
      else await api.securitySirenOff(code);
      setAsking(null);
      await load();
    } catch (err) {
      const why = (err as { code?: string }).code;
      const text = err instanceof Error && err.message ? err.message : "It did not work";
      if (why === "code_needed") setAsking({ action, error: null });
      else if (why === "wrong_code") setAsking({ action, error: text });
      else {
        setAsking(null);
        setFailed(text);
      }
    } finally {
      setBusy(false);
    }
  }
  const press = (action: Action) => (now?.askCode ? setAsking({ action, error: null }) : void run(action));

  const heading =
    showBodyHeading && title ? (
      <Typography variant="subtitle2" noWrap sx={{ mb: 0.5, flexShrink: 0 }}>
        {title}
      </Typography>
    ) : null;
  if (!now) return error ? <PanelNotice>{error}</PanelNotice> : null;
  if (!now.sensors.length && now.phase === "disarmed") {
    return (
      <PanelTile sx={{ alignItems: "center", justifyContent: "center", gap: 1, p: 1, textAlign: "center" }}>
        <Typography variant="body2">No sensors yet</Typography>
        {maySettings ? (
          <Button component={Link} to="/admin/settings/security" variant="outlined" size="small">
            Choose sensors
          </Button>
        ) : null}
      </PanelTile>
    );
  }

  const serverNow = Date.now() + ahead.current;
  const left = secondsLeft(now.until, serverNow);
  const tone: SecurityTone = question ? "warn" : securityTone(now);
  const Icon = ICON[tone];
  const one = question?.problems.length === 1;
  const big = question ? question.problems.map((p) => p.text).join(", ") : securityTitle(now, left);
  const line = question ? `${SECURITY_MODE_WORDS[question.mode]} without ${one ? "it" : "them"}?` : securityLine(now, moment(serverNow));
  // A tall panel that is not wide has the room under the state.
  const beside = width >= BESIDE_PX && (width >= 560 || height < STATE_PX + 160);
  // Too low for a list under the buttons: the state alone (the list is in a larger panel).
  const showList = rows > 0 && (beside || narrow || height >= STATE_PX + 90);
  const low = !narrow && height < 150;
  // A panel one square wide: the two buttons under each other.
  const under = !low && !narrow && width > 0 && width < 230;
  const buttonCount = now.phase === "disarmed" || question || now.siren ? 2 : 1;
  const button = { flex: under ? "0 0 auto" : "1 1 0", width: under ? "100%" : undefined, minWidth: 0, minHeight: low || under ? 34 : narrow ? 48 : 42, px: 1, whiteSpace: "nowrap" } as const;

  return (
    <>
      <Box sx={panelContentRootSx({ overflow: "hidden", overflowY: "hidden" })}>
        {heading}
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: beside ? "row" : "column", gap: 1 }}>
          <PanelTile sx={{ flex: showList ? (beside ? "1.55 1 0" : "0 0 auto") : "1 1 0", height: "auto", minHeight: showList && !beside ? STATE_PX : 0, p: low || under ? 1 : 1.5, gap: under ? 0.5 : 1, ...(under ? panelScrollSx : {}) }}>
            {tone === "warn" || tone === "alarm" ? <Tint tone={tone} /> : null}
            <Box sx={{ display: "flex", alignItems: "center", gap: low || under ? 1 : 1.5, minWidth: 0, position: "relative" }}>
              <Icon sx={{ fontSize: low || under ? 28 : 44, color: COLOUR[tone], flexShrink: 0 }} />
              <Box sx={{ minWidth: 0 }} role="status">
                <Typography
                  component="div"
                  sx={{
                    fontSize: question ? "clamp(1rem, 5cqi, 1.5rem)" : low ? "1.15rem" : "clamp(1.2rem, 6cqi, 2rem)",
                    fontWeight: "fontWeightBold",
                    lineHeight: 1.15,
                    fontVariantNumeric: "tabular-nums",
                    overflow: "hidden",
                    display: "-webkit-box",
                    WebkitBoxOrient: "vertical",
                    WebkitLineClamp: 2,
                  }}
                >
                  {big}
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.25, overflow: "hidden", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: low || (under && buttonCount > 1) ? 1 : 2 }} color={tone === "off" || tone === "on" ? "text.secondary" : "text.primary"}>
                  {line}
                </Typography>
              </Box>
            </Box>
            {counting && !low ? (
              <LinearProgress variant="determinate" color="warning" value={Math.min(100, (left / Math.max(1, now.length)) * 100)} sx={{ height: 6, borderRadius: 3 }} aria-label="Time left" />
            ) : null}
            {failed ? (
              <Typography variant="body2" color="error" role="alert" sx={{ position: "relative" }}>
                {failed}
              </Typography>
            ) : null}
            {may ? (
              <ButtonRow direction={under ? "column" : "row"} flexWrap="nowrap" sx={{ mt: "auto", position: "relative" }}>
                {question ? (
                  <>
                    <Button variant="outlined" disabled={busy} onClick={() => setQuestion(null)} sx={button}>
                      Cancel
                    </Button>
                    <Button variant="contained" disabled={busy} onClick={() => void run({ what: "arm", mode: question.mode, without: question.problems.map((p) => p.id) }, question.code)} sx={button}>
                      {one ? "Arm without it" : "Arm without them"}
                    </Button>
                  </>
                ) : now.phase === "disarmed" ? (
                  (["home", "away"] as const).map((mode) => (
                    <Button key={mode} variant="outlined" disabled={busy} onClick={() => press({ what: "arm", mode })} sx={button}>
                      {SECURITY_MODE_WORDS[mode]}
                    </Button>
                  ))
                ) : (
                  <>
                    {now.siren ? (
                      <Button variant="outlined" disabled={busy} onClick={() => press({ what: "sirenOff" })} sx={button}>
                        Siren off
                      </Button>
                    ) : null}
                    <Button variant={now.phase === "alarm" ? "contained" : "outlined"} color={now.phase === "alarm" ? "error" : "primary"} disabled={busy} onClick={() => press({ what: "disarm" })} sx={button}>
                      Disarm
                    </Button>
                  </>
                )}
              </ButtonRow>
            ) : null}
          </PanelTile>
          {showList ? (
            <PanelTile sx={{ flex: "1 1 0", height: "auto" }}>
              <Box component="ul" aria-label="Sensors" sx={{ ...panelScrollSx, flex: 1, minHeight: 0, m: 0, px: 1.5, py: 0.5, listStyle: "none", display: "flex", flexDirection: "column" }}>
                {sensorOrder(now).map((s) => {
                  const t = sensorTone(s, now);
                  const attention = t === "alarm" || t === "warn";
                  return (
                    <Box component="li" key={s.id} sx={{ flex: `1 0 ${narrow ? ROW_PX : 27}px`, maxHeight: 48, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                      <Typography variant="body2" noWrap title={s.name} sx={{ minWidth: 0 }} color={t === "unused" ? "text.secondary" : "text.primary"}>
                        {s.name}
                      </Typography>
                      <Typography variant="body2" noWrap sx={{ flexShrink: 0 }} fontWeight={attention ? "fontWeightBold" : undefined} color={t === "alarm" ? "error.main" : t === "warn" ? "warning.main" : "text.secondary"}>
                        {t === "unused" ? "Not used" : s.text}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            </PanelTile>
          ) : null}
        </Box>
      </Box>
      {asking ? (
        <CodeWindow
          title={asking.action.what === "arm" ? SECURITY_MODE_WORDS[asking.action.mode] : asking.action.what === "disarm" ? "Disarm" : "Siren off"}
          error={asking.error}
          busy={busy}
          onCancel={() => setAsking(null)}
          onCode={(code) => {
            setAsking({ action: asking.action, error: null });
            void run(asking.action, code);
          }}
        />
      ) : null}
    </>
  );
}

/** Orange or red over the tile as the Look draws it, and round its edge. */
function Tint({ tone }: { tone: "warn" | "alarm" }) {
  const main = (t: Theme) => (tone === "alarm" ? t.palette.error.main : t.palette.warning.main);
  return <Box aria-hidden sx={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none", bgcolor: (t) => alpha(main(t), 0.14), boxShadow: (t) => `inset 0 0 0 2px ${main(t)}` }} />;
}
