import ScheduleRoundedIcon from "@mui/icons-material/ScheduleRounded";
import { Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Menu, MenuItem, Stack, TextField } from "@mui/material";
import { isTimerMinutes, minutesText, TIMER_CHOICES, timeLeftText } from "@nexternel/domain";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import { ICON_SIZE, ITEM_TITLE_SIZE } from "../../lib/appearance/type";
import { useDashboardTileChrome } from "../../lib/dashboard-tile-context";
import { useItemTimer } from "../../lib/dashboard-data-runtime";
import { itemCanHaveTimer } from "../../lib/panel-timer-button";

/** How long "No answer" stays after a time was chosen and the item did not come on. */
const ERROR_SHOWN_MS = 10_000;
const HEIGHT_PX = 26;

export type TimerItem = { id: string; kind: string; name: string; hasCommand: boolean; sourceType?: string };

/** Whether this item shows its Timer button here: the panel has them, or its timer is running. */
export function useShowsTimer(item: TimerItem | null | undefined): boolean {
  const { timerButton } = useDashboardTileChrome();
  const timer = useItemTimer(item?.id).timer;
  return itemCanHaveTimer(item) && Boolean(timerButton || timer);
}

/** On for a set time, then off by itself. A clock; while the time runs, the time left. */
export function TimerButton({ item }: { item: TimerItem }) {
  const { timer, msLeft } = useItemTimer(item.id);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [other, setOther] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = useTimeLeft(timer ? msLeft : null);

  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(null), ERROR_SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [error]);

  const send = (what: () => Promise<unknown>) => {
    setMenu(null);
    setOther(false);
    setError(null);
    void what().catch((err: unknown) => setError(err instanceof Error ? err.message : "Command failed"));
  };
  const start = (minutes: number) => send(() => api.setTimer(item.id, minutes));

  const problem = error ?? timer?.problem ?? null;
  const text = problem ? "No answer" : left;
  return (
    <>
      <ButtonBase
        aria-label={`Timer, ${item.name}${text ? `: ${text}` : ""}`}
        aria-haspopup="menu"
        title={problem ?? "Timer"}
        onClick={(e) => setMenu(e.currentTarget)}
        sx={(t) => ({
          flexShrink: 0,
          position: "relative",
          height: HEIGHT_PX,
          minWidth: HEIGHT_PX,
          px: text ? "8px" : 0,
          borderRadius: 1,
          fontFamily: "inherit",
          fontSize: ITEM_TITLE_SIZE,
          fontWeight: "fontWeightBold",
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
          color: problem ? t.palette.error.contrastText : text ? t.palette.primary.contrastText : t.palette.primary.main,
          bgcolor: problem ? t.palette.error.main : text ? t.palette.primary.main : "transparent",
          // A finger needs more than the button shows.
          "&::after": { content: '""', position: "absolute", inset: "-8px -4px" },
          "&.Mui-focusVisible": { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
        })}
      >
        {text ?? <ScheduleRoundedIcon sx={{ fontSize: ICON_SIZE.title }} />}
      </ButtonBase>
      <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
        {timer ? <MenuItem onClick={() => send(() => api.cancelTimer(item.id))}>Stay on</MenuItem> : null}
        {TIMER_CHOICES.map((m) => (
          <MenuItem key={m} onClick={() => start(m)}>
            {minutesText(m)}
          </MenuItem>
        ))}
        <MenuItem
          onClick={() => {
            setMenu(null);
            setOther(true);
          }}
        >
          Other…
        </MenuItem>
      </Menu>
      {other ? <OtherTime name={item.name} onClose={() => setOther(false)} onStart={start} /> : null}
    </>
  );
}

function OtherTime({ name, onClose, onStart }: { name: string; onClose: () => void; onStart: (minutes: number) => void }) {
  const [hours, setHours] = useState("");
  const [minutes, setMinutes] = useState("");
  const total = Number(hours || 0) * 60 + Number(minutes || 0);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isTimerMinutes(total)) onStart(total);
  };
  return (
    <Dialog open onClose={onClose} maxWidth="xs">
      <form onSubmit={submit}>
        <DialogTitle>Timer · {name}</DialogTitle>
        <DialogContent>
          <Stack direction="row" spacing={2} sx={{ pt: 1 }}>
            <TextField label="Hours" value={hours} onChange={(e) => setHours(digits(e.target.value))} autoFocus fullWidth slotProps={{ htmlInput: { inputMode: "numeric" } }} />
            <TextField label="Minutes" value={minutes} onChange={(e) => setMinutes(digits(e.target.value))} fullWidth slotProps={{ htmlInput: { inputMode: "numeric" } }} />
          </Stack>
          {total > 24 * 60 ? <Box sx={{ mt: 1, color: "error.main", typography: "body2" }}>At most 24 hours</Box> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!isTimerMinutes(total)}>
            Start
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The time left in words, looked at every second; drawn again only when the words change. */
function useTimeLeft(msLeft: (() => number) | null): string | null {
  const [, setShown] = useState("");
  useEffect(() => {
    if (!msLeft) return;
    const id = window.setInterval(() => setShown(timeLeftText(msLeft())), 1000);
    return () => window.clearInterval(id);
  }, [msLeft]);
  return msLeft ? timeLeftText(msLeft()) : null;
}
