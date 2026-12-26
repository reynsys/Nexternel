import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import GridLayout, { type Layout } from "react-grid-layout";
import {
  Box,
  Button,
  Stack,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import AddIcon from "@mui/icons-material/Add";
import type { CameraRecord, Capability, PanelInstance } from "../api";
import type { RuntimePanelInstance } from "../lib/panel-compatibility/types";
import { runtimeConfigToPanelRecord } from "../lib/panel-compatibility/panel-config";
import { runtimePanelToPanelInstance, toRenderPanel } from "../lib/panel-compatibility/render-adapter";
import { PANEL_DRAG_HANDLE, PANEL_NO_DRAG, PanelCard } from "./PanelCard";
import { PanelPlaceActions, PanelPlaceContext, type PanelPlace } from "./panel-editor/PanelPlaceActions";
import { SidePanel } from "./side-panel/SidePanel";
import { PanelPreview } from "./panel-editor/PanelEditorShell";
import { PluginPanelEditor } from "./panel-editor/PluginPanelEditor";
import { mergeRuntimePanelPatch } from "../lib/panel-compatibility/normalize-panel";
import { PanelAreaLineContext, type PanelAreaLineChoice } from "./PanelAreaLineFields";
import { api } from "../api";
import { normalizePanelKind } from "../lib/panel-kind";
import { flowCommit, flowGridForWidth, flowLayout, flowRowHeight, itemsAcross, type FlowPanel, type FlowScreen, type PanelItems } from "../panels/flow-layout";
import { PanelItemsContext, type PanelItemsLink } from "../lib/panel-items-context";
import { PanelWidgetEditor, isPanelWidgetType, panelLabel } from "../widgets/panel";
import { GAUGE_WIDGET_TYPE } from "../widgets/gauge";
import { EChartsWidgetEditor } from "../widgets/echarts/EChartsWidgetEditor";
import { isEchartsWidgetType } from "../widgets/echarts/config";
import { getPanelContribution } from "../plugins/registry";
import { panelTitleIcon } from "../lib/panel-title-icon";
import type { AutomaticTitle } from "./PanelTitleFields";
import { useSkin } from "../skins/SkinProvider";
import { automaticPanelHeading, minPanelRowPx, panelChromePx, panelHeading } from "../lib/panel-heading";
import {
  panelAsGeneralWidget,
  resolveDashboardEditorKind,
} from "../lib/panel-editor-route";
import { GeneralWidgetEditor } from "../widgets/GeneralWidgetEditor";
import { migrateContributionPanelType, readPanelAreaLine, withPanelAreaLine, type PanelAreaLine } from "@nexternel/domain";
import {
  DASHBOARD_GRID_MARGIN_X,
  DASHBOARD_GRID_MARGIN_Y,
} from "../panels/grid-geometry";
import {
  clampSectionLayout,
  gridLayoutItemForPanel,
  gridLayoutsEqual,
  panelSectionLayoutMatches,
} from "../panels/placement";
import type { PanelActivity } from "../lib/dashboard-data-runtime";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { createEdgeScroller } from "../lib/edge-scroll";

/** Diagonal two-way arrow (Material "open in full"), drawn in the handle with a mask. */
/** The resize corner's picture: two solid triangles pointing apart and a dot between them (soft corners). */
const RESIZE_MARK = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g stroke="#000" stroke-width="1.2" stroke-linejoin="round"><path d="M5.5 5.5l5.6 1.2-4.4 4.4z"/><path d="M18.5 18.5l-5.6-1.2 4.4-4.4z"/></g><circle cx="12" cy="12" r="1.5"/></svg>')}")`;

/** The Edit menu's preview is drawn at the size the panel has; it asks for no other. */
const ignoreReport: PanelItemsLink["report"] = () => undefined;

type Props = {
  /** Steps the dashboard's panels are arranged on (60 or 48; six to a square). */
  gridCols?: number;
  sectionId: string;
  sectionRoomId?: string | null;
  sectionTitle?: string;
  panels: RuntimePanelInstance[];
  capabilities: Capability[];
  /** Every camera, so camera panels can name their title strip like other panels. */
  cameras?: CameraRecord[];
  automationIds?: readonly string[];
  editMode: boolean;
  /** Add a panel to this section (while editing). */
  onAddPanel?: () => void;
  /** Start editing with a panel being added here (people who may edit, outside editing). */
  onStartAdding?: () => void;
  activity?: PanelActivity;
  onLayoutChange: (sectionId: string, next: Layout[]) => void;
  onRemovePanel: (sectionId: string, panelId: string) => void;
  /** Editors send saved-format changes; the dashboard decodes them into the runtime panel. */
  onUpdatePanel: (
    sectionId: string,
    panelId: string,
    patch: Partial<PanelInstance>
  ) => void;
  onMovePanel?: (fromSectionId: string, toSectionId: string, panelId: string) => void;
  /** The dashboard's other sections, for "Move to section". */
  moveTargets?: { id: string; title: string }[];
  onCapabilityState?: (
    capabilityId: string,
    value: unknown,
    quality?: string,
    updatedAt?: string
  ) => void;
};

function widgetTypeLabel(type: string): string {
  const migrated = migrateContributionPanelType(type);
  if (isPanelWidgetType(migrated)) return panelLabel(migrated);
  if (migrated === GAUGE_WIDGET_TYPE || isEchartsWidgetType(migrated)) return "Gauge";
  return getPanelContribution(migrated)?.label ?? type;
}



/** A panel's button while arranging, in its title: Edit (move and remove are in its Edit menu too). */
function PanelEditButton({ name, onEdit }: { name: string; onEdit: () => void }) {
  return (
    <Tooltip title="Edit this panel">
      <Button variant="outlined" size="small" aria-label={`Edit ${name}`} onClick={onEdit} sx={{ minWidth: 36, width: 36, minHeight: 36, height: 36, p: 0 }}>
        <EditOutlinedIcon fontSize="small" />
      </Button>
    </Tooltip>
  );
}

/**
 * RGL inside accordion/collapse needs measured width — WidthProvider often stays at 0.
 */
export function SectionGrid({
  gridCols = 60,
  sectionId,
  sectionRoomId,
  sectionTitle,
  panels,
  capabilities,
  cameras = [],
  automationIds,
  editMode,
  onAddPanel,
  onStartAdding,
  activity = "visible",
  onLayoutChange,
  onRemovePanel,
  onUpdatePanel,
  onMovePanel,
  moveTargets = [],
  onCapabilityState,
}: Props) {
  const theme = useTheme();
  const { letterScale } = useSkin();
  const edgeScroller = useMemo(() => createEdgeScroller(), []);
  const hostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [editPanelId, setEditPanelId] = useState<string | null>(null);
  // Leaving edit mode (Save or Cancel) closes a panel's Edit menu.
  useEffect(() => {
    if (!editMode) setEditPanelId(null);
  }, [editMode]);

  const mutedLabel = alpha(theme.palette.text.primary, theme.palette.mode === "dark" ? 0.62 : 0.55);

  const prevWidthRef = useRef(0);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const measure = () => {
      // The grid sits inside the box's padding, so it gets the content width.
      const cs = getComputedStyle(el);
      const w = Math.floor(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
      if (w > 0 && w !== prevWidthRef.current) {
        prevWidthRef.current = w;
        setWidth(w);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  /** What room each panel's items need, so a narrow screen can give it (flow-layout.ts). */
  const [panelItems, setPanelItems] = useState<Record<string, PanelItems>>({});
  const itemReporters = useRef(new Map<string, PanelItemsLink["report"]>());
  const reportItemsFor = useCallback((id: string) => {
    let report = itemReporters.current.get(id);
    if (!report) {
      report = (next) =>
        setPanelItems((all) => {
          const had = all[id];
          if (!next) {
            if (!had) return all;
            const { [id]: _gone, ...rest } = all;
            return rest;
          }
          if (had && JSON.stringify(had) === JSON.stringify(next)) return all;
          return { ...all, [id]: next };
        });
      itemReporters.current.set(id, report);
    }
    return report;
  }, []);

  /** Saved placement (full-width arrangement in steps, with each panel's size limits). */
  const savedItems = useMemo(
    () =>
      panels
        .filter((p) => typeof p.id === "string" && p.id.trim())
        .map((p) => {
          const item: FlowPanel = gridLayoutItemForPanel(p);
          // A gauge reads well small: on a phone two sit side by side (flow-layout.ts).
          if (normalizePanelKind(p.type) === "panel.gauge") item.compact = true;
          return panelItems[p.id] ? { ...item, items: panelItems[p.id] } : item;
        }),
    [panels, panelItems]
  );
  /** This screen: exactly as arranged when it fits, otherwise flowed in order (flow-layout.ts). */
  // Rows are never shorter than the Look's panel frame and title need (thick frames, e.g. HUD, on phones).
  const grid = flowGridForWidth(width, gridCols, minPanelRowPx(theme.nx?.panelInset, letterScale));
  const cols = grid.cols;
  const narrow = cols < gridCols;
  const squarePx = Math.max(1, grid.rowHeight);
  const rowHeight = narrow ? flowRowHeight(squarePx) : squarePx;
  const panelInset = theme.nx?.panelInset;
  const screen = useMemo<FlowScreen>(
    () => ({ widthPx: grid.gridWidth, squarePx, chrome: panelChromePx(panelInset, letterScale) }),
    [grid.gridWidth, squarePx, panelInset, letterScale]
  );
  const flowed = useMemo(() => flowLayout(savedItems, cols, gridCols, screen), [savedItems, cols, gridCols, screen]);
  /** How a panel is shown on this screen, for the panel itself and for its Edit menu's preview. */
  const itemsLinkFor = (id: string, report: PanelItemsLink["report"]): PanelItemsLink => {
    const items = panelItems[id];
    const shown = flowed.find((p) => p.i === id);
    return {
      report,
      narrow,
      rowPx: grid.gridWidth,
      across: narrow && items && shown ? itemsAcross(items, shown.w, cols, screen) : null,
    };
  };

  const [gridLayout, setGridLayout] = useState<Layout[]>(flowed);
  const gridLayoutRef = useRef(gridLayout);

  useLayoutEffect(() => {
    if (gridLayoutsEqual(gridLayoutRef.current, flowed)) return;
    gridLayoutRef.current = flowed;
    setGridLayout(flowed);
  }, [flowed]);

  const commitLayout = useCallback(
    (next: Layout[], resizedId: string | null) => {
      if (!editMode) return;
      if (next.length === 0 && panels.length > 0) return;
      const persisted = clampSectionLayout(panels, flowCommit(savedItems, next, resizedId, cols, gridCols));
      if (!panelSectionLayoutMatches(panels, persisted)) {
        onLayoutChange(sectionId, persisted);
        return;
      }
      // Nothing to save (e.g. a drop that keeps the order): snap back to the flowed layout.
      gridLayoutRef.current = flowed;
      setGridLayout(flowed);
    },
    [editMode, onLayoutChange, panels, savedItems, cols, flowed, sectionId, gridCols]
  );

  const editing = editPanelId ? panels.find((p) => p.id === editPanelId) ?? null : null;
  const editorKind = editing ? resolveDashboardEditorKind(editing) : null;
  /** Editors read and write the saved format — exactly what a save would store. */
  const editingSaved = editing ? toRenderPanel(editing) : null;
  const integrationEditWidget =
    editingSaved && editorKind === "integration-panel" ? panelAsGeneralWidget(editingSaved) : null;
  /** What the editing panel shows with no title or icon of its own — shown greyed in its editor. */
  const editingAutomatic: AutomaticTitle | undefined = (() => {
    if (!editing) return undefined;
    const auto = panelHeading({ ...editing, title: undefined }, capabilities, sectionRoomId, cameras, automationIds);
    return {
      title: auto.title,
      icon: panelTitleIcon(editing.type, runtimeConfigToPanelRecord(editing.config), auto, { ignoreChoice: true }),
    };
  })();

  /** The editing panel's size on this dashboard, so the Edit menu's preview matches it. */
  const editingSize = (() => {
    const item = editing ? gridLayout.find((l) => l.i === editing.id) : undefined;
    if (!item || grid.gridWidth <= 0) return { width: 440, height: 220 };
    const colW = (grid.gridWidth - DASHBOARD_GRID_MARGIN_X * (cols - 1)) / cols;
    return {
      width: item.w * colW + (item.w - 1) * DASHBOARD_GRID_MARGIN_X,
      height: item.h * rowHeight + (item.h - 1) * DASHBOARD_GRID_MARGIN_Y,
    };
  })();
  /** Where the panel being edited sits: its Edit menu can move it to another section or remove it. */
  const editingPlace: PanelPlace | null = editing
    ? {
        name: panelHeading(editing, capabilities, sectionRoomId, cameras, automationIds).title || widgetTypeLabel(editing.type),
        section: { id: sectionId, title: sectionTitle ?? "" },
        moveTargets: onMovePanel ? moveTargets : [],
        onMove: (to) => {
          setEditPanelId(null);
          onMovePanel?.(sectionId, to, editing.id);
        },
        onRemove: () => {
          setEditPanelId(null);
          onRemovePanel(sectionId, editing.id);
        },
      }
    : null;
  // "Area shown under the title" of the panel being edited: its editor's title block shows the choice
  // (PanelAreaLineFields); it goes into whatever that editor saves, and into its preview.
  const [areaLine, setAreaLine] = useState<PanelAreaLine>({ mode: "auto" });
  const [areaList, setAreaList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (!editing) return;
    setAreaLine(readPanelAreaLine(runtimeConfigToPanelRecord(editing.config)));
    void api
      .rooms()
      .then((r) => setAreaList(r.rooms.map((room) => ({ id: room.id, name: room.name }))))
      .catch(() => undefined);
    // Each time another panel's menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editPanelId]);
  const withAreaLine = (patch: Partial<PanelInstance>): Partial<PanelInstance> =>
    editing
      ? { ...patch, config: withPanelAreaLine((patch.config ?? runtimePanelToPanelInstance(editing).config) as Record<string, unknown>, areaLine) }
      : patch;
  const areaLineChoice: PanelAreaLineChoice | null = editing
    ? {
        value: areaLine,
        onChange: setAreaLine,
        automatic: automaticPanelHeading(editing, capabilities, sectionRoomId, cameras, automationIds).area,
        areas: areaList,
      }
    : null;
  const renderPreview = (patch: Partial<PanelInstance>) =>
    editing ? (
      <PanelItemsContext.Provider value={itemsLinkFor(editing.id, ignoreReport)}>
        <PanelPreview
          panel={mergeRuntimePanelPatch(editing, withAreaLine(patch))}
          size={editingSize}
          capabilities={capabilities}
          cameras={cameras}
          automationIds={automationIds}
          sectionRoomId={sectionRoomId}
        />
      </PanelItemsContext.Provider>
    ) : null;

  return (
    <Box
      ref={hostRef}
      data-nx-section-grid={sectionId}
      // Pressing the resize corner must not start the browser's own selection scrolling (it races
      // ahead of the grid); the calm edge scrolling in lib/edge-scroll.ts takes care of it.
      onMouseDownCapture={(e) => {
        if ((e.target as Element).closest?.(".react-resizable-handle")) e.preventDefault();
      }}
      sx={{
        width: "100%",
        minHeight: panels.length ? 160 : 72,
        // Resize corner: two triangles and a dot on a filled button of the current Look (Appearance) —
        // its fill, ink, edge, shadow, corners and shape (e.g. HUD cut corners) — above everything in the
        // panel (its content layer is raised above the Look's panel frame), so it is easy to find and grab.
        "& .react-grid-item > .react-resizable-handle.react-resizable-handle-se": (t) => ({
          zIndex: 20,
          width: 22,
          height: 22,
          right: 3,
          bottom: 3,
          padding: 0,
          boxSizing: "border-box",
          backgroundImage: "none",
          borderRadius: t.nx.radiusControl,
          ...(t.nx.buttonShape && t.nx.buttonShape !== "none" ? { clipPath: t.nx.buttonShape } : {}),
          backgroundColor: t.nx.primaryFill || t.palette.primary.main,
          ...(t.nx.primaryBorder ? { border: t.nx.primaryBorder } : {}),
          boxShadow: t.nx.primaryShadow || "0 2px 8px rgba(0,0,0,.45)",
          transition: "transform .15s ease, filter .15s ease",
          "&:hover": { transform: "scale(1.12)", filter: "brightness(1.15)" },
          "&::after": {
            content: '""',
            position: "absolute",
            inset: 0,
            width: "auto",
            height: "auto",
            border: 0,
            // The picture takes the Look's button ink (its text colour on a filled button).
            backgroundColor: t.nx.primaryInk || t.palette.primary.contrastText,
            WebkitMaskImage: RESIZE_MARK,
            maskImage: RESIZE_MARK,
            maskSize: "contain",
            WebkitMaskSize: "contain",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
          },
        }),
        // The size preview while resizing or moving: accent stripes and a dashed outline, visible on any background.
        "& .react-grid-item.react-grid-placeholder": (t) => ({
          opacity: 1,
          borderRadius: 1,
          background: `repeating-linear-gradient(45deg, ${alpha(t.palette.primary.main, 0.38)} 0 10px, ${alpha(t.palette.primary.main, 0.14)} 10px 20px)`,
          outline: `2px dashed ${t.palette.primary.main}`,
          outlineOffset: "-2px",
        }),
        // The same in both modes: arranging the dashboard does not move or resize anything.
        p: 0.5,
        /* RGL sets pixel height on .react-grid-item; children must fill it. */
        // Each panel keeps its own content inside (PanelCard clips); the grid cell does not, so a
        // Look's panel shadows and frames are never cut off.
        "& .react-grid-item": {
          overflow: "visible",
          boxSizing: "border-box",
        },
        "& .react-grid-item > div": {
          width: "100%",
          maxWidth: "100%",
          height: "100%",
          minHeight: 0,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          boxSizing: "border-box",
        },
      }}
    >
      {width > 0 && panels.length > 0 && (
        <GridLayout
          className="layout"
          width={grid.gridWidth}
          layout={gridLayout}
          cols={cols}
          rowHeight={rowHeight}
          margin={[DASHBOARD_GRID_MARGIN_X, DASHBOARD_GRID_MARGIN_Y]}
          containerPadding={[0, 0]}
          isDraggable={editMode}
          // Not on narrow screens (phones): there panels flow in order, and a corner on top of the panel's
          // content changed the laptop arrangement too. Sizes are set on a wider screen.
          isResizable={editMode && cols >= gridCols}
          compactType="vertical"
          preventCollision={false}
          draggableHandle={`.${PANEL_DRAG_HANDLE}`}
          draggableCancel={`.${PANEL_NO_DRAG}`}
          onResizeStart={(_l, _o, _n, _p, e) => edgeScroller.start(e)}
          onResize={(_l, _o, _n, _p, e) => edgeScroller.move(e)}
          onResizeStop={(next, _old, item) => {
            edgeScroller.stop();
            commitLayout(next, item.i);
          }}
          onDragStop={(next) => commitLayout(next, null)}
          resizeHandles={["se"]}
        >
          {panels.map((w) => {
            const tileTitle = panelHeading(w, capabilities, sectionRoomId, cameras, automationIds).title;
            return (
              <div
                key={w.id}
                data-nx-grid-widget={w.id}
                data-nx-widget-title={tileTitle ?? undefined}
              >
                <PanelItemsContext.Provider value={itemsLinkFor(w.id, reportItemsFor(w.id))}>
                <PanelCard
                  panel={w}
                  capabilities={capabilities}
                  cameras={cameras}
                  automationIds={automationIds}
                  sectionRoomId={sectionRoomId}
                  editMode={editMode}
                  activity={activity}
                  onCapabilityState={onCapabilityState}
                  editFallbackTitle={widgetTypeLabel(w.type)}
                  editActions={
                    editMode ? <PanelEditButton name={tileTitle || widgetTypeLabel(w.type)} onEdit={() => setEditPanelId(w.id)} /> : undefined
                  }
                />
                </PanelItemsContext.Provider>
              </div>
            );
          })}
        </GridLayout>
      )}
      {panels.length === 0 && (
        <Stack alignItems="center" spacing={1.5} sx={{ p: 2 }}>
          <Typography sx={{ textAlign: "center", color: mutedLabel }}>
            No panels.
          </Typography>
          {/* While editing: add a panel here. Otherwise (for people who may edit): start editing with it. */}
          {(editMode ? onAddPanel : onStartAdding) ? (
            <Button variant={editMode ? "contained" : "outlined"} startIcon={<AddIcon />} onClick={editMode ? onAddPanel : onStartAdding}>
              {editMode ? "Add panel" : "Edit dashboard"}
            </Button>
          ) : null}
        </Stack>
      )}

      <PanelAreaLineContext.Provider value={areaLineChoice}>
      <PanelPlaceContext.Provider value={editingPlace}>
      {editorKind === "scoped-panel" && editing && editingSaved && (
        <PanelWidgetEditor
          open
          widget={editingSaved}
          sectionRoomId={sectionRoomId}
          sectionTitle={sectionTitle}
          automatic={editingAutomatic}
          renderPreview={renderPreview}
          onClose={() => setEditPanelId(null)}
          onSave={(patch) => {
            onUpdatePanel(sectionId, editing.id, withAreaLine(patch));
          }}
        />
      )}

      {editorKind === "integration-panel" && integrationEditWidget && editing && (
        <GeneralWidgetEditor
          open
          widget={integrationEditWidget}
          automatic={editingAutomatic}
          renderPreview={(patch) => renderPreview({ ...patch, type: editing.type })}
          onClose={() => setEditPanelId(null)}
          onSave={(patch) => {
            onUpdatePanel(sectionId, editing.id, withAreaLine({
              ...patch,
              type: editing.type,
            }));
          }}
        />
      )}

      {editorKind === "plugin-panel" && editing && editingSaved && (
        <PluginPanelEditor
          open
          widget={editingSaved}
          kindLabel={getPanelContribution(editing.type)?.label ?? "Extension panel"}
          automatic={editingAutomatic}
          renderPreview={renderPreview}
          onClose={() => setEditPanelId(null)}
          onSave={(patch) => {
            onUpdatePanel(sectionId, editing.id, withAreaLine(patch));
          }}
        />
      )}

      {editorKind === "gauge" && editing && editingSaved && (
        <EChartsWidgetEditor
          open
          widget={editingSaved}
          capabilities={capabilities}
          renderPreview={renderPreview}
          onClose={() => setEditPanelId(null)}
          onSave={(patch) => {
            onUpdatePanel(sectionId, editing.id, withAreaLine(patch));
          }}
        />
      )}
      {editing && editorKind === null && (
        // A panel type without settings of its own: its Edit menu has only where it sits.
        <SidePanel
          open
          onClose={() => setEditPanelId(null)}
          title={`Edit ${editingPlace?.name ?? "panel"}`}
          footer={
            // Nothing here waits to be applied (moving or removing the panel happens at once).
            <Button variant="contained" fullWidth onClick={() => setEditPanelId(null)}>
              Done
            </Button>
          }
        >
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              This panel has no settings of its own.
            </Typography>
            <PanelPlaceActions />
          </Stack>
        </SidePanel>
      )}
      </PanelPlaceContext.Provider>
      </PanelAreaLineContext.Provider>
    </Box>
  );
}
