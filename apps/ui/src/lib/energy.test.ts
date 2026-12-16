import assert from "node:assert/strict";
import test from "node:test";
import { currencyOf } from "@nexternel/domain";
import { axisMoney, barLabels, energyPanelTitle, energyToday, ordinal, periodTitle, previousTitle, readEnergyPanel, restLook, usedText, wattsText } from "./energy.ts";

const now = new Date(2026, 11, 16, 17, 0);

test("what a panel shows, and its title", () => {
  assert.deepEqual(readEnergyPanel(undefined), { show: "use", period: "day" });
  assert.equal(energyPanelTitle(readEnergyPanel({ energyShow: "live" })), "Live power");
  assert.equal(energyPanelTitle(readEnergyPanel({ energyShow: "devices", energyPeriod: "month" })), "Devices this month");
  assert.equal(energyPanelTitle(readEnergyPanel({ energyShow: "nonsense", energyPeriod: "hour" })), "Energy");
});

test("the name of a period", () => {
  assert.equal(periodTitle("day", "2026-12-16", now), "Today");
  assert.equal(periodTitle("day", "2026-12-15", now), "Yesterday");
  assert.equal(periodTitle("day", "2025-12-15", now), "15 December 2025");
  assert.equal(periodTitle("week", "2026-12-14", now), "This week");
  assert.equal(periodTitle("week", "2026-12-07", now), "7 – 13 December");
  assert.equal(periodTitle("week", "2026-11-30", now), "30 November – 6 December");
  assert.equal(periodTitle("month", "2026-12-01", now), "December");
  assert.equal(periodTitle("year", "2026-01-01", now), "2026");
});

test("what it is compared with", () => {
  const at = (until: string) => ({ until });
  assert.equal(previousTitle({ period: "day", start: "2026-12-16", before: "2026-12-15", previous: at("2026-12-15T17:00") }, now), "Yesterday by 17:00");
  assert.equal(previousTitle({ period: "month", start: "2026-12-01", before: "2026-11-01", previous: at("2026-11-16T17:00") }, now), "November by the 16th");
  assert.equal(previousTitle({ period: "month", start: "2026-11-01", before: "2026-10-01", previous: { until: null } }, now), "October");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "31st"]);
});

test("numbers", () => {
  assert.equal(usedText(0.04, "kWh"), "0.04 kWh");
  assert.equal(usedText(6.28, "kWh"), "6.3 kWh");
  assert.equal(usedText(186, "L"), "186 L");
  assert.equal(wattsText(1430), "1,430 W");
  assert.equal(wattsText(10400), "10.4 kW");
  assert.equal(axisMoney(0.5, currencyOf("GBP"))(0.1), "10p");
  assert.equal(axisMoney(8, currencyOf("GBP"))(4), "£4");
  assert.equal(axisMoney(8, currencyOf("SEK"))(4), "4 kr");
});

test("bars", () => {
  const month = barLabels({ period: "month", start: "2026-12-01", bars: Array(31).fill(0) });
  assert.equal(month.short[30], "31");
  assert.equal(month.long[0], "Tuesday 1 December");
  assert.equal(barLabels({ period: "day", start: "2026-12-16", bars: Array(24).fill(0) }).long[23], "23:00 – 00:00");
});

test("everything else, as its owner made it look", () => {
  assert.equal(restLook(null).name, "Everything else");
  assert.deepEqual(restLook({ name: "House", colour: "#00a888" }), { name: "House", icon: "power", colour: "#00a888" });
});

test("the ring: today's kWh by source", () => {
  const t = (kind: string, used: number, unit = "kWh") => ({ id: kind, kind, name: kind, unit, used, recent: false, why: null }) as never;
  const home = energyToday({ today: [t("electricity", 17.3), t("gas", 33.5), t("water", 142, "L")], sentToday: 0 });
  assert.deepEqual(home.parts.map((p) => p.kind), ["electricity", "gas"]);
  assert.equal(Math.round(home.total * 10) / 10, 50.8);
  assert.deepEqual(energyToday({ today: [t("solar", 9), t("electricity", 1)], sentToday: 4 }).parts.map((p) => p.used), [5, 1]);
  assert.equal(energyToday({ today: [t("solar", 1)], sentToday: 4 }).total, 0);
});
