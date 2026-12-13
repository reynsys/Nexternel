import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Box, Button, ButtonBase, IconButton, InputBase, Typography, alpha } from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import { api, type ListItem, type ListWithItems, type WidgetInstance } from "../../api";
import { panelContentRootSx, panelScrollSx } from "../../components/DashboardTileBody";
import { PanelNotice } from "../../components/PanelNotice";
import { useDashboardTileChrome } from "../../lib/dashboard-tile-context";
import { announceLocalChange, useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { insetSx } from "../../skins/surfaceStyles";
import { ICON_SIZE } from "../../lib/appearance/type";
import { readListId } from "./list-config";

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Can’t reach Nexternel right now.");

/** The chosen list, loaded again whenever anyone changes a list (on any screen). */
function useList(listId: string) {
  const [list, setList] = useState<ListWithItems | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!listId) return;
    api
      .list(listId)
      .then((r) => {
        setList(r.list);
        setMissing(false);
        setError(null);
      })
      .catch((err: unknown) => {
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          setList(null);
          setMissing(true);
        } else setError(errorText(err));
      });
  }, [listId]);
  useEffect(() => {
    setList(null);
    setMissing(false);
    load();
  }, [load]);
  useLiveChanges(["lists"], load, Boolean(listId));
  return { list, setList, missing, error, setError };
}

/** The tick: a rounded square like the other parts, filled with a tick when done. */
function TickBox({ done }: { done: boolean }) {
  return (
    <Box
      aria-hidden
      sx={(t) => ({
        width: 24,
        height: 24,
        flexShrink: 0,
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: `${Math.max(4, Math.min(t.nx.radiusUnit * 0.75, 8))}px`,
        border: `2px solid ${done ? t.palette.primary.main : t.palette.text.secondary}`,
        backgroundColor: done ? t.palette.primary.main : "transparent",
        color: t.palette.primary.contrastText,
      })}
    >
      {done ? <CheckRoundedIcon sx={{ fontSize: ICON_SIZE.title }} /> : null}
    </Box>
  );
}

/** One thing on the list, a row with a line under it; pressing anywhere on the row ticks it. */
function Row({ item, onTick }: { item: ListItem; onTick: (item: ListItem) => void }) {
  return (
    <ButtonBase
      component="li"
      data-nx-list-row
      role="checkbox"
      aria-checked={item.done}
      onClick={() => onTick(item)}
      sx={(t) => ({
        width: "100%",
        flexShrink: 0,
        justifyContent: "flex-start",
        gap: 1.25,
        minHeight: 44,
        px: 1.5,
        py: 0.75,
        textAlign: "left",
        "&:not(:last-of-type)": { borderBottom: `1px solid ${t.palette.divider}` },
        "@media (hover: hover)": { "&:hover": { bgcolor: "action.hover" } },
      })}
    >
      <TickBox done={item.done} />
      <Typography
        variant="body1"
        sx={{
          minWidth: 0,
          overflowWrap: "anywhere",
          color: item.done ? "text.secondary" : "text.primary",
          textDecoration: item.done ? "line-through" : "none",
        }}
      >
        {item.text}
      </Typography>
    </ButtonBase>
  );
}

/** A part's heading: a grey bar like the headings in Nexternel's other lists; it stays in view while the list scrolls. */
function Heading({ label, count, action }: { label: string; count: number; action?: ReactNode }) {
  return (
    <Box
      sx={(t) => ({
        position: "sticky",
        top: 0,
        zIndex: 1,
        display: "flex",
        alignItems: "center",
        gap: 1,
        minHeight: 40,
        px: 1.5,
        flexShrink: 0,
        backgroundColor: t.palette.background.paper,
        backgroundImage: `linear-gradient(${alpha(t.palette.text.primary, 0.08)}, ${alpha(t.palette.text.primary, 0.08)})`,
        borderBottom: `1px solid ${t.palette.divider}`,
        "&:not(:first-of-type)": { borderTop: `1px solid ${t.palette.divider}` },
      })}
    >
      <Typography variant="body2" sx={{ fontWeight: "fontWeightBold", flex: 1, minWidth: 0 }} noWrap>
        {label} ({count})
      </Typography>
      {action}
    </Box>
  );
}

