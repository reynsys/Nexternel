/** A backup's Matter devices put back: the Matter Server is stopped, its files replaced, and started again. */
import type { MatterBackup } from "../backup/types.js";
import { removeServiceContainer } from "../system/optional-services.js";
import { pauseMatter, startMatter } from "./service.js";
import { restoreMatter } from "./store.js";

export async function restoreMatterHome(b: MatterBackup): Promise<number> {
  pauseMatter();
  await removeServiceContainer("matter");
  const kept = await restoreMatter(b);
  // Started in the background: on a new computer the Matter Server is downloaded first.
  void startMatter().catch((err) => console.error("Matter devices not started after the restore", err));
  return kept;
}
