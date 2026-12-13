import { useCallback, useEffect, useState } from "react";
import { Box, Button, FormControl, InputLabel, MenuItem, Select, TextField, Typography } from "@mui/material";
import { api, type ListSummary } from "../api";
import { useConfirm } from "./confirm";
import { announceLocalChange, useLiveChanges } from "../lib/live-changes";

const NEW = "__new__";
const NAME_MAX = 40;

type Props = {
  /** The chosen list's id ("" = none yet). */
  value: string;
  onChange: (listId: string) => void;
  /** The chosen list's name, for the Edit menu's heading (null: none chosen). */
  onName?: (name: string | null) => void;
};

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Can’t reach Nexternel right now.");

/**
 * A List panel's Content: which list it shows. Making, renaming and deleting a list happen at once
 * (every panel showing that list follows); which list this panel shows is saved with Apply.
 */
export function PanelListFields({ value, onChange, onName }: Props) {
  const { confirm } = useConfirm();
  const [lists, setLists] = useState<ListSummary[] | null>(null);
  const [mode, setMode] = useState<"pick" | "new" | "rename">("pick");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .lists()
      .then((r) => setLists(r.lists))
      .catch((err: unknown) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useLiveChanges(["lists"], load);

  // A panel that has no list yet starts on making one when there is none to choose.
  useEffect(() => {
    if (lists && !lists.length && !value) setMode("new");
  }, [lists, value]);

  const chosen = lists?.find((l) => l.id === value) ?? null;
  const chosenName = chosen?.name ?? null;
  useEffect(() => onName?.(chosenName), [onName, chosenName]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const make = () =>
    run(async () => {
      const { id } = await api.makeList(name);
      onChange(id);
      setMode("pick");
      setName("");
      announceLocalChange("lists");
    });

  const rename = () =>
    run(async () => {
      if (!chosen) return;
      await api.renameList(chosen.id, name);
      setMode("pick");
      announceLocalChange("lists");
    });

  const remove = () =>
    run(async () => {
      if (!chosen) return;
      const things = chosen.open + chosen.done;
      const ok = await confirm({
        title: `Delete the list “${chosen.name}”?`,
        message: things ? `${things === 1 ? "1 thing" : `${things} things`} on it go too. Other panels showing it become empty.` : undefined,
        confirmLabel: "Delete list",
      });
      if (!ok) return;
      await api.deleteList(chosen.id);
      onChange("");
      announceLocalChange("lists");
    });

  const nameField = (label: string, action: () => void, actionLabel: string) => (
    <Box component="form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) action(); }} sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
      <TextField size="small" fullWidth autoFocus label={label} value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: NAME_MAX } }} />
      <Button type="submit" variant="contained" disabled={!name.trim() || busy} sx={{ flexShrink: 0, height: 40 }}>
        {actionLabel}
      </Button>
      {lists?.length ? (
        <Button onClick={() => { setMode("pick"); setName(""); }} sx={{ flexShrink: 0, height: 40 }}>
          Cancel
        </Button>
      ) : null}
    </Box>
  );

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
      {mode === "new" ? (
        nameField("Name of the new list", make, "Make")
      ) : (
        <FormControl fullWidth size="small">
          <InputLabel id="panel-list-pick">List</InputLabel>
          <Select
            labelId="panel-list-pick"
            label="List"
            value={chosen ? value : ""}
            onChange={(e) => {
              if (e.target.value === NEW) {
                setName("");
                setMode("new");
              } else onChange(e.target.value);
            }}
          >
            {(lists ?? []).map((l) => (
              <MenuItem key={l.id} value={l.id}>
                {l.name}
              </MenuItem>
            ))}
            <MenuItem value={NEW}>
              <em>New list</em>
            </MenuItem>
          </Select>
        </FormControl>
      )}
      {mode === "rename" && chosen ? nameField("New name", rename, "Rename") : null}
      {mode === "pick" && chosen ? (
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button size="small" variant="outlined" onClick={() => { setName(chosen.name); setMode("rename"); }}>
            Rename list
          </Button>
          <Button size="small" variant="outlined" color="error" onClick={remove} disabled={busy}>
            Delete list
          </Button>
        </Box>
      ) : null}
      {value && lists && !chosen ? (
        <Typography variant="body2" color="text.secondary">
          The list this panel showed was deleted. Choose another.
        </Typography>
      ) : null}
      {error ? (
        <Typography variant="body2" color="error">
          {error}
        </Typography>
      ) : null}
    </Box>
  );
}
