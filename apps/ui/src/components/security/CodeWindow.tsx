import { useEffect, useState } from "react";
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material";
import BackspaceOutlinedIcon from "@mui/icons-material/BackspaceOutlined";

const SHORTEST = 4;
const LONGEST = 8;

/** The code for Security, on a pad for fingers; a keyboard works too. The window stays for another try when it was wrong. */
export function CodeWindow({ title, error, busy, onCancel, onCode }: { title: string; error: string | null; busy: boolean; onCancel: () => void; onCode: (code: string) => void }) {
  const [code, setCode] = useState("");
  // Not the code that was wrong again.
  useEffect(() => {
    if (error) setCode("");
  }, [error]);
  const ready = code.length >= SHORTEST && !busy;
  const add = (digit: string) => setCode((c) => (busy || c.length >= LONGEST ? c : c + digit));
  const back = () => setCode((c) => (busy ? c : c.slice(0, -1)));
  const key = { minHeight: 56, minWidth: 0, typography: "h5" } as const;
  return (
    <Dialog
      open
      onClose={(_, why) => why === "escapeKeyDown" && !busy && onCancel()}
      slotProps={{ paper: { sx: { width: 320, maxWidth: "calc(100% - 32px)" } } }}
      onKeyDown={(e) => {
        if (/^\d$/.test(e.key)) add(e.key);
        else if (e.key === "Backspace") back();
        else if (e.key === "Enter" && ready) onCode(code);
        else return;
        // Enter on a digit that was pressed before must not press it again.
        e.preventDefault();
      }}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color={error ? "error" : "text.secondary"} role={error ? "alert" : undefined}>
          {error ?? "Your code"}
        </Typography>
        <Box role="status" aria-label={`${code.length} digits`} sx={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 1.5, height: 44, my: 0.5 }}>
          {Array.from({ length: Math.max(SHORTEST, code.length) }, (_, i) => (
            <Box key={i} sx={{ width: 16, height: 16, borderRadius: "50%", border: 2, borderColor: "primary.main", bgcolor: i < code.length ? "primary.main" : "transparent" }} />
          ))}
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "var(--nx-control-gap)" }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <Button key={d} variant="outlined" onClick={() => add(d)} sx={key}>
              {d}
            </Button>
          ))}
          <Box />
          <Button variant="outlined" onClick={() => add("0")} sx={key}>
            0
          </Button>
          <Button variant="outlined" onClick={back} aria-label="Delete the last digit" sx={key}>
            <BackspaceOutlinedIcon />
          </Button>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="contained" disabled={!ready} onClick={() => onCode(code)}>
          OK
        </Button>
      </DialogActions>
    </Dialog>
  );
}
