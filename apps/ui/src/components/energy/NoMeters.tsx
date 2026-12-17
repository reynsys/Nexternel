import { Button, Stack, Typography } from "@mui/material";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import { Link } from "react-router-dom";
import { ICON_SIZE } from "../../lib/appearance/type";
import { hasPermission } from "../../lib/permissions";
import { useShellAuth } from "../../skins/useShellAuth";

/** An Energy panel with nothing to show yet, and where to put that right. */
export function NoMeters({ text, button, tab = "meters" }: { text: string; button?: string; tab?: "live" | "meters" }) {
  const { isAdmin, permissions } = useShellAuth();
  return (
    <Stack alignItems="center" justifyContent="center" spacing={1} sx={{ flex: 1, minHeight: 0, p: 1.5, textAlign: "center" }}>
      <BoltRoundedIcon sx={{ fontSize: ICON_SIZE.feature, color: "primary.main" }} />
      <Typography variant="body2">{text}</Typography>
      {button && hasPermission(permissions, "editDevices", Boolean(isAdmin)) ? (
        <Button component={Link} to={`/admin/settings/energy?tab=${tab}`} variant="outlined" size="small">
          {button}
        </Button>
      ) : null}
    </Stack>
  );
}
