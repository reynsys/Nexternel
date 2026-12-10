import { useMemo } from "react";
import ExtensionRoundedIcon from "@mui/icons-material/ExtensionRounded";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import CalendarMonthOutlinedIcon from "@mui/icons-material/CalendarMonthOutlined";
import TuneOutlinedIcon from "@mui/icons-material/TuneOutlined";
import PublicRoundedIcon from "@mui/icons-material/PublicRounded";
import { usePluginHostOptional } from "../plugins/PluginHostContext";
import { useAnywhereView } from "../lib/use-anywhere-view";
import { PAID_ON_SALE } from "../lib/paid-on-sale";
import { ANYWHERE_PATH, MAIN_NAV, MANAGE_EXTENSIONS_PATH, type NavItem } from "./nav";

const PAGE_ICON = { setup: TuneOutlinedIcon, dates: CalendarMonthOutlinedIcon, tracking: PlaceOutlinedIcon };

/**
 * The main menu, with one Extensions group just above Settings: the page of each switched-on
 * extension, Nexternel Anywhere (see PAID_ON_SALE), then Manage extensions. It stays one button however many are added.
 * `canSeeSystem`: the person may see system settings (only they see Anywhere).
 */
export function useMainNav(canSeeSystem: boolean): NavItem[] {
  const plugins = usePluginHostOptional()?.plugins;
  const anywhere = useAnywhereView(canSeeSystem && !PAID_ON_SALE);
  const showAnywhere = PAID_ON_SALE || Boolean(anywhere?.licensed || anywhere?.setUp);
  return useMemo(() => {
    const pages: NavItem[] = (plugins ?? [])
      .filter((p) => p.enabled)
      .flatMap((p) =>
        (p.pages ?? []).map((page) => ({
          label: page.label,
          to: `/plugin-page/${p.id}/${page.id}`,
          icon: PAGE_ICON[page.block] ?? PlaceOutlinedIcon,
          auth: true,
        }))
      );
    const manage: NavItem = {
      label: "Manage extensions",
      to: MANAGE_EXTENSIONS_PATH,
      icon: ExtensionRoundedIcon,
      auth: true,
      permission: "viewSystem",
    };
    const anywhereLine: NavItem = {
      label: "Nexternel Anywhere",
      to: ANYWHERE_PATH,
      icon: PublicRoundedIcon,
      auth: true,
      permission: "viewSystem",
    };
    const children = [...pages, ...(showAnywhere ? [anywhereLine] : []), manage];
    const group: NavItem = {
      label: "Extensions",
      to: children[0]!.to,
      icon: ExtensionRoundedIcon,
      auth: true,
      alsoActiveFor: children.map((c) => c.to),
      children,
    };
    const settings = MAIN_NAV.findIndex((item) => item.to === "/admin/settings");
    return [...MAIN_NAV.slice(0, settings), group, ...MAIN_NAV.slice(settings)];
  }, [plugins, showAnywhere]);
}
