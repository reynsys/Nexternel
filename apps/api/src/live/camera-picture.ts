import { go2rtcFrame } from "../cameras/go2rtc.js";
import { getCameraPlay } from "../cameras/service.js";

/** A camera's picture now, for a message (none when the camera is gone, off or does not answer). */
export async function cameraPicture(cameraId: string): Promise<Buffer | null> {
  const play = await getCameraPlay(cameraId).catch(() => null);
  return play?.enabled ? go2rtcFrame(play.streamId) : null;
}
