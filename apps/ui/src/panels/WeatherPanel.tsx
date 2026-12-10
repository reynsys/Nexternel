import type { WidgetInstance } from "../api";
import { ITEM_NEEDS } from "../lib/panel-item-grid";
import { useReportPanelItems } from "../lib/panel-items-context";
import { WeatherWidget } from "../widgets/general/WeatherWidget";
import { generalDefaultConfig } from "../widgets/general/config";

type Props = {
  config?: Record<string, unknown>;
  title?: string;
};

export function WeatherPanel({ config, title }: Props) {
  useReportPanelItems({ ...ITEM_NEEDS.weather, count: 1, across: 1 });
  const widget: WidgetInstance = {
    id: "panel-weather",
    type: "weather",
    title,
    layout: { i: "panel-weather", x: 0, y: 0, w: 8, h: 4 },
    bindings: {},
    config: { ...generalDefaultConfig("weather"), ...(config ?? {}) },
  };
  return <WeatherWidget widget={widget} />;
}
