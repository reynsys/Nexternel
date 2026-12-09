import { useEffect, useRef, useState } from "react";
import { Alert, Box, IconButton, Typography } from "@mui/material";
import FullscreenRoundedIcon from "@mui/icons-material/FullscreenRounded";
import VolumeOffRoundedIcon from "@mui/icons-material/VolumeOffRounded";
import VolumeUpRoundedIcon from "@mui/icons-material/VolumeUpRounded";
import { api, type WidgetInstance } from "../../api";
import { ButtonRow } from "../../components/ButtonRow";
import { generalWidgetHeading, parseCameraConfig } from "./config";
import { useDashboardTileChrome } from "../../lib/dashboard-tile-context";
import { keepLastPicture, lastPicture, playLive } from "../../lib/camera-player";

/** A camera that stopped or did not start is tried again after this long. */
const RETRY_MS = 3000;

export function CameraWidget({ widget }: { widget: WidgetInstance }) {
  const { cameraId, embeddedInPanel } = parseCameraConfig(widget.config);
  const { showBodyHeading } = useDashboardTileChrome();
  const showHeading = showBodyHeading && !embeddedInPanel;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [title, setTitle] = useState(generalWidgetHeading(widget, "Camera"));
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [muted, setMuted] = useState(true);
  const [retryToken, setRetryToken] = useState(0);
  // Shown until live: the last picture seen in this browser, then the camera's still picture.
  const [picture, setPicture] = useState<string | undefined>(() => (cameraId ? lastPicture(cameraId) : undefined));

  useEffect(() => {
    setTitle(generalWidgetHeading(widget, "Camera"));
  }, [widget.title, widget.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!cameraId || !video) {
      setError(cameraId ? null : "Select a camera in Edit");
      return;
    }

    let cancelled = false;
    let stopLive: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    setLive(false);
    setPicture((p) => p ?? lastPicture(cameraId));

    const tryAgain = () => {
      if (cancelled) return;
      setLive(false);
      retryTimer = setTimeout(() => setRetryToken((n) => n + 1), RETRY_MS);
    };

    void (async () => {
      try {
        // Every camera starts at once: go2rtc keeps each camera connected, so nothing waits in line.
        const { play } = await api.cameraPlay(cameraId);
        if (cancelled) return;
        setTitle(generalWidgetHeading(widget, play.name));
        setPicture((p) => p ?? play.frameUrl);
        stopLive = playLive(video, play, {
          onLive: () => {
            if (cancelled) return;
            setLive(true);
            setError(null);
          },
          onFailed: () => {
            if (cancelled) return;
            setError("Camera not answering. Trying again.");
            tryAgain();
          },
        });
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Can't reach Nexternel.");
        tryAgain();
      }
    })();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      keepLastPicture(cameraId, video);
      stopLive?.();
    };
  }, [cameraId, widget.id, retryToken]);

  return (
    <Box
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        gap: 0.5,
      }}
    >
      {showHeading && (
        <Typography variant="subtitle2" noWrap title={title} sx={{ fontWeight: "fontWeightBold" }}>
          {title}
        </Typography>
      )}
      {error ? (
        <Alert severity="warning" sx={{ py: 0.5 }}>
          {error}
        </Alert>
      ) : null}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflow: "hidden",
          bgcolor: "common.black",
          position: "relative",
        }}
      >
        {picture && !live ? (
          <Box
            component="img"
            src={picture}
            alt=""
            onError={() => setPicture(undefined)}
            sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }}
          />
        ) : null}
        {!picture && !live && !error ? (
          <Typography
            variant="caption"
            color="grey.400"
            sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", px: 1 }}
          >
            Connecting…
          </Typography>
        ) : null}
        <Box
          component="video"
          ref={videoRef}
          muted={muted}
          autoPlay
          playsInline
          sx={{ position: "relative", width: "100%", height: "100%", objectFit: "contain", display: "block", opacity: live ? 1 : 0 }}
        />
        {/* Our own two buttons instead of the browser's video bar (a live picture has no time to show). */}
        {live ? (
          <ButtonRow direction="row" sx={{ position: "absolute", right: 6, bottom: 6, zIndex: 2 }}>
            <IconButton
              size="small"
              aria-label={muted ? "Sound on" : "Sound off"}
              onClick={() => setMuted((m) => !m)}
              sx={{ bgcolor: "rgba(0,0,0,.55)", color: "common.white", "&:hover": { bgcolor: "rgba(0,0,0,.75)" } }}
            >
              {muted ? <VolumeOffRoundedIcon fontSize="small" /> : <VolumeUpRoundedIcon fontSize="small" />}
            </IconButton>
            <IconButton
              size="small"
              aria-label="Full screen"
              onClick={() => void videoRef.current?.requestFullscreen?.().catch(() => {})}
              sx={{ bgcolor: "rgba(0,0,0,.55)", color: "common.white", "&:hover": { bgcolor: "rgba(0,0,0,.75)" } }}
            >
              <FullscreenRoundedIcon fontSize="small" />
            </IconButton>
          </ButtonRow>
        ) : null}
      </Box>
    </Box>
  );
}
