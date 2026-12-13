import { useSearchParams } from "react-router-dom";
import { Card, CardContent, Divider, Stack, Tab, Tabs } from "@mui/material";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";
import { SystemOverview } from "./SystemOverview";
import { UpdatesSection } from "./UpdatesSection";
import { AddressesSection } from "./AddressesSection";
import { HelpSection } from "./HelpSection";
import { ActivityList } from "../../../components/ActivityList";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";

/** The System page's tabs; the open one is in the address (?tab=…), so links and Back work. */
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "addresses", label: "Addresses" },
  { id: "activity", label: "Activity" },
  { id: "help", label: "Help & troubleshooting" },
] as const;
type SystemTab = (typeof TABS)[number]["id"];

/**
 * Settings → System, in tabs so it is not one long page: Overview (health, readings, the computer, updates),
 * Addresses (how to open Nexternel), Activity (what happened), Help & troubleshooting.
 */
export function SystemStatusPage() {
  const [params, setParams] = useSearchParams();
  const { permissions, isAdmin } = useShellAuth();
  const canSeeActivity = hasPermission(permissions ?? null, "viewDevices", Boolean(isAdmin));
  const tabs = TABS.filter((t) => t.id !== "activity" || canSeeActivity);
  const asked = (params.get("tab") ?? "overview") as SystemTab;
  const tab: SystemTab = tabs.some((t) => t.id === asked) ? asked : "overview";
  const openTab = (id: SystemTab) => setParams(id === "overview" ? {} : { tab: id }, { replace: true });
  const surfaceSx = useContentSurfaceSx();

  return (
    // One card like every other page: the tabs at its top switch what the card shows below them.
    <Card sx={surfaceSx}>
      <CardContent>
        <Tabs value={tab} onChange={(_, v: SystemTab) => openTab(v)} variant="scrollable" allowScrollButtonsMobile aria-label="System" sx={{ mb: 3 }}>
          {tabs.map((t) => (
            <Tab key={t.id} value={t.id} label={t.label} />
          ))}
        </Tabs>
        {tab === "overview" ? (
          <Stack spacing={3} divider={<Divider flexItem />}>
            <SystemOverview />
            <UpdatesSection />
          </Stack>
        ) : null}
        {tab === "addresses" ? <AddressesSection /> : null}
        {tab === "activity" ? <ActivityList /> : null}
        {tab === "help" ? <HelpSection /> : null}
      </CardContent>
    </Card>
  );
}
