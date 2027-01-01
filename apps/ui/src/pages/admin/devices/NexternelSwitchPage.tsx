import { Box, Button, Stack, Switch, Typography } from "@mui/material";
import type { Capability, DeviceRecord } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { announceLocalChange } from "../../../lib/live-changes";
import { useSwitchControl } from "../../../widgets/switch/useSwitchControl";
import { InfoCard } from "./DeviceBits";
import type { ReadingToEdit } from "./ReadingSettingsDialog";
import { devicesOutlinedButton } from "./devices-panel-styles";
import { useUsedBy } from "./use-automations-using";

/** A Nexternel switch's page: its position now, and the automations that use it. */
export function NexternelSwitchPage({
  device,
  item,
  isAdmin,
  onEditReading,
}: {
  device: DeviceRecord;
  /** Its switch with the position it has now. */
  item: Capability | undefined;
  isAdmin: boolean;
  onEditReading: (reading: ReadingToEdit) => void;
}) {
  const relay = device.relays[0] ?? null;
  const used = useUsedBy([relay?.capabilityId]);
  const usedIn = used && [...used.automations.map((name) => ({ name, what: "Automation" })), ...(used.security ? [{ name: "Security", what: "Siren or light" }] : [])];
  // The page's values are read again at once: a press made on this screen is not announced back to it.
  const { on, error, toggle } = useSwitchControl(item, false, () => announceLocalChange("capabilities"));
  return (
    <Stack spacing={2}>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(min-content, 1fr) minmax(0, 2fr)" }, gap: 2 }}>
        <InfoCard title="Switch">
          <Stack direction="row" alignItems="center" spacing={2}>
            <Typography variant="h4">{on ? "On" : "Off"}</Typography>
            <Switch checked={on} disabled={!item?.hasCommand} onChange={() => toggle()} inputProps={{ "aria-label": `${device.name} switch` }} />
          </Stack>
          {error ? (
            <Typography variant="body2" color="error">
              {error}
            </Typography>
          ) : null}
          {isAdmin && relay?.capabilityId ? (
            <ButtonRow sx={{ mt: "auto", pt: 1 }}>
              <Button
                {...devicesOutlinedButton}
                onClick={() =>
                  onEditReading({ capabilityId: relay.capabilityId!, originalName: relay.name, customName: relay.customName ?? null, icon: relay.icon ?? null, kind: "switch", nameElsewhere: true })
                }
              >
                Icon
              </Button>
            </ButtonRow>
          ) : null}
        </InfoCard>
        <InfoCard title="Used in">
          {usedIn === null ? null : usedIn.length ? (
            <Box sx={{ "& > * + *": { borderTop: 1, borderColor: "divider" } }}>
              {usedIn.map(({ name, what }, i) => (
                <Box key={i} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1 }}>
                  <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>
                    {what}
                  </Typography>
                </Box>
              ))}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Nothing
            </Typography>
          )}
        </InfoCard>
      </Box>
    </Stack>
  );
}
