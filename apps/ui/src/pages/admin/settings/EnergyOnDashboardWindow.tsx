/**
 * Settings → Energy → Show on a dashboard: puts Consumption and Live power (and Devices, once some are chosen) on a dashboard in one go,
 * in their own section at the top, and opens it (Rey 16/12: after adding the meters, nothing showed them).
 */
import { useEffect, useState } from "react";
import { Alert, FormControl, InputLabel, MenuItem, Select, TextField } from "@mui/material";
import { useNavigate } from "react-router-dom";
import { api, type DashboardSummary } from "../../../api";
import { EditWindow, errorText } from "../../../components/EditWindow";
import { migratePersistedDashboardDocument } from "../../../lib/panel-compatibility";

const NEW = "new";

export function EnergyOnDashboardWindow({ withDevices, onClose }: { withDevices: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [list, setList] = useState<DashboardSummary[] | null>(null);
  const [id, setId] = useState(NEW);
  const [name, setName] = useState("Energy");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .dashboards()
      .then((r) => setList(r.dashboards))
      .catch((err) => setError(errorText(err)));
  }, []);

  async function add() {
    const { dashboard } = id === NEW ? await api.createDashboard(name.trim()) : await api.getDashboard(id);
    const doc = migratePersistedDashboardDocument(dashboard.document, dashboard.name);
    const key = Date.now().toString(36);
    const part = (cols: number) => Math.round((cols / 60) * (doc.gridCols ?? 60));
    const panel = (what: string, x: number, y: number, w: number, h: number, config: Record<string, unknown>) => {
      const i = `energy-${what}-${key}`;
      return { id: i, type: "panel.energy-use", layout: { i, x: part(x), y, w: part(w), h }, bindings: {}, config: { ...config, appearance: { layout: "card" } } };
    };
    const section = {
      id: `energy-${key}`,
      title: "Energy",
      order: 0,
      collapsed: false,
      roomId: null,
      icon: "bolt",
      colSpan: 12,
      panels: [
        panel("use", 0, 0, 32, withDevices ? 5 : 3, { energyShow: "use", energyPeriod: "day" }),
        panel("live", 32, 0, 28, 3, { energyShow: "live" }),
        ...(withDevices ? [panel("devices", 32, 3, 28, 2, { energyShow: "devices", energyPeriod: "day" })] : []),
      ],
    } as unknown as (typeof doc.sections)[number];
    // A new dashboard starts with an empty section: the Energy one takes its place.
    const others = id === NEW ? [] : [...doc.sections].sort((a, b) => a.order - b.order);
    await api.saveDashboard(dashboard.id, {
      name: dashboard.name,
      document: { ...doc, ...(id === NEW ? { tabIcon: "bolt" } : {}), sections: [section, ...others.map((s, i) => ({ ...s, order: i + 1 }))] },
    });
    onClose();
    navigate(`/dashboards/${dashboard.id}`);
  }

  return (
    <EditWindow title="Show on a dashboard" saveLabel="Add" ready={list !== null && (id !== NEW || Boolean(name.trim()))} onClose={onClose} save={add}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <FormControl size="small" fullWidth>
        <InputLabel id="energy-dashboard">Dashboard</InputLabel>
        <Select labelId="energy-dashboard" label="Dashboard" value={id} onChange={(e) => setId(e.target.value)}>
          <MenuItem value={NEW}>New dashboard</MenuItem>
          {(list ?? []).map((d) => (
            <MenuItem key={d.id} value={d.id}>
              {d.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {id === NEW ? <TextField size="small" fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} /> : null}
    </EditWindow>
  );
}
