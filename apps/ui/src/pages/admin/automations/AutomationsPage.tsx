import { useEffect, useMemo, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Switch, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import HourglassEmptyRoundedIcon from "@mui/icons-material/HourglassEmptyRounded";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import RemoveCircleOutlineIcon from "@mui/icons-material/RemoveCircleOutline";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { AUTOMATION_PARTS } from "@nexternel/domain";
import { api, type Automation, type AutomationPlace, type AutomationStatus, type Capability } from "../../../api";
import { ActivityList } from "../../../components/ActivityList";
import { PageHeader } from "../../../components/PageHeader";
import { PanelTile } from "../../../components/PanelTile";
import { useConfirm } from "../../../components/confirm/ConfirmProvider";
import { ICON_SIZE } from "../../../lib/appearance/type";
import { shortDateTime } from "../../../lib/full-date";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { contentSurfaceSx } from "../../../skins/surfaceStyles";
import { useShellAuth } from "../../../skins/useShellAuth";
import { AutomationEditor } from "./AutomationEditor";
import { fromAutomation, newDraft, type Draft } from "./draft";

const LOOK = {
  off: { icon: RemoveCircleOutlineIcon, color: "text.secondary" },
  never: { icon: RemoveCircleOutlineIcon, color: "text.secondary" },
  waiting: { icon: HourglassEmptyRoundedIcon, color: "text.secondary" },
  running: { icon: PlayArrowRoundedIcon, color: "success.main" },
  ok: { icon: CheckCircleOutlineIcon, color: "success.main" },
  problem: { icon: WarningAmberRoundedIcon, color: "warning.main" },
} as const;

function statusText(s: AutomationStatus): string {
  const at = s.at ? shortDateTime(s.at) : "";
  switch (s.kind) {
    case "off":
      return "Switched off";
    case "running":
      return `Running since ${at}`;
    case "ok":
      return `Last run ${at}`;
    case "waiting":
      return `Waiting: ${s.text}`;
    case "problem":
      return at ? `${at}: ${s.text}` : (s.text ?? "");
    case "never":
      return s.nextAt ? `First run ${shortDateTime(s.nextAt)}` : "Has not run";
  }
}

function Line({ label, text }: { label: string; text: string }) {
  return (
    <Box sx={{ display: "flex", gap: 1.5 }}>
      <Typography variant="body2" color="text.secondary" sx={{ width: "5.6em", flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {text}
      </Typography>
    </Box>
  );
}

/** Automations: one box each (what it does, how its last run went), and the window to make or change one. */
export function AutomationsPage() {
  const { confirm } = useConfirm();
  const { isAdmin, permissions } = useShellAuth();
  const may = (key: "editDevices" | "controlRelays") => hasPermission(permissions, key, Boolean(isAdmin));
  const canEdit = may("editDevices") && may("controlRelays");
  const [list, setList] = useState<Automation[] | null>(null);
  const [items, setItems] = useState<Capability[]>([]);
  const [place, setPlace] = useState<AutomationPlace | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [activityOf, setActivityOf] = useState<Automation | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const [a, c] = await Promise.all([api.automations(), api.capabilities()]);
      setList(a.automations);
      setPlace(a.place);
      setItems(c.capabilities);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the automations");
    }
  }
  useEffect(() => {
    void load();
    // A box also changes by itself (a check that becomes so, a device going offline).
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, []);
  useLiveChanges(["automations", "devices", "capabilities"], () => void load());
  const byId = useMemo(() => new Map(items.map((c) => [c.id, c])), [items]);

  async function change(what: () => Promise<unknown>, failed: string) {
    try {
      await what();
      await load();
    } catch (err) {
      await load();
      setError(err instanceof Error ? err.message : failed);
    }
  }

  async function remove(a: { id: string; name: string }) {
    if (!(await confirm({ title: `Delete ${a.name}?`, confirmLabel: "Delete" }))) return;
    setEditing(null);
    try {
      await api.deleteAutomation(a.id);
    } catch (err) {
      const why = err instanceof Error ? err.message : "Could not delete the automation";
      if (!(await confirm({ title: `Delete ${a.name} anyway?`, message: why, confirmLabel: "Delete anyway" }))) return load();
      return change(() => api.deleteAutomation(a.id, true), "Could not delete the automation");
    }
    await load();
  }

  return (
    <Stack spacing={2}>
      <PageHeader
        title="Automations"
        actions={
          canEdit ? (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing(newDraft())}>
              Add automation
            </Button>
          ) : null
        }
      />
      {error ? (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      ) : null}
      {list && !list.length ? <Typography color="text.secondary">No automations.</Typography> : null}

      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 340px), 1fr))", gap: 2 }}>
        {list?.map((a) => {
          const status = a.status ?? { kind: "never" as const, at: null, text: null, nextAt: null };
          const { icon: Icon, color } = LOOK[status.kind];
          return (
            <Paper
              key={a.id}
              variant="outlined"
              component="section"
              aria-label={a.name}
              sx={[
                {
                  display: "flex",
                  flexDirection: "column",
                  borderRadius: "var(--nx-panel-radius, 20px)",
                  border: "var(--nx-panel-border, 1px solid rgba(255,255,255,0.12))",
                  boxShadow: "var(--nx-panel-shadow, none)",
                  p: "var(--nx-panel-inset, 4px)",
                  gap: "6px",
                },
                contentSurfaceSx(),
              ]}
            >
              <Stack direction="row" alignItems="center" spacing={1} sx={{ px: "var(--nx-title-inset, 8px)", minHeight: 48 }}>
                <Typography variant="subtitle2" component="h2" sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {a.name}
                </Typography>
                {canEdit ? (
                  <Tooltip title={`Edit ${a.name}`}>
                    <Button variant="outlined" size="small" aria-label={`Edit ${a.name}`} onClick={() => setEditing(fromAutomation(a, byId))} sx={{ minWidth: 36, width: 36, minHeight: 36, height: 36, p: 0 }}>
                      <EditOutlinedIcon fontSize="small" />
                    </Button>
                  </Tooltip>
                ) : null}
                <Switch
                  checked={a.enabled}
                  disabled={!canEdit}
                  onChange={(_e, on) => {
                    setList((l) => l?.map((x) => (x.id === a.id ? { ...x, enabled: on } : x)) ?? null);
                    void change(() => api.enableAutomation(a.id, on), "Could not switch the automation");
                  }}
                  slotProps={{ input: { "aria-label": a.name } }}
                />
              </Stack>
              <PanelTile sx={{ p: 1.5, gap: 0.75 }}>
                <Line label={AUTOMATION_PARTS.when} text={a.words.when} />
                {a.words.onlyIf ? <Line label={AUTOMATION_PARTS.onlyIf} text={a.words.onlyIf} /> : null}
                <Line label={AUTOMATION_PARTS.then} text={a.words.then} />
                {a.words.after ? <Line label={AUTOMATION_PARTS.after} text={a.words.after} /> : null}
                <Box sx={{ flex: 1 }} />
                <Box sx={{ display: "flex", gap: 1, alignItems: "center", pt: 1, mt: 0.5, borderTop: 1, borderColor: "divider" }}>
                  <Icon sx={{ fontSize: ICON_SIZE.title, color, flexShrink: 0 }} />
                  <Typography variant="body2" color={color} sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    {statusText(status)}
                  </Typography>
                  <Button variant="outlined" size="small" onClick={() => setActivityOf(a)} sx={{ flexShrink: 0 }}>
                    Activity
                  </Button>
                </Box>
              </PanelTile>
            </Paper>
          );
        })}
      </Box>

      {editing ? (
        <AutomationEditor
          key={editing.id ?? "new"}
          start={editing}
          items={items}
          place={place}
          onPlace={setPlace}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
          onDelete={editing.id ? () => void remove({ id: editing.id!, name: editing.name }) : null}
        />
      ) : null}

      <Dialog open={Boolean(activityOf)} onClose={() => setActivityOf(null)} fullWidth maxWidth="sm">
        <DialogTitle>{activityOf ? `${activityOf.name}: activity` : ""}</DialogTitle>
        <DialogContent>{activityOf ? <ActivityList automationId={activityOf.id} showFilters={false} pageSize={50} /> : null}</DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button variant="contained" onClick={() => setActivityOf(null)}>
            Close
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
