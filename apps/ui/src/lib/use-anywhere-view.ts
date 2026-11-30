import { useEffect, useState } from "react";
import { api, type AnywhereView } from "../api";

/**
 * Nexternel Anywhere's state for the menu, read again every minute while the page is in view.
 * Only asked when `allowed` (people who may see system settings); otherwise null.
 */
export function useAnywhereView(allowed: boolean): AnywhereView | null {
  const [view, setView] = useState<AnywhereView | null>(null);
  useEffect(() => {
    if (!allowed) {
      setView(null);
      return;
    }
    let gone = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      void api
        .anywhere()
        .then((v) => !gone && setView(v))
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 60_000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [allowed]);
  return view;
}
