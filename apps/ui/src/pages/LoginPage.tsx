import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { alpha, type Theme } from "@mui/material/styles";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import { api, clearStoredTokens, getStoredAccessToken } from "../api";
import { useSkin } from "../skins/SkinProvider";
import { isGradientActive } from "../skins/surfaceStyles";
import { ButtonRow } from "../components/ButtonRow";
import { BrandMark } from "../components/BrandMark";
import { AppAddress } from "../components/AppAddress";
import { useAppUpdate } from "../components/AppFrame";
import { APP_VERSION } from "../version";

/** Faint rings behind the welcome side, tilted like the logo's ring. */
const RINGS = [
  { w: 1300, h: 440, a: 0.1, b: 1 },
  { w: 900, h: 300, a: 0.18, b: 1 },
  { w: 560, h: 190, a: 0.24, b: 2 },
];

/** A small phone: the words and wide spaces make room for the sign-in box, so nothing needs scrolling. */
const smallPhone = (t: Theme) => `${t.breakpoints.down("md")} and (max-height: 660px)`;

/**
 * The sign-in screen: a welcome side and the sign-in box, side by side. On a phone stacked, and all on
 * one page without scrolling: the welcome part takes only the height the sign-in box leaves.
 * Always light (SignInLight). The welcome side shows this device's Appearance — its background and effect, drawn page-wide by
 * SkinProvider — or, with none chosen, a calm tint of the main colour. The sign-in box is always
 * solid, so a busy background never makes it hard to read.
 * Inside the App there is no address bar: the box says which Nexternel this is and can change it.
 */
