import type { WidgetInstance } from "../api";
import { ListWidget } from "../widgets/general/ListWidget";

type Props = {
  title?: string;
  config?: Record<string, unknown>;
};

export function ListPanel({ title, config }: Props) {
  const widget: WidgetInstance = {
    id: "panel-list",
    type: "list",
    title,
    layout: { i: "panel-list", x: 0, y: 0, w: 4, h: 4 },
    bindings: {},
    config: config ?? {},
  };
  return <ListWidget widget={widget} />;
}
