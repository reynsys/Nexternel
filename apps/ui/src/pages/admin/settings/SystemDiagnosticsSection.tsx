import { useState } from "react";
import {
  Box,
  Chip,
  Collapse,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import {
  type DevicePipelineDiagnostic,
  type LivePipelineDiagnostics,
  type PipelineStageStatus,
} from "../../../api";
import { connectivityChipColor, connectivityLabel, deviceConnectivityState } from "../../../lib/device-utils";

function stageColor(status: PipelineStageStatus): "success" | "error" | "warning" | "default" {
  if (status === "pass") return "success";
  if (status === "fail") return "error";
  if (status === "warn") return "warning";
  return "default";
}

function DeviceRow({ device }: { device: DevicePipelineDiagnostic }) {
  const [open, setOpen] = useState(false);
  const connectivity = deviceConnectivityState(device);
  return (
    <>
      <TableRow hover sx={{ cursor: "pointer" }} onClick={() => setOpen((v) => !v)}>
        <TableCell>{device.name}</TableCell>
        <TableCell>{device.protocol}</TableCell>
        <TableCell>{device.mqttTopicPrefix}</TableCell>
        <TableCell>
          <Chip
            size="small"
            label={connectivityLabel(connectivity)}
            color={connectivityChipColor(connectivity)}
          />
        </TableCell>
        <TableCell>{device.messagesObserved}</TableCell>
        <TableCell>
          {device.breakAt ? (
            <Chip size="small" color="error" label={device.breakAt} />
          ) : (
            <Chip size="small" color="success" label="OK" />
          )}
        </TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={6} sx={{ py: 0, borderBottom: open ? undefined : 0 }}>
          <Collapse in={open}>
            <Box sx={{ py: 2 }}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                {device.summary}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
                {device.pipeline.map((stage) => (
                  <Chip
                    key={stage.id}
                    size="small"
                    color={stageColor(stage.status)}
                    label={`${stage.label}: ${stage.status}`}
                    title={stage.detail}
                  />
                ))}
              </Stack>
              {device.lastObservedMessage && (
                <Typography variant="caption" display="block">
                  Last message: {device.lastObservedMessage.topic} @ {device.lastObservedMessage.at}
                </Typography>
              )}
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

/** Settings → System → Help: what "Check devices" found (pressed in HelpSection). */
export function DeviceCheckResult({ report }: { report: LivePipelineDiagnostics }) {
  return (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip label={`Device messages: ${report.mqtt.status === "connected" ? "connected" : String(report.mqtt.status)}`} />
              <Chip label={`${report.summary.devicesWithTraffic} of ${report.summary.devicesTotal} sending`} />
              <Chip
                label={`${report.summary.devicesWithoutTraffic} silent`}
                color={report.summary.devicesWithoutTraffic > 0 ? "warning" : "default"}
              />
              <Chip label={`${report.summary.unmatchedMessageCount} messages from unknown devices`} />
            </Stack>
            <Typography variant="subtitle2">By kind</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {Object.entries(report.byProtocol).map(([key, val]) => (
                <Chip
                  key={key}
                  variant="outlined"
                  label={`${key === "esphome" ? "ESPHome" : key}: ${val.withTraffic} of ${val.count} sending`}
                />
              ))}
            </Stack>
            {report.recentUnmatchedTopics.length > 0 && (
              <>
                <Typography variant="subtitle2">Latest messages from unknown devices</Typography>
                {report.recentUnmatchedTopics.slice(0, 10).map((m) => (
                  <Typography key={`${m.topic}-${m.at}`} variant="caption" display="block">
                    {m.at} — {m.topic}
                  </Typography>
                ))}
              </>
            )}
            {report.devices.length > 0 ? (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Device</TableCell>
                  <TableCell>Kind</TableCell>
                  <TableCell>Message address</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Messages</TableCell>
                  <TableCell>Stops at</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {report.devices.map((d) => (
                  <DeviceRow key={d.deviceId} device={d} />
                ))}
              </TableBody>
            </Table>
            ) : null}
          </Stack>
  );
}
