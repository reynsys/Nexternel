import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PageHeader } from "../../../components/PageHeader";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Collapse, Paper, Stack, TextField, Typography } from "@mui/material";
import { api, type AddonInfo, type AddonsResponse, type PluginCatalogEntry, type PluginsResponse } from "../../../api";
import { useConfirm } from "../../../components/confirm";
import { usePluginHost } from "../../../plugins/PluginHostContext";
import { useShellAuth } from "../../../skins/useShellAuth";
import { hasPermission } from "../../../lib/permissions";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";
import { loadAddons } from "../../../skins/looks/addon-loader";
import { describeExtensionCheck } from "../../../lib/addon-check";
import { ButtonRow } from "../../../components/ButtonRow";
import { PAID_ON_SALE } from "../../../lib/paid-on-sale";
import { useLiveChanges } from "../../../lib/live-changes";
import { InstallDialog, InstalledPlugin, type InstallTarget } from "./plugins/PluginRow";
import { ADDON_STATUS, day } from "./addon-status";

/**
 * Settings → Extensions: everything that adds to Nexternel, in one place. Each one is a Feature (runs on
 * the server, e.g. the AI assistant), a Style (a Look for every screen) or later Device support; free
 * ones install with one click, paid ones unlock with the licence key from the email. (Under the hood,
 * features are plugins and paid styles are licensed add-on packs; the person sees one list.)
 */
type ExtType = "all" | "feature" | "style";

const TYPE_LABEL: Record<Exclude<ExtType, "all">, string> = { feature: "Feature", style: "Look" };

function Badges({ type, paid }: { type: Exclude<ExtType, "all">; paid: boolean }) {
  return (
    <>
      <Chip size="small" variant="outlined" label={TYPE_LABEL[type]} />
      <Chip size="small" variant="outlined" label={paid ? "Paid" : "Free"} />
    </>
  );
}

