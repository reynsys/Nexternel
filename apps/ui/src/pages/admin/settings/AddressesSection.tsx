import { useEffect, useState } from "react";
import { Alert, Box, Button, CircularProgress, Link, Stack, Typography } from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { api, type AnywhereView, type HttpsStatus } from "../../../api";
import { Light, Rows, type Tone } from "./system-parts";

const ANYWHERE_TONE: Record<AnywhereView["light"], Tone> = { green: "good", orange: "warn", red: "bad", off: "off" };

function Address({ href }: { href: string }) {
  return (
    <Typography variant="body2" fontWeight="fontWeightBold">
      <Link href={href} target="_blank" rel="noopener">
        {href}
      </Link>
    </Typography>
  );
}

/**
 * Settings → System → Addresses: how to open Nexternel on its own network, on wall displays,
 * and from anywhere (Nexternel Anywhere's address, with its light).
 */
export function AddressesSection() {
  const [status, setStatus] = useState<HttpsStatus | null>(null);
  const [anywhere, setAnywhere] = useState<AnywhereView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .httpsStatus()
      .then(setStatus)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load the addresses"));
    api.anywhere().then(setAnywhere).catch(() => setAnywhere(null));
  }, []);

  const local = status?.localAddresses ?? [];
  const ownDomain = status?.settings.domain && status.domainCertificate ? `https://${status.settings.domain}` : null;

  return (
    <Stack spacing={2}>
      <Typography variant="h6">Addresses</Typography>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!status && !error ? <CircularProgress size={24} /> : null}
      {status ? (
        <Rows
          nameWidth={240}
          rows={[
            {
              key: "local",
              name: "On Nexternel's network",
              what: (
                <>
                  {local.map((a) => (
                    <Address key={a} href={a} />
                  ))}
                </>
              ),
            },
            {
              key: "display",
              name: "Wall displays and tablets",
              what: local[0] ? <Address href={`${local[0]}/display`} /> : null,
            },
            {
              key: "anywhere",
              name: "From anywhere",
              what: (
                <>
                  {anywhere?.setUp && anywhere.address ? <Address href={anywhere.address} /> : null}
                  {ownDomain ? <Address href={ownDomain} /> : null}
                  <Box sx={{ display: "flex", alignItems: "center", mt: 0.25 }}>
                    <Light tone={anywhere ? ANYWHERE_TONE[anywhere.light] : "off"} />
                    <Typography variant="body2" color="text.secondary">
                      {anywhere?.setUp ? `${anywhere.text.replace(/\.$/, "")} · Nexternel Anywhere` : "Nexternel Anywhere is not set up"}
                    </Typography>
                  </Box>
                </>
              ),
              buttons: (
                <Button variant="outlined" component={RouterLink} to="/anywhere">
                  Nexternel Anywhere
                </Button>
              ),
            },
          ]}
        />
      ) : null}
    </Stack>
  );
}
