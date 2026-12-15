import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import { CALC_OP_WORDS, convertUnit } from "@nexternel/domain";
import type { DeviceRecord } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { InfoCard } from "./DeviceBits";
import type { ReadingToEdit } from "./ReadingSettingsDialog";
import { devicesOutlinedButton } from "./devices-panel-styles";
import { calcReadingName, calcValueText, useCalcReadings } from "./use-calc-readings";

/** A calculated reading's page: its value now, and the readings it is made from, with the ones not counted. */
export function CalculatedReadingPage({
  device,
  calculated,
  isAdmin,
  onEditReading,
}: {
  device: DeviceRecord;
  calculated: NonNullable<DeviceRecord["calculated"]>;
  isAdmin: boolean;
  onEditReading: (reading: ReadingToEdit) => void;
}) {
  const all = useCalcReadings(`${device.id}|${calculated.op}|${calculated.whenMissing}|${calculated.sources.join()}`);
  const item = device.sensors[0] ?? null;
  const own = all?.find((r) => r.id === item?.capabilityId);
  const list = all ?? [];
  const rows = calculated.sources.map((id) => {
    const r = list.find((x) => x.id === id) ?? null;
    const fits = r !== null && r.value !== null && convertUnit(r.value, r.unit, item?.unit) !== null;
    // Not in the list: its device is switched off in Device settings.
    const why = !r ? "Switched off" : fits ? null : r.value === null ? r.short : "Different unit";
    return { id, r, why };
  });
  const counted = rows.filter((x) => !x.why).length;
  const leftOut = calculated.whenMissing === "others" && own?.value != null ? ", not counted" : "";
  const difference = calculated.op === "difference";

  return (
    <Stack spacing={2}>
      {calculated.broken ? <Alert severity="warning">A reading it needs was removed. Press Change and choose its readings again.</Alert> : null}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(min-content, 1fr) minmax(0, 2fr)" }, gap: 2 }}>
        <InfoCard title={CALC_OP_WORDS[calculated.op]}>
          {all ? (
            <>
              <Typography variant="h4">{own?.value == null ? "No value" : calcValueText(own.value, own.unit, own.kind)}</Typography>
              {counted < rows.length ? (
                <Typography variant="body2" color="warning.main">
                  {counted} of {rows.length} readings
                </Typography>
              ) : null}
            </>
          ) : null}
          {isAdmin && item?.capabilityId ? (
            <ButtonRow sx={{ mt: "auto", pt: 1 }}>
              <Button
                {...devicesOutlinedButton}
                sx={{ whiteSpace: "nowrap" }}
                onClick={() =>
                  onEditReading({ capabilityId: item.capabilityId!, originalName: item.name, customName: item.customName ?? null, icon: item.icon ?? null, kind: item.sensorType, unit: item.unit, nameElsewhere: true })
                }
              >
                Icon &amp; status light
              </Button>
            </ButtonRow>
          ) : null}
        </InfoCard>
        <InfoCard title="Made from">
          {all ? (
            <Box sx={{ "& > * + *": { borderTop: 1, borderColor: "divider" } }}>
              {rows.map(({ id, r, why }, i) => (
                <Box key={id} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1 }}>
                  <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    {difference && i > 0 ? "− " : ""}
                    {r ? calcReadingName(r, rows.flatMap((x) => (x.r ? [x.r] : []))) : "A reading"}
                    {r?.areaName ? (
                      <Box component="span" sx={{ color: "text.secondary" }}>
                        {" · "}
                        {r.areaName}
                      </Box>
                    ) : null}
                  </Typography>
                  <Typography variant="body2" color={why ? "error.main" : "text.secondary"} sx={{ flexShrink: 0 }}>
                    {why ? `${why}${leftOut}` : calcValueText(r!.value, r!.unit, r!.kind)}
                  </Typography>
                </Box>
              ))}
            </Box>
          ) : null}
        </InfoCard>
      </Box>
    </Stack>
  );
}
