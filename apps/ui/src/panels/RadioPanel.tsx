import type { WidgetInstance } from "../api";
import { RadioWidget } from "../widgets/general/RadioWidget";

type Props = {
  title?: string;
  config?: Record<string, unknown>;
};

export function RadioPanel({ title, config }: Props) {
  const widget: WidgetInstance = {
    id: "panel-radio",
    type: "radio",
    title,
    layout: { i: "panel-radio", x: 0, y: 0, w: 4, h: 6 },
    bindings: {},
    config: config ?? {},
  };
  return <RadioWidget widget={widget} />;
}
