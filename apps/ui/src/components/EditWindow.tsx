import { useState, type ReactNode } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack } from "@mui/material";

export const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Could not save");

/** A window with Cancel and Save; `save` does the saving, and an error stays in the window. */
export function EditWindow({ title, saveLabel = "Save", ready = true, wide = false, onClose, save, children }: { title: string; saveLabel?: string; ready?: boolean; wide?: boolean; onClose: () => void; save: () => Promise<void>; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function press() {
    setBusy(true);
    setError(null);
    try {
      await save();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }
  return (
    // Typed prices are not lost by a press beside the window: only Cancel, Save and Escape close it.
    <Dialog open onClose={(_, why) => why === "escapeKeyDown" && !busy && onClose()} fullWidth maxWidth={wide ? "md" : "sm"}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error ? <Alert severity="error">{error}</Alert> : null}
          {children}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="contained" disabled={busy || !ready} onClick={() => void press()}>
          {busy ? "Saving…" : saveLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