const rowsSx = { listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column" } as const;

export function ListWidget({ widget }: { widget: WidgetInstance }) {
  const listId = readListId(widget.config);
  const { list, setList, missing, error, setError } = useList(listId);
  // Every List panel on this screen loads again (other screens hear it from Nexternel).
  const changed = () => announceLocalChange("lists");
  const { setTitleExtras } = useDashboardTileChrome();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Without its own title the panel is called by its list's name, renamed with it everywhere.
  const ownTitle = Boolean(widget.title?.trim());
  const name = list?.name ?? null;
  useEffect(() => {
    if (!setTitleExtras || ownTitle || !name) return;
    setTitleExtras({ title: name, tools: null });
    return () => setTitleExtras(null);
  }, [setTitleExtras, ownTitle, name]);

  const open = list?.items.filter((i) => !i.done) ?? [];
  const done = list?.items.filter((i) => i.done) ?? [];
  // On a narrow screen the panel grows to show the whole list: the Add box, a heading per part and a row per thing.
  useReportPanelItems(list ? { ...ITEM_NEEDS.listRow, count: Math.max(1, open.length) + done.length + 1, across: 1, extraPx: 40 * (done.length ? 2 : 1) + 24 } : null, true);

  async function add(e: FormEvent) {
    e.preventDefault();
    const words = text.replace(/\s+/g, " ").trim();
    if (!words || !listId || busy) return;
    setBusy(true);
    try {
      await api.addToList(listId, words);
      setText("");
      setError(null);
      changed();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  function tick(item: ListItem) {
    if (!list) return;
    const now = new Date().toISOString();
    // The tick shows at once; the server's answer follows (and every other screen hears of it).
    setList({ ...list, items: list.items.map((i) => (i.id === item.id ? { ...i, done: !i.done, doneAt: i.done ? null : now } : i)) });
    api
      .setListItemDone(list.id, item.id, !item.done)
      .then(() => setError(null))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(changed);
  }

  function clear() {
    if (!list) return;
    setList({ ...list, items: list.items.filter((i) => !i.done) });
    api
      .clearListDone(list.id)
      .then(() => setError(null))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(changed);
  }

  if (!listId) return <PanelNotice>No list chosen</PanelNotice>;
  if (missing) return <PanelNotice>This list was deleted</PanelNotice>;

  return (
    <Box sx={panelContentRootSx({ p: 1, gap: 1, overflow: "hidden", maskImage: "none" })} data-nx-list>
      <Box
        component="form"
        onSubmit={add}
        sx={[insetSx(), { display: "flex", alignItems: "center", gap: 0.5, pl: 1.5, pr: 0.5, minHeight: 44, flexShrink: 0 }]}
      >
        <InputBase
          inputRef={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add"
          inputProps={{ maxLength: 200, "aria-label": "Add to the list", enterKeyHint: "done" }}
          sx={{ flex: 1, minWidth: 0 }}
        />
        <IconButton type="submit" aria-label="Add" disabled={!text.trim() || busy} color="primary">
          <AddRoundedIcon />
        </IconButton>
      </Box>
      {error ? <PanelNotice>{error}</PanelNotice> : null}
      {list ? (
        // The framed list: only this part scrolls when the list is longer than the panel.
        <Box sx={[insetSx(), { flex: "0 1 auto", minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }]}>
          <Box data-nx-list-scroll sx={{ ...panelScrollSx, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <Heading label="To do" count={open.length} />
            {open.length ? (
              <Box component="ul" sx={rowsSx}>
                {open.map((i) => (
                  <Row key={i.id} item={i} onTick={tick} />
                ))}
              </Box>
            ) : (
              <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, minHeight: 44, display: "flex", alignItems: "center", flexShrink: 0 }}>
                Nothing to do
              </Typography>
            )}
            {done.length ? (
              <>
                <Heading
                  label="Done"
                  count={done.length}
                  action={
                    <Button size="small" onClick={clear} sx={{ flexShrink: 0, minHeight: 0, height: 30, py: 0 }}>
                      Remove ticked
                    </Button>
                  }
                />
                <Box component="ul" sx={rowsSx}>
                  {done.map((i) => (
                    <Row key={i.id} item={i} onTick={tick} />
                  ))}
                </Box>
              </>
            ) : null}
          </Box>
        </Box>
      ) : null}
    </Box>
  );
}
