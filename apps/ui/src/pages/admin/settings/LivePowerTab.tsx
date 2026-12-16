/**
 * Settings → Energy → Live power: the picture as it is on a dashboard, and beside it the devices it can name.
 * A tick shows at once in the picture, so it is clear what the list is for (Rey 16/12: a list of devices on
 * its own said nothing). The pencil changes a device's name, icon and colour, also of Everything else. The list scrolls inside its box; the page stays the same size with any number.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, Checkbox, IconButton, InputAdornment, List, ListItemButton, ListItemText, TextField, Typography, useTheme } from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import SearchIcon from "@mui/icons-material/Search";
import { api, type EnergyLook, type EnergyNow, type EnergySettings } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { useConfirm } from "../../../components/confirm";
import { LivePowerPicture, ringParts } from "../../../components/energy/LivePower";
import { NoMeters } from "../../../components/energy/NoMeters";
import { EditWindow, errorText } from "../../../components/EditWindow";
import { IconPicker } from "../../../components/IconPicker";
import { Swatch } from "../../../components/Swatch";
import { DEVICE_COLOURS, deviceIconId, ELSE_COLOUR, restLook, wattsText } from "../../../lib/energy";
import { ItemIcon } from "../../../lib/icons/ItemIcon";
import { setLeaveGuard } from "../../../lib/leave-guard";
import { usePanelPoll } from "../../../lib/usePanelPoll";
import { insetSx } from "../../../skins/surfaceStyles";

type Device = EnergySettings["devices"][number];
/** With more devices than this, a search is there. */
const SEARCH_FROM = 10;

export function LivePowerTab({ devices, canEdit, onSaved }: { devices: Device[]; canEdit: boolean; onSaved: () => Promise<void> }) {
  const { confirm } = useConfirm();
  const { palette } = useTheme();
  const [again, setAgain] = useState(0);
  const [editing, setEditing] = useState<Looked | null>(null);
  const { data: now } = usePanelPoll(() => api.energyNow(), 5_000, [again]);
  /** The ticks while they are being changed; null = as saved. */
  const [draft, setDraft] = useState<ReadonlySet<string> | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOn = (d: Device) => (draft ? draft.has(d.id) : d.on);
  const changed = draft !== null && devices.some((d) => d.on !== draft.has(d.id));

  useEffect(() => {
    if (!changed) return undefined;
    setLeaveGuard((go) => void confirm({ title: "Leave without saving?", confirmLabel: "Leave" }).then((yes) => yes && go()));
    return () => setLeaveGuard(null);
  }, [changed, confirm]);

  const tick = useCallback(
    (id: string) =>
      setDraft((was) => {
        const next = new Set(was ?? devices.filter((d) => d.on).map((d) => d.id));
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [devices],
  );
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.energyDevices(devices.filter(isOn).map((d) => d.id));
      await onSaved();
      setDraft(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const icons = new Map(now?.devices.map((d) => [d.id, d]) ?? []);
  const picture: EnergyNow | null = now ? { ...now, devices: devices.filter(isOn).map((d) => icons.get(d.id) ?? { id: d.id, name: d.name, icon: d.icon, colour: d.colour, watts: d.watts }) } : null;
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return devices.filter((d) => words.every((w) => `${d.name} ${d.room ?? ""}`.toLowerCase().includes(w)));
  }, [devices, query]);
  const rest = restLook(now?.rest, devices.some(isOn), palette.primary.main);
  const colours = new Map(picture ? ringParts(picture, palette.primary.main).parts.map((p) => [p.id, p.colour]) : []);
  const pencil = (name: string, look: () => Looked) => (
    <IconButton size="small" aria-label={`Edit ${name}`} onClick={() => setEditing(look())}>
      <EditOutlinedIcon fontSize="small" />
    </IconButton>
  );
  const height = { xs: "auto", md: 460 } as const;

  const restRow = (
    <Box sx={[insetSx(), { p: 0, pl: 2, pr: 0.5, py: 0.5, display: "flex", alignItems: "center", gap: 1.5, flexShrink: 0 }]}>
      {rest.icon ? <ItemIcon iconId={rest.icon} kind="power" sx={{ color: rest.colour }} /> : <MoreHorizRoundedIcon sx={{ color: rest.colour }} />}
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
        {rest.name}
      </Typography>
      {pencil(rest.name, () => ({ id: "else", name: rest.name, autoName: devices.some(isOn) ? "Everything else" : "Home", icon: now?.rest?.icon ?? null, autoIcon: devices.some(isOn) ? "power" : "home", colour: now?.rest?.colour ?? null, shownColour: rest.colour }))}
    </Box>
  );

  return (
    <>
      {editing ? (
        <LookWindow
          look={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await onSaved();
            setAgain((n) => n + 1);
            setEditing(null);
          }}
        />
      ) : null}
      <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 3fr) minmax(300px, 2fr)" } }}>
        <Box sx={[insetSx(), { height: { xs: 320 + (Math.min(devices.filter(isOn).length, DEVICE_COLOURS.length) + 1) * 44, md: 460 }, minWidth: 0, overflow: "hidden", display: "flex", flexDirection: "column" }]}>
          {picture ? picture.meter ? <LivePowerPicture data={picture} /> : <NoMeters text="No electricity meter yet" button="Add meter" /> : null}
        </Box>
        <Box sx={{ height, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <Typography variant="subtitle1" component="h2" fontWeight="fontWeightBold">
            Devices in the picture
          </Typography>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {devices.length > SEARCH_FROM ? (
            <TextField
              size="small"
              fullWidth
              placeholder="Search devices"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              slotProps={{
                htmlInput: { "aria-label": "Search devices" },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                },
              }}
            />
          ) : null}
          {devices.length ? (
            <>
              <Box sx={{ display: "flex", justifyContent: "space-between", px: 2 }}>
                <Typography variant="caption" color="text.secondary">
                  Device
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Using now
                </Typography>
              </Box>
              <List dense disablePadding sx={[insetSx(), { p: 0, flex: "0 1 auto", minHeight: 0, maxHeight: { xs: 360, md: "none" }, overflowY: "auto" }]}>
                {shown.map((d) => (
                  <Box component="li" key={d.id} sx={{ display: "flex", alignItems: "center", pr: 0.5, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
                    <ListItemButton disabled={!canEdit} onClick={() => tick(d.id)} sx={{ gap: 1, minWidth: 0 }}>
                      <Checkbox edge="start" size="small" checked={isOn(d)} tabIndex={-1} disableRipple inputProps={{ "aria-label": d.name }} />
                      <ListItemText primary={d.name} secondary={d.room} primaryTypographyProps={{ variant: "body2" }} secondaryTypographyProps={{ variant: "caption" }} />
                      <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0, whiteSpace: "nowrap" }}>
                        {d.watts === null ? "No reading" : wattsText(d.watts)}
                      </Typography>
                    </ListItemButton>
                    {canEdit ? (
                      // Its name, icon and colour are for what is in the picture.
                      <Box sx={{ width: 36, flexShrink: 0 }}>
                        {d.on && isOn(d) ? pencil(d.name, () => ({ id: d.id, name: d.name, autoName: d.autoName, icon: d.ownIcon, autoIcon: d.autoIcon ?? deviceIconId(d.autoName), colour: d.colour, shownColour: colours.get(d.id) ?? palette.primary.main })) : null}
                      </Box>
                    ) : null}
                  </Box>
                ))}
                {shown.length ? null : (
                  <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                    Nothing matches your search.
                  </Typography>
                )}
              </List>
              {now && now.home !== null && canEdit ? restRow : null}
              {canEdit ? (
                <ButtonRow direction="row" justifyContent="flex-end" sx={{ mt: "auto", pt: 1 }}>
                  <Button variant="outlined" disabled={busy || !changed} onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                  <Button variant="contained" disabled={busy || !changed} onClick={() => void save()}>
                    {busy ? "Saving…" : "Save"}
                  </Button>
                </ButtonRow>
              ) : null}
            </>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                No device measures its own power yet.
              </Typography>
              {now && now.home !== null && canEdit ? restRow : null}
            </>
          )}
        </Box>
      </Box>
    </>
  );
}

