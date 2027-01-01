import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack, TextField, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import PlayArrowRoundedIcon from "@mui/icons-material/PlayArrowRounded";
import { AUTOMATION_NAME_MAX, AUTOMATION_PARTS, AutomationError, PRESS_TO_START, automationItemGroup, describeAutomation, pressWord, type AutomationItem, SECURITY_STATES, SECURITY_STATE_WORDS, type SecurityState, shownUnit } from "@nexternel/domain";
import { api, type AutomationPlace, type Capability } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { ItemPicker } from "../../../components/ItemPicker";
import { PanelTile } from "../../../components/PanelTile";
import { PlaceSearch } from "../../../components/PlaceSearch";
import { Segmented } from "../../../components/Segmented";
import { parseCapabilityReading, yesNoWord } from "../../../panels/parse-capability-reading";
import { actionsFor, canBeTold, isOnOff, isReading, isRemote, newAction, newCheck, pressesOf, toDefinition, toThen, undoWord, type Draft, type DraftAction, type DraftAfter, type DraftCheck, type DraftWhen, type WhenKind } from "./draft";

const DAYS = [["Mon", 1], ["Tue", 2], ["Wed", 3], ["Thu", 4], ["Fri", 5], ["Sat", 6], ["Sun", 0]] as const;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="inset" component="section" aria-label={title} sx={{ p: { xs: 1.5, sm: 2 } }}>
      <Typography variant="subtitle1" component="h3" color="primary.main" sx={{ mb: 1.5 }}>
        {title}
      </Typography>
      <Stack spacing={2}>{children}</Stack>
    </Paper>
  );
}

/** What is wrong with a box (its field, as AutomationError names it), once the owner pressed Save or Try now. */
const Problems = createContext<(field: string) => string | null>(() => null);
const useProblem = (field: string | undefined) => {
  const of = useContext(Problems);
  return field ? of(field) : null;
};

/** A group of buttons that can be what is missing: its words in red under it. */
function Spot({ field, children }: { field: string; children: ReactNode }) {
  const problem = useProblem(field);
  return (
    <Box data-field={field}>
      {children}
      {problem ? (
        <Typography variant="caption" color="error" sx={{ display: "block", mt: 0.75, mx: 1.75 }}>
          {problem}
        </Typography>
      ) : null}
    </Box>
  );
}

const Row = ({ children }: { children: ReactNode }) => <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "center" }}>{children}</Box>;

function Choice({ label, value, options, onChange, width = 220, field }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (v: string) => void; width?: number; field?: string }) {
  const problem = useProblem(field);
  return (
    <TextField select size="small" label={label} value={options.some((o) => o.value === value) ? value : ""} onChange={(e) => onChange(e.target.value)} error={Boolean(problem)} helperText={problem} data-field={field} sx={{ width, maxWidth: "100%" }}>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

function NumberBox({ label, value, onChange, width = 112, field }: { label: string; value: string; onChange: (v: string) => void; width?: number; field?: string }) {
  const problem = useProblem(field);
  return (
    <TextField size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(problem)} helperText={problem} data-field={field} slotProps={{ htmlInput: { inputMode: "decimal" } }} sx={{ width: problem ? Math.max(width, 160) : width }} />
  );
}
function TimeBox({ label, value, onChange, field }: { label: string; value: string; onChange: (v: string) => void; field?: string }) {
  const problem = useProblem(field);
  return (
    <TextField size="small" type="time" label={label} value={value} onChange={(e) => onChange(e.target.value)} error={Boolean(problem)} helperText={problem} data-field={field} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: problem ? 180 : 128 }} />
  );
}

function ItemBox({ label, items, value, onChange, field }: { label: string; items: Capability[]; value: string; onChange: (id: string) => void; field: string }) {
  const problem = useProblem(field);
  return (
    <Box data-field={field} sx={{ width: "100%", maxWidth: 460 }}>
      <ItemPicker label={label} items={items} value={value} onChange={onChange} problem={problem} />
    </Box>
  );
}

