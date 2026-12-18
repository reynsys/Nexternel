import { useEffect, useState } from "react";
import Badge from "@mui/material/Badge";
import Button from "@mui/material/Button";
import Tooltip from "@mui/material/Tooltip";
import PhoneAndroidRoundedIcon from "@mui/icons-material/PhoneAndroidRounded";
import { Link as RouterLink } from "react-router-dom";
import { api } from "../api";

/**
 * The App: Nexternel installed on a phone or tablet (Nexternel for Android today). The app offers
 * window.NexternelPhone; everything the app itself controls lives on one page, App settings
 * (pages/AppSettingsPage.tsx), opened from the bottom of the menu. Nothing here shows on a computer.
 */
/** store "play": the Google Play version (app 1.3.3 or newer), which Google Play updates; it has no updater of its own. */
export type AppUpdateState = { current?: string; latest?: string | null; checked?: boolean; failed?: boolean; checking?: boolean; store?: "play" };
export type AppBridge = {
  updateState(): string;
  checkForUpdate(): void;
  installUpdate(): void;
  changeHome?: () => void;
  keepScreenOn?: () => boolean;
  setKeepScreenOn?: (on: boolean) => void;
  /** Messages on this phone (App 1.2.1 or newer): see PhoneMessagesState. */
  messagesState?: () => string;
  startMessages?: (key: string) => void;
  /** `signedOut`: messages start again by themselves at the next sign-in; otherwise they stay off on this phone. */
  stopMessages?: (signedOut: boolean) => void;
  /** Android's own screens: this app's notifications, and "run in the background". */
  allowNotifications?: () => void;
  allowBackground?: () => void;
};

/**
 * What the app says about messages on this phone. `on`: it has a key and its quiet line runs.
 * `declined`: the person turned messages off here (they are not turned on again by themselves).
 * `allowed`: Android lets the app show notifications. `background`: Android lets it run in the background.
 */
export type PhoneMessagesState = { on?: boolean; declined?: boolean; allowed?: boolean; background?: boolean; phoneName?: string; line?: "connected" | "trying" | "off" };

export function readMessagesState(p: AppBridge | null): PhoneMessagesState | null {
  if (!p || typeof p.messagesState !== "function") return null;
  try {
    return JSON.parse(p.messagesState()) as PhoneMessagesState;
  } catch {
    return null;
  }
}

/** Messages on this phone, kept up to date by the app's "nexternel-phone-messages" event. Null: an app without messages. */
export function usePhoneMessages() {
  const p = appBridge();
  const [state, setState] = useState<PhoneMessagesState | null>(() => readMessagesState(p));
  useEffect(() => {
    if (!p) return;
    const onChange = () => setState(readMessagesState(p));
    window.addEventListener("nexternel-phone-messages", onChange);
    // Coming back from Android's own settings screens.
    document.addEventListener("visibilitychange", onChange);
    return () => {
      window.removeEventListener("nexternel-phone-messages", onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [p]);
  return { bridge: p, state };
}

/** Turn messages on for this phone: a key from Nexternel, handed to the app's background part. */
export async function startPhoneMessages(p: AppBridge, phoneName: string): Promise<void> {
  const { key } = await api.linkPhone(phoneName || "Phone");
  p.startMessages?.(key);
}

let startTried = false;

/**
 * Signed in on a phone: messages are turned on by themselves the first time, so a new phone just
 * signs in and gets the person's messages. Not again once the person turned them off on this phone.
 */
export function PhoneMessagesStart() {
  useEffect(() => {
    if (startTried) return;
    startTried = true;
    const p = appBridge();
    const s = readMessagesState(p);
    if (!p || !s || s.on || s.declined) return;
    void startPhoneMessages(p, s.phoneName ?? "").catch(() => {
      startTried = false; // tried again on the next page
    });
  }, []);
  return null;
}

export const APP_SETTINGS_PATH = "/app-settings";

export function appBridge(): AppBridge | null {
  const p = (window as unknown as { NexternelPhone?: Partial<AppBridge> }).NexternelPhone;
  return p && typeof p.checkForUpdate === "function" && typeof p.updateState === "function" && typeof p.installUpdate === "function"
    ? (p as AppBridge)
    : null;
}

/** Inside the App (the frame offers window.NexternelPhone). */
export function inPhoneFrame(): boolean {
  return appBridge() !== null;
}

function readState(p: AppBridge): AppUpdateState {
  try {
    return JSON.parse(p.updateState()) as AppUpdateState;
  } catch {
    return {};
  }
}

/** The App's version and what its last update check found; follows the frame's "nexternel-phone-update" answers. */
export function useAppUpdate() {
  const p = appBridge();
  const [state, setState] = useState<AppUpdateState>(() => (p ? readState(p) : {}));
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!p) return;
    const onAnswer = (e: Event) => {
      setState((e as CustomEvent<AppUpdateState>).detail ?? {});
      setChecking(false);
    };
    window.addEventListener("nexternel-phone-update", onAnswer);
    return () => window.removeEventListener("nexternel-phone-update", onAnswer);
  }, [p]);
  return {
    bridge: p,
    state,
    busy: checking || Boolean(state.checking),
    check: () => {
      if (!p) return;
      setChecking(true);
      p.checkForUpdate();
    },
  };
}

/**
 * "App settings" at the bottom of the menu (only inside the App), with a dot when an update is
 * ready, so it is not hidden on the page. `iconOnly` for the folded side menu.
 */
export function AppSettingsButton({ iconOnly = false, onNavigate }: { iconOnly?: boolean; onNavigate?: () => void }) {
  const { bridge, state } = useAppUpdate();
  if (!bridge) return null;
  const ready = Boolean(state.latest);
  const icon = (
    <Badge color="primary" variant="dot" invisible={!ready} overlap="circular">
      <PhoneAndroidRoundedIcon fontSize="small" />
    </Badge>
  );
  const label = ready ? "App settings, an update is ready" : "App settings";
  if (iconOnly) {
    return (
      <Tooltip title={label} placement="right">
        <Button component={RouterLink} to={APP_SETTINGS_PATH} onClick={onNavigate} variant="outlined" size="small" aria-label={label} sx={{ minWidth: 40, px: 1 }}>
          {icon}
        </Button>
      </Tooltip>
    );
  }
  return (
    <Button component={RouterLink} to={APP_SETTINGS_PATH} onClick={onNavigate} variant="outlined" startIcon={icon} aria-label={label} fullWidth sx={{ justifyContent: "flex-start" }}>
      App settings
    </Button>
  );
}