/** What the pencil changes: a device, or Everything else ("else"). */
type Looked = { id: string; name: string; /** Without a name of its own. */ autoName: string; icon: string | null; autoIcon: string; colour: string | null; /** The colour it has in the picture. */ shownColour: string };

/** More than the automatic ones, for who wants another. */
const COLOURS = [...DEVICE_COLOURS, "#f47230", "#1a9fc0", "#e5484d", ELSE_COLOUR];
const COLOUR_WORDS = ["Blue", "Green", "Purple", "Gold", "Pink", "Dark green", "Orange", "Turquoise", "Red", "Grey"];

function LookWindow({ look, onClose, onSaved }: { look: Looked; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(look.name);
  const [icon, setIcon] = useState(look.icon ?? "auto");
  const [colour, setColour] = useState(look.colour);
  const [picking, setPicking] = useState(false);
  return (
    <EditWindow
      title={look.name}
      onClose={onClose}
      save={async () => {
        const body: { id: string } & EnergyLook = { id: look.id, icon, colour: colour ?? "" };
        if (name.trim() !== look.autoName) body.name = name;
        await api.energyLook(body);
        await onSaved();
      }}
    >
      <TextField size="small" fullWidth label="Name" placeholder={look.autoName} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
      <Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Icon
        </Typography>
        <ButtonRow direction="row" alignItems="center">
          <ItemIcon iconId={icon === "auto" ? look.autoIcon : icon} kind="power" sx={{ color: colour ?? look.shownColour }} />
          <Button variant="outlined" size="small" onClick={() => setPicking(!picking)}>
            Change icon
          </Button>
        </ButtonRow>
        {picking ? (
          <Box sx={{ mt: 1.5 }}>
            <IconPicker inline open value={icon} autoIconId={look.autoIcon} autoLabel="Automatic" onChange={setIcon} onClose={() => setPicking(false)} />
          </Box>
        ) : null}
      </Box>
      <Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Colour
        </Typography>
        <ButtonRow direction="row" flexWrap="wrap" alignItems="center" useFlexGap>
          {COLOURS.map((c, i) => (
            <Swatch key={c} colour={c} label={COLOUR_WORDS[i]!} selected={colour === c} onClick={() => setColour(c)} />
          ))}
          <TextField
            size="small"
            type="color"
            label="Any colour"
            value={colour ?? look.shownColour}
            onChange={(e) => setColour(e.target.value)}
            sx={{ width: 90, "& input": { cursor: "pointer", p: 0.5, height: 28 } }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <Button variant="outlined" size="small" disabled={colour === null} onClick={() => setColour(null)}>
            Automatic
          </Button>
        </ButtonRow>
      </Box>
    </EditWindow>
  );
}