function Now({ item }: { item: Capability | undefined }) {
  if (!item) return null;
  const { value, unit } = parseCapabilityReading(item);
  return (
    <Typography variant="body2" color="text.secondary">
      Now: {value}
      {unit ? ` ${unit}` : ""}
    </Typography>
  );
}

const yesNo = (c: Capability | undefined) => {
  const kind = c && automationItemGroup(c.kind) === "yesno" ? c.kind : "switch";
  return [{ value: "yes", label: yesNoWord(kind, true) }, { value: "no", label: yesNoWord(kind, false) }];
};
const SECURITY_CHOICES = SECURITY_STATES.map((s) => ({ value: s, label: SECURITY_STATE_WORDS[s] }));
const SIDES = [{ value: "above", label: "Above" }, { value: "below", label: "Below" }];

function RemoveButton({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <Tooltip title={what}>
      <Button variant="outlined" size="small" aria-label={what} onClick={onClick} sx={{ minWidth: 36, width: 36, minHeight: 36, height: 36, p: 0 }}>
        <DeleteOutlineIcon fontSize="small" />
      </Button>
    </Tooltip>
  );
}

/** A device and what it is told: in Actions, and as a message's button. */
function TellItem({
  a,
  label,
  items,
  byId,
  setAction,
  remove,
  field,
}: {
  a: DraftAction;
  label: string;
  /** Where its boxes are: "then.2" or "then.2.button". */
  field: string;
  items: Capability[];
  byId: Map<string, Capability>;
  setAction: (key: number, p: Partial<DraftAction>) => void;
  remove: ReactNode;
}) {
  const item = byId.get(a.itemId);
  const choices = actionsFor(item, a.cover);
  const number = choices.find((x) => x.id === a.do)?.number;
  return (
    <Stack spacing={1.5}>
      <Box sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
        <ItemBox
          label={label}
          field={`${field}.item`}
          items={items}
          value={a.itemId}
          onChange={(itemId) => setAction(a.key, { itemId, cover: "", value: "", do: actionsFor(byId.get(itemId), "").find((x) => !x.number || x.number.optional)?.id ?? "" })}
        />
        {remove}
      </Box>
      {item?.kind === "cover" ? (
        <Segmented
          label="What it is"
          value={a.cover || null}
          onChange={(cover) => setAction(a.key, { cover, ...(cover === "door" ? { do: "close", value: "" } : {}) })}
          options={[{ value: "blinds", label: "Blinds or curtains" }, { value: "door", label: "Door or gate" }]}
        />
      ) : null}
      {item ? (
        <Row>
          <Choice
            label="Do"
            field={`${field}.do`}
            value={a.do}
            options={choices.map((x) => ({ value: x.id, label: x.label }))}
            onChange={(v) => {
              const n = choices.find((x) => x.id === v)?.number;
              setAction(a.key, { do: v, value: n && !n.optional ? String(n.start) : "" });
            }}
          />
          {number ? <NumberBox label={number.label} field={`${field}.value`} value={a.value} onChange={(value) => setAction(a.key, { value })} width={160} /> : null}
        </Row>
      ) : null}
    </Stack>
  );
}

type Spotted = { field: string | null; note: string | null; message: string };
const spotted = (err: unknown): Spotted => {
  if (!(err instanceof AutomationError)) throw err;
  return { field: err.field, note: err.note, message: err.message };
};