export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { applyAccountPrefs, themePrefs } = useSkin();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cleared, setCleared] = useState(false);
  // Signing in from outside with the second check on: the password was right, now the code.
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(true);
  const backdrop = isGradientActive(themePrefs);
  const { bridge, state: app } = useAppUpdate();

  /** Back to the page that asked for signing in (only addresses inside Nexternel), else the start. */
  function goOn() {
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/login") ? from : "/", { replace: true });
  }

  // Already signed in (a shortcut or bookmark to this page): go straight in, no form to fill.
  // Only when the server confirms it; a sign-in it refuses is dropped and the form stays.
  useEffect(() => {
    if (!getStoredAccessToken()) return;
    let cancelled = false;
    api
      .me()
      .then((r) => {
        if (cancelled) return;
        applyAccountPrefs(r.user.themePrefs);
        goOn();
      })
      .catch(() => {
        /* not signed in after all, or no answer: the form stays */
      });
    return () => {
      cancelled = true;
    };
    // Once, when the page opens.
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const first = ticket
        ? await api.loginCode(ticket, code, trust, keep)
        : await api.login(username.trim(), password, keep);
      if ("secondCheck" in first) {
        setTicket(first.ticket);
        setCode("");
        return;
      }
      const data = first;
      applyAccountPrefs(data.user.themePrefs);
      goOn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sign-in failed.";
      setError(msg);
      // An expired step starts again from the password.
      if (ticket && /too long/i.test(msg)) setTicket(null);
    } finally {
      setBusy(false);
    }
  }

  function clearSavedLogin() {
    clearStoredTokens();
    setCleared(true);
    setError(null);
  }

  // Text over a background picture or effect gets a soft shadow so it stays readable.
  const overBackdrop = (t: Theme) =>
    t.palette.mode === "dark" ? "0 1px 14px rgba(0, 0, 0, 0.55)" : "0 1px 12px rgba(255, 255, 255, 0.7)";

  return (
    <Box sx={{ minHeight: ["100vh", "100dvh"], display: "flex", flexDirection: { xs: "column", md: "row" }, flexWrap: { xs: "nowrap", md: "wrap" } }}>
      <Box
        sx={{
          position: "relative",
          overflow: "hidden",
          flex: { xs: "1 1 auto", md: "1 1 520px" },
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: { xs: 1, md: 3 },
          px: { xs: 2, md: 6 },
          py: { xs: 1.5, md: 6 },
          boxSizing: "border-box",
          bgcolor: (t) => (backdrop ? "transparent" : t.nxScheme.main.soft),
          color: "text.primary",
          textShadow: (t) => (backdrop ? overBackdrop(t) : "none"),
        }}
      >
        {RINGS.map((r) => (
          <Box
            key={r.w}
            aria-hidden
            sx={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: r.w,
              height: r.h,
              ml: `${-r.w / 2}px`,
              mt: `${-r.h / 2}px`,
              border: (t) => `${r.b}px solid ${alpha(t.nxScheme.main.solid, r.a)}`,
              borderRadius: "50%",
              transform: "rotate(-20deg)",
              pointerEvents: "none",
            }}
          />
        ))}
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ position: "relative" }}>
          <BrandMark size={40} />
          <Typography variant="h5" component="div">
            Nexternel
          </Typography>
        </Stack>
        <Box sx={{ position: "relative", display: { xs: "none", md: "flex" }, justifyContent: "center" }}>
          <BrandMark size={240} />
        </Box>
        <Stack spacing={1.25} sx={{ position: "relative", maxWidth: 480 }}>
          <Typography
            variant="h3"
            component="p"
            sx={(t) => ({
              fontWeight: "fontWeightBold",
              [t.breakpoints.down("md")]: { fontSize: t.typography.h4.fontSize },
              [smallPhone(t)]: { display: "none" },
            })}
          >
            Everything
            <br />
            in one place.
          </Typography>
        </Stack>
      </Box>

      <Box
        sx={(t) => ({
          flex: { xs: "0 0 auto", md: "1 1 420px" },
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          px: 2,
          py: { xs: 2, md: 6 },
          [smallPhone(t)]: { py: 1 },
          boxSizing: "border-box",
          bgcolor: (t) => t.nxScheme.surfaceSolid.frame,
          borderLeft: (t) => ({ md: `1px solid ${t.nxScheme.line.edge}` }),
        })}
      >
        <Stack component="form" onSubmit={onSubmit} useFlexGap sx={(t) => ({ width: "100%", maxWidth: 380, gap: { xs: 1.5, md: 2.25 }, [smallPhone(t)]: { gap: 1 } })}>
          <Typography variant="h4" component="h1">
            Welcome
          </Typography>
          {bridge ? (
            <AppAddress
              action={
                typeof bridge.changeHome === "function" ? (
                  <Button type="button" variant="outlined" onClick={() => bridge.changeHome?.()} disabled={busy}>
                    Change address
                  </Button>
                ) : null
              }
            />
          ) : null}
          {error && <Alert severity="error">{error}</Alert>}
          {cleared && <Alert severity="success">Saved sign-in forgotten.</Alert>}
          {ticket ? (
            <>
              <Typography variant="body2" color="text.secondary">
                Type the 6-digit code from your Authenticator app.
              </Typography>
              <TextField
                label="Code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 7))}
                autoComplete="one-time-code"
                autoFocus
                required
                fullWidth
                disabled={busy}
                slotProps={{ htmlInput: { inputMode: "numeric", style: { letterSpacing: 6, textAlign: "center" } } }}
              />
              <FormControlLabel
                control={<Checkbox checked={trust} onChange={(e) => setTrust(e.target.checked)} disabled={busy} />}
                label="Trust this device: no code next time"
              />
              <ButtonRow direction="column" alignItems="stretch">
                <Button type="submit" variant="contained" size="large" disabled={busy} fullWidth>
                  {busy ? "Checking…" : "Sign in"}
                </Button>
                <Button type="button" variant="outlined" onClick={() => { setTicket(null); setError(null); }} disabled={busy}>
                  Back to the password
                </Button>
              </ButtonRow>
            </>
          ) : (
            <>
          <TextField
            label="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            // In the App the keyboard would cover which Nexternel this is.
            autoFocus={!bridge}
            required
            fullWidth
            disabled={busy}
          />
          <TextField
            label="Password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            fullWidth
            disabled={busy}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((v) => !v)}
                      edge="end"
                    >
                      {showPassword ? <VisibilityOffOutlinedIcon /> : <VisibilityOutlinedIcon />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          <FormControlLabel
            control={<Checkbox checked={keep} onChange={(e) => setKeep(e.target.checked)} disabled={busy} />}
            label="Stay signed in"
          />
          <Button type="submit" variant="contained" size="large" disabled={busy} fullWidth>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
            </>
          )}
          <ButtonRow justifyContent="space-between" sx={{ pt: 1.5, borderTop: (t) => `1px solid ${t.nxScheme.line.divider}` }}>
            <Typography variant="caption" color="text.secondary">
              {bridge ? `App version ${app.current ?? ""}` : `Nexternel ${APP_VERSION}`}
            </Typography>
            <Button type="button" size="small" onClick={clearSavedLogin} disabled={busy}>
              Forget saved sign-in
            </Button>
          </ButtonRow>
        </Stack>
      </Box>
    </Box>
  );
}