export function ExtensionsSettingsPage() {
  const surfaceSx = useContentSurfaceSx();
  const { confirm } = useConfirm();
  const host = usePluginHost();
  const { isAdmin, permissions } = useShellAuth();
  const canManage = hasPermission(permissions, "manageUsers", Boolean(isAdmin));
  const [type, setType] = useState<ExtType>("all");
  const [plugins, setPlugins] = useState<PluginsResponse | null>(null);
  const [catalog, setCatalog] = useState<PluginCatalogEntry[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [addons, setAddons] = useState<AddonsResponse | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [installing, setInstalling] = useState<InstallTarget | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [key, setKey] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const loadPlugins = useCallback(async () => setPlugins(await api.plugins()), []);
  const loadAddonList = useCallback(async () => {
    if (canManage) setAddons(await api.addons());
  }, [canManage]);
  const loadCatalog = useCallback(async (refresh = false) => {
    try {
      setCatalog((await api.pluginCatalog(refresh)).plugins);
      setCatalogError(null);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : "The list could not be loaded.");
    }
  }, []);
  // Changes made on another screen show here straight away.
  useLiveChanges(["plugins", "addons"], (topic) => void (topic === "addons" ? loadAddonList() : loadPlugins()));

  useEffect(() => {
    void loadPlugins().catch((err) => setNotice({ ok: false, text: err instanceof Error ? err.message : "Could not load extensions" }));
    void loadAddonList().catch(() => {});
    if (canManage) void loadCatalog();
    // Features start and stop; keep their status current while the page is open.
    const timer = setInterval(() => void loadPlugins().catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [loadPlugins, loadAddonList, loadCatalog, canManage]);

  async function run(label: string, action: () => Promise<string | void>) {
    setBusy(label);
    setNotice(null);
    try {
      const text = await action();
      await Promise.all([loadPlugins(), loadAddonList()]);
      void host.refresh();
      if (text) setNotice({ ok: true, text });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Something went wrong" });
    } finally {
      setBusy(null);
    }
  }

  /** One check for everything installed: paid styles (they update themselves) and features (Update button). */
  function checkForUpdates() {
    const before = styles;
    return run("check", async () => {
      const [after, fresh] = await Promise.all([
        styles.length ? api.checkAddons().then((r) => r.addons) : Promise.resolve([]),
        api.pluginCatalog(true).then((r) => r.plugins).catch(() => null),
      ]);
      if (styles.length) await loadAddons();
      if (fresh) setCatalog(fresh);
      const ready = (fresh ?? []).filter((e) => e.updateAvailable).map((e) => ({ name: e.name, version: e.version }));
      const result = describeExtensionCheck(before, after, ready, fresh !== null);
      if (!result.ok) throw new Error(result.text);
      return result.text;
    });
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    await run("inspect", async () => {
      const { manifest } = await api.inspectPluginFile(file);
      setInstalling({ kind: "file", file, manifest });
    });
    if (fileInput.current) fileInput.current.value = "";
  }

  const show = (t: Exclude<ExtType, "all">) => type === "all" || type === t;
  const installedPlugins = plugins?.plugins ?? [];
  const installedIds = new Set(installedPlugins.map((p) => p.id));
  const available = (catalog ?? []).filter((e) => !installedIds.has(e.id));
  const updates = new Map((catalog ?? []).filter((e) => e.updateAvailable).map((e) => [e.id, e]));
  // Everything with a licence: paid Looks, and paid services such as Nexternel Anywhere (a Feature).
  const styles = addons?.addons ?? [];
  const paidFeatures = styles.filter((a) => a.kind === "service");
  const paidLooks = styles.filter((a) => a.kind !== "service");
  // Until paid parts are on sale, the Looks filter and licence key show only where something paid is installed.
  const paidShown = PAID_ON_SALE || styles.length > 0;
  const nothingInstalled =
    (!show("feature") || installedPlugins.length + paidFeatures.length === 0) && (!show("style") || paidLooks.length === 0);

  const addonRow = (a: AddonInfo): ReactNode => (
    <Paper key={a.id} variant="inset" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography fontWeight="fontWeightBold">{a.name}</Typography>
        {a.version ? <Typography variant="body2" color="text.secondary">{a.version}</Typography> : null}
        <Badges type={a.kind === "service" ? "feature" : "style"} paid />
        <Chip size="small" color={ADDON_STATUS[a.status].color} label={ADDON_STATUS[a.status].label} />
        <Box sx={{ flex: 1 }} />
        {canManage ? (
          <Button startIcon={<DeleteOutlineIcon />}
            size="small"
            color="error"
            disabled={busy !== null}
            onClick={async () => {
              const ok = await confirm({
                title: `Remove ${a.name}?`,
                message:
                  a.kind === "service"
                    ? `${a.name} stops on this server. Its licence becomes free for another server.`
                    : "Its licence becomes free for another server.",
                confirmLabel: "Remove",
              });
              if (ok) await run(`remove-${a.id}`, async () => void (await api.removeAddon(a.id), await loadAddons()));
            }}
          >
            Remove
          </Button>
        ) : null}
      </Stack>
      {a.description ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {a.description}
        </Typography>
      ) : null}
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.75 }}>
        Licence {a.licenceId}
        {a.holder ? ` · ${a.holder}` : ""} · Valid until {day(a.validUntil)} · Last checked {day(a.checkedAt)}
      </Typography>
      {a.message && a.status !== "active" ? (
        <Alert severity={a.status === "expired" ? "warning" : "error"} sx={{ mt: 1 }}>
          {a.message}
        </Alert>
      ) : null}
    </Paper>
  );

  return (
    <Stack spacing={3}>
      <PageHeader title="Manage extensions" />
      {/* The filter and licence key only while paid parts can be had here (PAID_ON_SALE); otherwise the box only holds messages. */}
      {paidShown || (plugins && !plugins.host.connected) || notice ? (
      <Card sx={surfaceSx}>
        <CardContent>
          <Stack spacing={2}>
            {paidShown ? (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
              <Box sx={{ flex: 1 }}>
                {/* A filter, so round pills like Activity and Devices. */}
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" role="group" aria-label="Show">
                  {(
                    [
                      ["all", "All"],
                      ["feature", "Features"],
                      ["style", "Looks"],
                    ] as [ExtType, string][]
                  ).map(([v, label]) => (
                    <Chip key={v} label={label} clickable color={type === v ? "primary" : "default"} variant={type === v ? "filled" : "outlined"} onClick={() => setType(v)} />
                  ))}
                </Stack>
              </Box>
              {canManage && addons?.available ? (
                <Button variant={keyOpen ? "contained" : "outlined"} onClick={() => setKeyOpen((o) => !o)}>
                  Enter licence key
                </Button>
              ) : null}
            </Stack>
            ) : null}
            <Collapse in={keyOpen} unmountOnExit>
              <Box
                component="form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!key.trim()) return;
                  void run("install-key", async () => {
                    const r = await api.installAddon(key);
                    await loadAddons();
                    setKey("");
                    setKeyOpen(false);
                    return `Unlocked: ${r.addons.map((x) => x.name).join(", ")}.`;
                  });
                }}
              >
                <ButtonRow direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "stretch", sm: "flex-start" }} flexWrap="nowrap">
                  <TextField
                    id="addon-licence-key"
                    size="small"
                    label="Licence key"
                    placeholder="NX-XXXX-XXXX-XXXX-XXXX"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    autoComplete="off"
                    inputProps={{ spellCheck: false }}
                    sx={{ flex: 1, minWidth: 0 }}
                  />
                  <Button type="submit" variant="contained" disabled={!key.trim() || busy !== null}>
                    {busy === "install-key" ? <CircularProgress size={20} color="inherit" /> : "Unlock"}
                  </Button>
                </ButtonRow>
              </Box>
            </Collapse>
            {plugins && !plugins.host.connected ? (
              <Alert severity="warning">
                Features can't start. Settings → System → Help &amp; troubleshooting → Restart Nexternel.
              </Alert>
            ) : null}
            {notice ? (
              <Alert severity={notice.ok ? "success" : "error"} onClose={() => setNotice(null)}>
                {notice.text}
              </Alert>
            ) : null}
          </Stack>
        </CardContent>
      </Card>
      ) : null}

      <Card sx={surfaceSx}>
        <CardContent>
          <Stack spacing={1.5}>
            <Stack direction="row" alignItems="center">
              <Typography variant="h6" sx={{ flex: 1 }}>
                Installed
              </Typography>
              {canManage ? (
                <Button size="small" disabled={busy !== null} onClick={() => void checkForUpdates()}>
                  {busy === "check" ? <CircularProgress size={18} /> : "Check for updates"}
                </Button>
              ) : null}
            </Stack>
            {!plugins ? <CircularProgress size={24} /> : null}
            {plugins && nothingInstalled ? <Typography color="text.secondary">Nothing installed.</Typography> : null}
            {show("feature")
              ? installedPlugins.map((p) => (
                  <InstalledPlugin
                    key={p.id}
                    plugin={p}
                    badges={<Badges type="feature" paid={false} />}
                    canManage={canManage}
                    busy={busy}
                    update={updates.get(p.id) ?? null}
                    onToggle={(on) => void run(`toggle-${p.id}`, async () => void (await api.setPluginEnabled(p.id, on)))}
                    onUpdate={() =>
                      void run(`update-${p.id}`, async () => {
                        await api.installPlugin(p.id, p.grants);
                        void loadCatalog(true);
                        return `${p.name} updated.`;
                      })
                    }
                    onGrants={(g) => void run(`grants-${p.id}`, async () => void (await api.setPluginGrants(p.id, g)))}
                    onSettings={async (values) => {
                      await api.savePluginSettings(p.id, values);
                      await loadPlugins();
                    }}
                    onRemove={async () => {
                      const ok = await confirm({
                        title: `Remove ${p.name}?`,
                        message: "Its devices and settings are removed.",
                        confirmLabel: "Remove",
                      });
                      if (ok) await run(`remove-${p.id}`, async () => void (await api.removePlugin(p.id)));
                    }}
                  />
                ))
              : null}
            {show("feature") ? paidFeatures.map(addonRow) : null}
            {show("style") ? paidLooks.map(addonRow) : null}
            {canManage && addons ? (
              <Typography variant="caption" color="text.secondary">
                Server ID {addons.serverId.slice(0, 8)}.
              </Typography>
            ) : null}
          </Stack>
        </CardContent>
      </Card>

      {canManage ? (
        <Card sx={surfaceSx}>
          <CardContent>
            <Stack spacing={1.5}>
              <Typography variant="h6">Available</Typography>
              {show("feature") ? (
                <>
                  {catalogError ? <Alert severity="warning">{catalogError}</Alert> : null}
                  {catalog === null && !catalogError ? <CircularProgress size={24} /> : null}
                  {available.map((e) => (
                    <Paper key={e.id} variant="inset" sx={{ p: 2 }}>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ sm: "center" }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                            <Typography fontWeight="fontWeightBold">{e.name}</Typography>
                            <Typography variant="body2" color="text.secondary">{e.version}</Typography>
                            <Badges type="feature" paid={false} />
                          </Stack>
                          <Typography variant="body2" color="text.secondary">{e.description}</Typography>
                          {!e.compatible ? (
                            <Typography variant="body2" color="warning.main">Needs Nexternel {e.minNexternel} or newer.</Typography>
                          ) : null}
                        </Box>
                        <Button variant="contained" disabled={!e.compatible || busy !== null} onClick={() => setInstalling({ kind: "catalog", entry: e })}>
                          Install
                        </Button>
                      </Stack>
                    </Paper>
                  ))}
                  {catalog && available.length === 0 ? (
                    <Typography color="text.secondary">All installed.</Typography>
                  ) : null}
                </>
              ) : null}
              {show("style") && paidShown ? (
                !addons?.available ? (
                  <Typography variant="body2" color="text.secondary">
                    Paid Looks: coming soon.
                  </Typography>
                ) : null
              ) : null}
              <Box sx={{ pt: 1 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Install from a file</Typography>
                <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(e) => void chooseFile(e.target.files?.[0])} />
                <Button variant="outlined" disabled={busy !== null} onClick={() => fileInput.current?.click()}>
                  Choose file…
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      {installing ? (
        <InstallDialog
          target={installing}
          onClose={() => setInstalling(null)}
          onInstall={async (grants) => {
            const t = installing;
            await run("install", async () => {
              const res = t.kind === "catalog" ? await api.installPlugin(t.entry.id, grants) : await api.installPluginFile(t.file, grants);
              void loadCatalog();
              return res.plugin.missingSettings.length
                ? `${res.plugin.name} is installed. Fill in its settings to start it.`
                : `${res.plugin.name} is installed and starting.`;
            });
            setInstalling(null);
          }}
        />
      ) : null}
    </Stack>
  );
}
