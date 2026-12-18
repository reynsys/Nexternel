import * as React from "react";
import { alpha } from "@mui/material/styles";
import type { UiLook } from "../types";
import register3d from "./look-3d.js";
import registerHud from "./look-hud.js";

/**
 * The 3D and HUD Looks, built in and free for every home (Rey 18/12/2026; they were paid packs).
 * Their files keep the same form as a Look an extension brings (a function given a LookHost), so
 * they are run once here and their Looks join Standard and Glass.
 */
export function freeLooks(): UiLook[] {
  const out: UiLook[] = [];
  const host = { apiVersion: 1 as const, React, alpha, registerLook: (look: UiLook) => (out.push(look), true) };
  register3d(host);
  registerHud(host);
  return out;
}