/** Make or change one automation: the four parts, and the sentence of what Nexternel will do. */
export function AutomationEditor({
  start,
  items,
  place,
  onPlace,
  onClose,
  onSaved,
  onDelete,
}: {
  start: Draft;
  items: Capability[];
  place: AutomationPlace | null;
  onPlace: (p: AutomationPlace) => void;
  onClose: () => void;
  onSaved: () => void;
  onDelete: (() => void) | null;
}) {
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState<{ text: string; problem: string | null }[] | null>(null);
  const [findPlace, setFindPlace] = useState(false);
  // Who a message can go to, and the cameras whose picture can go with it.
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [cameras, setCameras] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    void api.messagePeople().then((r) => setPeople(r.people)).catch(() => undefined);
    void api.cameras().then((r) => setCameras(r.cameras.map((c) => ({ id: c.id, name: c.name })))).catch(() => undefined);
  }, []);

  const byId = useMemo(() => new Map(items.map((c) => [c.id, c])), [items]);
  const words: AutomationItem[] = items;
  const readings = useMemo(() => items.filter(isReading), [items]);
  const onOff = useMemo(() => items.filter(isOnOff), [items]);
  const remotes = useMemo(() => items.filter(isRemote), [items]);
  const tellable = useMemo(() => items.filter(canBeTold), [items]);

  const made = useMemo(() => {
    try {
      return { definition: toDefinition(d, byId), problem: null };
    } catch (err) {
      return { definition: null, problem: spotted(err) };
    }
  }, [d, byId]);
  // Try now needs only the Actions.
  const thenProblem = useMemo(() => {
    try {
      toThen(d, byId);
      return null;
    } catch (err) {
      return spotted(err);
    }
  }, [d, byId]);
  const needsPlace = d.when.kind === "sun" && !place;
  const allProblem: Spotted | null = !d.name.trim()
    ? { field: "name", note: "Give the automation a name.", message: "Give the automation a name." }
    : (made.problem ?? (needsPlace ? { field: "when.place", note: "Choose the place.", message: `${AUTOMATION_PARTS.when}: choose the place.` } : null));
  const missing = allProblem?.message ?? null;
  // Boxes are marked once the owner pressed Save ("all") or Try now ("then"), and the window goes to the first.
  const [shown, setShown] = useState<"all" | "then" | null>(null);
  const [jump, setJump] = useState(0);
  const problem = shown === "all" ? allProblem : shown === "then" ? thenProblem : null;
  const problemOf = (field: string) => (problem?.field === field ? problem.note : null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!jump || !problem?.field) return;
    const box = content.current?.querySelector<HTMLElement>(`[data-field="${problem.field}"]`);
    box?.scrollIntoView({ behavior: "smooth", block: "center" });
    box?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    // Only when a button was pressed, not while the owner fixes it.
  }, [jump]);
  const showProblem = (which: "all" | "then") => {
    setShown((s) => (s === "all" ? "all" : which));
    setJump((n) => n + 1);
  };

  const w = d.when;
  const whenItem = byId.get(w.itemId);
  const whenNumber = w.kind === "reading" && whenItem && automationItemGroup(whenItem.kind) === "number";
  const undo = undoWord(d, byId);
  const setWhen = (p: Partial<DraftWhen>) =>
    setD((x) => {
      const when = { ...x.when, ...p };
      const clock = when.kind === "time" || when.kind === "sun" || when.kind === "press" || when.kind === "security";
      return { ...x, when, after: clock && x.after.type === "back" ? { ...x.after, type: "stay" } : x.after };
    });
  const setCheck = (key: number, p: Partial<DraftCheck>) => setD((x) => ({ ...x, onlyIf: x.onlyIf.map((c) => (c.key === key ? { ...c, ...p } : c)) }));
  const setAction = (key: number, p: Partial<DraftAction>) => {
    setTried(null);
    setD((x) => ({ ...x, then: x.then.map((a) => (a.key === key ? { ...a, ...p } : a)) }));
  };
  const setAfter = (p: Partial<DraftAfter>) => setD((x) => ({ ...x, after: { ...x.after, ...p } }));

  async function run(what: () => Promise<void>, failed: string) {
    setBusy(true);
    setError(null);
    try {
      await what();
    } catch (err) {
      setError(err instanceof Error ? err.message : failed);
    } finally {
      setBusy(false);
    }
  }
  const save = () => {
    if (allProblem) return showProblem("all");
    return run(async () => {
      if (!made.definition) return;
      await api.saveAutomation(d.id, { name: d.name.trim(), definition: made.definition });
      onSaved();
    }, "Could not save the automation");
  };
  const tryNow = () => {
    setTried(null);
    if (thenProblem) return showProblem("then");
    return run(async () => setTried((await api.tryAutomation(toThen(d, byId))).results), "Could not try it");
  };
  const unit = whenItem?.unit ? ` (${shownUnit(whenItem)})` : "";
  const backLabel = w.kind === "remote"
    ? "when pressed again"
    : whenNumber
    ? `when ${w.is === "above" ? "below" : "above"}`
    : `when ${yesNoWord(w.kind === "switch" ? "switch" : whenItem?.kind, !w.yes).toLowerCase()}`;

  return (
    <Dialog
      open
      onClose={(_e, reason) => reason === "escapeKeyDown" && !busy && onClose()}
      fullWidth
      maxWidth="md"
      sx={(t) => ({ [t.breakpoints.down("sm")]: { "& .MuiDialog-paper": { m: 1, width: "calc(100% - 16px)", maxWidth: "none", maxHeight: "calc(100% - 16px)" } } })}
    >
      <DialogTitle sx={{ px: { xs: 2, sm: 3 } }}>{d.id ? "Edit automation" : "Add automation"}</DialogTitle>
      <DialogContent ref={content} sx={{ px: { xs: 2, sm: 3 } }}>
        <Problems.Provider value={problemOf}>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField
            size="small"
            label="Name"
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            error={Boolean(problemOf("name"))}
            helperText={problemOf("name")}
            data-field="name"
            slotProps={{ htmlInput: { maxLength: AUTOMATION_NAME_MAX } }}
            fullWidth
            autoFocus={!d.id}
          />

          <Part title={AUTOMATION_PARTS.when}>
            <Segmented<WhenKind>
              label={AUTOMATION_PARTS.when}
              value={w.kind}
              onChange={(kind) => setWhen({ kind, itemId: kind === "remote" && remotes.length === 1 ? remotes[0]!.id : "", press: "", forMin: kind === "switch" ? "0" : "5" })}
              options={[{ value: "reading", label: "Reading" }, { value: "switch", label: "Switch" }, ...(remotes.length || w.kind === "remote" ? [{ value: "remote" as const, label: "Remote" }] : []), { value: "time", label: "Time" }, { value: "sun", label: "Sunrise / sunset" }, { value: "security", label: "Security" }, { value: "press", label: PRESS_TO_START }]}
            />
            {w.kind === "reading" || w.kind === "switch" ? (
              <>
                <ItemBox
                  label={w.kind === "reading" ? "Reading" : "Switch"}
                  field="when.item"
                  items={w.kind === "reading" ? readings : onOff}
                  value={w.itemId}
                  onChange={(itemId) => {
                    const c = byId.get(itemId);
                    // Motion or a leak counts at once; a number or a door after some minutes.
                    const quick = w.kind === "switch" || c?.kind === "motion" || c?.kind === "binary_sensor" || c?.kind === "alarm";
                    setWhen({ itemId, forMin: quick ? "0" : "5" });
                  }}
                />
                {whenItem ? (
                  <Row>
                    {whenNumber ? (
                      <>
                        <Choice label="Is" value={w.is} options={SIDES} onChange={(v) => setWhen({ is: v as "above" | "below" })} />
                        <NumberBox label={`Value${unit}`} field="when.value" value={w.value} onChange={(value) => setWhen({ value })} />
                      </>
                    ) : (
                      <Choice label="Is" value={w.yes ? "yes" : "no"} options={yesNo(whenItem)} onChange={(v) => setWhen({ yes: v === "yes" })} />
                    )}
                    <NumberBox label="For (min)" field="when.forMin" value={w.forMin} onChange={(forMin) => setWhen({ forMin })} />
                    {w.kind === "reading" ? <Now item={whenItem} /> : null}
                  </Row>
                ) : null}
              </>
            ) : w.kind === "remote" ? (
              <>
                <ItemBox label="Remote" field="when.item" items={remotes} value={w.itemId} onChange={(itemId) => setWhen({ itemId, press: "" })} />
                {whenItem ? (
                  <Row>
                    <Choice label="Button" field="when.press" value={w.press} width={260} options={[...new Set([...pressesOf(whenItem), ...(w.press ? [w.press] : [])])].map((p) => ({ value: p, label: pressWord(p) }))} onChange={(press) => setWhen({ press })} />
                    <Typography variant="body2" color="text.secondary">
                      Last pressed: {parseCapabilityReading(whenItem).value}
                    </Typography>
                  </Row>
                ) : null}
              </>
            ) : w.kind === "security" ? (
              <Row>
                <Choice label="Is" value={w.security} options={SECURITY_CHOICES} onChange={(v) => setWhen({ security: v as SecurityState })} />
              </Row>
            ) : w.kind === "press" ? (
              <Typography variant="body2" color="text.secondary">
                Dashboard → Edit dashboard → Controls panel → Content
              </Typography>
            ) : (
              <>
                {w.kind === "time" ? (
                  <Row>
                    <TimeBox label="Time" field="when.at" value={w.at} onChange={(at) => setWhen({ at })} />
                  </Row>
                ) : (
                  <>
                    <Segmented label="Sunrise or sunset" value={w.event} onChange={(event) => setWhen({ event })} options={[{ value: "sunrise", label: "Sunrise" }, { value: "sunset", label: "Sunset" }]} />
                    {place && !findPlace ? (
                      <Row>
                        <Typography variant="body2">Place: {place.name}</Typography>
                        <Button variant="outlined" size="small" onClick={() => setFindPlace(true)}>
                          Change
                        </Button>
                      </Row>
                    ) : (
                      <Spot field="when.place">
                      <PlaceSearch
                        value={place}
                        search={api.weatherGeocode}
                        onChange={(p) =>
                          p &&
                          void run(async () => {
                            onPlace((await api.setAutomationPlace({ name: p.name, latitude: p.latitude, longitude: p.longitude })).place);
                            setFindPlace(false);
                          }, "Could not save the place")
                        }
                      />
                      </Spot>
                    )}
                  </>
                )}
                <Spot field="when.days">
                <ButtonRow role="group" aria-label="Days">
                  {DAYS.map(([name, n]) => {
                    const on = w.days.includes(n);
                    return (
                      <Button key={n} variant={on ? "contained" : "outlined"} aria-pressed={on} onClick={() => setWhen({ days: on ? w.days.filter((x) => x !== n) : [...w.days, n] })} sx={{ minWidth: 56, px: 1 }}>
                        {name}
                      </Button>
                    );
                  })}
                </ButtonRow>
                </Spot>
              </>
            )}
          </Part>

          <Part title={`${AUTOMATION_PARTS.onlyIf} (optional)`}>
            {d.onlyIf.map((c, n) => {
              const item = byId.get(c.itemId);
              const isNum = c.kind === "reading" && item && automationItemGroup(item.kind) === "number";
              return (
                <Stack key={c.key} spacing={1.5}>
                  <Row>
                    <Choice
                      label="Condition"
                      value={c.kind}
                      options={[{ value: "time", label: "Time" }, { value: "reading", label: "Reading" }, { value: "switch", label: "Switch" }, { value: "security", label: "Security" }]}
                      onChange={(kind) => setCheck(c.key, { kind: kind as DraftCheck["kind"], itemId: "" })}
                    />
                    {c.kind === "security" ? (
                      <Box sx={{ order: 2 }}>
                        <Choice label="Is" value={c.security} options={SECURITY_CHOICES} onChange={(v) => setCheck(c.key, { security: v as SecurityState })} />
                      </Box>
                    ) : null}
                    {c.kind === "time" ? (
                      <Box sx={{ order: 2, display: "flex", gap: 1.5 }}>
                        <TimeBox label="From" field={`onlyIf.${n}.from`} value={c.from} onChange={(from) => setCheck(c.key, { from })} />
                        <TimeBox label="Until" field={`onlyIf.${n}.until`} value={c.until} onChange={(until) => setCheck(c.key, { until })} />
                      </Box>
                    ) : null}
                    <Box sx={{ order: { xs: 1, sm: 3 } }}>
                      <RemoveButton what="Remove this condition" onClick={() => setD({ ...d, onlyIf: d.onlyIf.filter((x) => x.key !== c.key) })} />
                    </Box>
                  </Row>
                  {c.kind !== "time" && c.kind !== "security" ? (
                    <>
                      <ItemBox label={c.kind === "reading" ? "Reading" : "Switch"} field={`onlyIf.${n}.item`} items={c.kind === "reading" ? readings : onOff} value={c.itemId} onChange={(itemId) => setCheck(c.key, { itemId })} />
                      {item ? (
                        <Row>
                          {isNum ? (
                            <>
                              <Choice label="Is" value={c.is} options={SIDES} onChange={(v) => setCheck(c.key, { is: v as "above" | "below" })} />
                              <NumberBox label={`Value${item.unit ? ` (${shownUnit(item)})` : ""}`} field={`onlyIf.${n}.value`} value={c.value} onChange={(value) => setCheck(c.key, { value })} />
                            </>
                          ) : (
                            <Choice label="Is" value={c.yes ? "yes" : "no"} options={yesNo(item)} onChange={(v) => setCheck(c.key, { yes: v === "yes" })} />
                          )}
                          {c.kind === "reading" ? <Now item={item} /> : null}
                        </Row>
                      ) : null}
                    </>
                  ) : null}
                </Stack>
              );
            })}
            <ButtonRow>
              <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setD({ ...d, onlyIf: [...d.onlyIf, newCheck()] })}>
                Add a condition
              </Button>
            </ButtonRow>
          </Part>

          <Part title={AUTOMATION_PARTS.then}>
            {d.then.map((a, n) => {
              const remove = <RemoveButton what={a.notify ? "Remove this message" : "Remove this device"} onClick={() => { setTried(null); setD({ ...d, then: d.then.filter((x) => x.key !== a.key) }); }} />;
              if (a.notify) {
                return (
                  <Stack key={a.key} spacing={1.5}>
                    <Box sx={{ display: "flex", gap: 1.5, alignItems: "center" }}>
                      <TextField size="small" label="Message" value={a.text} onChange={(e) => setAction(a.key, { text: e.target.value })} error={Boolean(problemOf(`then.${n}.text`))} helperText={problemOf(`then.${n}.text`)} data-field={`then.${n}.text`} slotProps={{ htmlInput: { maxLength: 200 } }} sx={{ flex: 1, maxWidth: 460 }} />
                      {remove}
                    </Box>
                    <Autocomplete
                      multiple
                      size="small"
                      options={people.map((p) => p.id)}
                      value={a.to}
                      onChange={(_e, to) => setAction(a.key, { to })}
                      getOptionLabel={(id) => people.find((p) => p.id === id)?.name ?? "Someone removed"}
                      renderInput={(p) => <TextField {...p} label="To" placeholder={a.to.length ? "" : "Everyone"} InputLabelProps={{ ...p.InputLabelProps, shrink: true }} />}
                      noOptionsText="Nobody else"
                      sx={{ width: "100%", maxWidth: 460 }}
                    />
                    <Choice
                      label="Picture"
                      value={a.picture || "none"}
                      width={460}
                      options={[{ value: "none", label: "None" }, ...cameras.map((c) => ({ value: c.id, label: c.name }))]}
                      onChange={(v) => setAction(a.key, { picture: v === "none" ? "" : v })}
                    />
                    {a.hasButton ? (
                      <TellItem
                        a={a}
                        label="Button"
                        field={`then.${n}.button`}
                        items={tellable}
                        byId={byId}
                        setAction={setAction}
                        remove={<RemoveButton what="Remove the button" onClick={() => setAction(a.key, { hasButton: false, itemId: "", do: "", value: "", cover: "" })} />}
                      />
                    ) : (
                      <ButtonRow>
                        <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setAction(a.key, { hasButton: true })}>
                          Add a button
                        </Button>
                      </ButtonRow>
                    )}
                  </Stack>
                );
              }
              return (
                <TellItem
                  key={a.key}
                  a={a}
                  label="Device"
                  field={`then.${n}`}
                  items={tellable.filter((c) => c.id === a.itemId || !d.then.some((x) => !x.notify && x.itemId === c.id))}
                  byId={byId}
                  setAction={setAction}
                  remove={remove}
                />
              );
            })}
            <Spot field="then">
              <ButtonRow>
                <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setD({ ...d, then: [...d.then, newAction()] })}>
                  Control a device
                </Button>
                <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setD({ ...d, then: [...d.then, newAction(true)] })}>
                  Send a message
                </Button>
              </ButtonRow>
            </Spot>
          </Part>

          {undo ? (
            <Part title={AUTOMATION_PARTS.after}>
              <Row>
                <Choice
                  label={AUTOMATION_PARTS.after}
                  field="after.type"
                  value={d.after.type}
                  width={260}
                  options={[
                    { value: "stay", label: "Nothing" },
                    { value: "after", label: `${undo} after a time` },
                    { value: "at", label: `${undo} at` },
                    ...(whenItem && (w.kind === "reading" || w.kind === "switch" || w.kind === "remote") ? [{ value: "back", label: `${undo} ${backLabel}` }] : []),
                  ]}
                  onChange={(v) => setAfter({ type: v as DraftAfter["type"], ...(v === "back" && d.after.value === "" ? { value: w.value } : {}) })}
                />
                {d.after.type === "after" ? <NumberBox label="After (min)" field="after.min" value={d.after.min} onChange={(min) => setAfter({ min })} /> : null}
                {d.after.type === "at" ? <TimeBox label="At" field="after.at" value={d.after.at} onChange={(at) => setAfter({ at })} /> : null}
                {d.after.type === "back" && w.kind !== "remote" ? (
                  <>
                    {whenNumber ? <NumberBox label={`Value${unit}`} field="after.value" value={d.after.value} onChange={(value) => setAfter({ value })} /> : null}
                    <NumberBox label="For (min)" field="after.forMin" value={d.after.forMin} onChange={(forMin) => setAfter({ forMin })} />
                  </>
                ) : null}
              </Row>
            </Part>
          ) : null}

          <PanelTile sx={{ p: 2, height: "auto", flex: "none" }}>
            <Typography variant="body1" color={missing ? "text.secondary" : "text.primary"} aria-live="polite">
              {missing ?? (made.definition ? describeAutomation(made.definition, words, { people, cameras }).sentence : "")}
            </Typography>
          </PanelTile>
          {tried ? (
            <Alert severity={tried.some((t) => t.problem) ? "warning" : "success"}>
              {tried.map((t, n) => (
                <div key={n}>
                  {t.text}: {t.problem ?? "done"}
                </div>
              ))}
            </Alert>
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
        </Problems.Provider>
      </DialogContent>
      <DialogActions sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
        <Box sx={{ flex: 1, display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          <ButtonRow>
            <Button variant="outlined" startIcon={<PlayArrowRoundedIcon />} disabled={busy} onClick={() => void tryNow()}>
              Try now
            </Button>
            {onDelete ? (
              <Button variant="outlined" color="error" disabled={busy} onClick={onDelete}>
                Delete
              </Button>
            ) : null}
          </ButtonRow>
          <ButtonRow sx={{ ml: "auto" }}>
            <Button variant="outlined" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="contained" disabled={busy} onClick={() => void save()}>
              Save
            </Button>
          </ButtonRow>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
