import { useCallback, useEffect, useState } from "react";
import { useSkin } from "../skins/SkinProvider";
import { api, getStoredAccessToken } from "../api";
import { takeHomeFormat } from "../lib/home-format";
import { showHomeInTab } from "../lib/home-title";
import { useLiveChanges } from "../lib/live-changes";

/** Delegates chrome to the active UI skin Layout. Theme options: Settings → Appearance. */
export function AppLayout() {
  const { skin } = useSkin();
  const Layout = skin.Layout;
  // The home's name in the browser tab (its Nexternel Anywhere name).
  useEffect(() => {
    if (!getStoredAccessToken()) return;
    void api
      .home()
      .then(({ home }) => showHomeInTab(home.name))
      .catch(() => {
        /* the tab keeps "Nexternel" */
      });
  }, []);
  // The home's clock, dates and units (Settings → General): after a change every page is drawn again.
  const [drawn, setDrawn] = useState(0);
  const loadFormat = useCallback(() => {
    if (!getStoredAccessToken()) return;
    void api
      .general()
      .then(({ general }) => takeHomeFormat(general) && setDrawn((n) => n + 1))
      .catch(() => undefined);
  }, []);
  useEffect(loadFormat, [loadFormat]);
  useLiveChanges(["general"], loadFormat);
  return <Layout key={drawn} />;
}
