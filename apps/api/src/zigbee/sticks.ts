/**
 * The Zigbee USB sticks plugged into this computer, from what each says about itself over USB (read in /sys; the
 * stick itself is not touched). Only sticks known by name are listed: a board or cable that merely looks like a
 * serial port is never offered, because talking Zigbee to it would disturb it.
 * The list follows the one in zigbee-herdsman (Zigbee2MQTT's own), so what is listed here also works there.
 */
import fs from "node:fs";
import path from "node:path";

/** What a USB device says about itself. */
export type UsbDevice = { vendorId: string; productId: string; maker: string; product: string; serial: string };
export type Adapter = "zstack" | "ember" | "deconz" | "zboss";
/** `id`: its serial number, or its vendor and product number when it has none. */
export type Stick = { id: string; name: string; adapter: Adapter; baud: number; flow: boolean };

type Known = { usb: string; maker?: string; says: RegExp; adapter: Adapter; baud?: number; flow?: boolean };
const KNOWN: Known[] = [
  { usb: "1cf1:0030", says: /conbee/i, adapter: "deconz" },
  { usb: "0403:6015", says: /conbee/i, adapter: "deconz" },
  { usb: "10c4:ea60", maker: "nabu casa", says: /skyconnect|zbt-1/i, adapter: "ember", flow: true },
  { usb: "303a:4001", maker: "nabu casa", says: /zbt-2/i, adapter: "ember", baud: 460800, flow: true },
  { usb: "303a:831a", maker: "nabu casa", says: /zbt-2/i, adapter: "ember", baud: 460800, flow: true },
  { usb: "10c4:ea60", maker: "smlight", says: /slzb-0[67]p/i, adapter: "zstack" },
  { usb: "10c4:ea60", maker: "smlight", says: /slzb-06m/i, adapter: "ember" },
  { usb: "10c4:ea60", maker: "smlight", says: /slzb-07/i, adapter: "ember", flow: true },
  { usb: "1a86:55d4", maker: "itead", says: /sonoff.*plus/i, adapter: "ember" },
  { usb: "10c4:ea60", maker: "itead", says: /sonoff.*plus v2/i, adapter: "ember" },
  { usb: "10c4:ea60", says: /sonoff.*cc2674p10/i, adapter: "zstack" },
  { usb: "303a:4001", says: /sonoff.*cc2674p10/i, adapter: "zstack" },
  { usb: "10c4:ea60", maker: "sonoff", says: /sonoff.*(max|mg24|mg21)/i, adapter: "ember" },
  { usb: "10c4:ea60", says: /sonoff.*zigbee.*plus/i, adapter: "zstack" },
  { usb: "0403:6015", says: /electrolama/i, adapter: "zstack" },
  { usb: "10c4:ea60", says: /slae\.sh cc2652/i, adapter: "zstack" },
  { usb: "0451:16c8", says: /cc2538/i, adapter: "zstack" },
  { usb: "0451:16a8", says: /cc2531/i, adapter: "zstack" },
  { usb: "0451:bef3", says: /texas instruments/i, adapter: "zstack" },
  { usb: "10c4:ea60", says: /tubeszb/i, adapter: "zstack" },
  { usb: "1a86:7523", says: /tubeszb|zigstar/i, adapter: "zstack" },
  { usb: "2fe3:0100", says: /zephyr/i, adapter: "zboss" },
];

export function stickOf(d: UsbDevice): Stick | null {
  const usb = `${d.vendorId}:${d.productId}`.toLowerCase();
  const all = `${d.maker} ${d.product}`.replace(/_/g, " ");
  const k = KNOWN.find((x) => x.usb === usb && (!x.maker || d.maker.toLowerCase() === x.maker) && x.says.test(all));
  if (!k) return null;
  const name = d.product.replace(/_/g, " ").trim();
  return { id: d.serial || usb, name, adapter: k.adapter, baud: k.baud ?? 115200, flow: k.flow === true };
}

const read = (dir: string, file: string) => {
  try {
    return fs.readFileSync(path.join(dir, file), "utf8").trim();
  } catch {
    return "";
  }
};

/** The sticks plugged in now. */
export function sticksHere(root = "/sys/class/tty"): Stick[] {
  const out = new Map<string, Stick>();
  let ports: string[] = [];
  try {
    ports = fs.readdirSync(root).filter((n) => /^tty(USB|ACM)\d+$/.test(n));
  } catch {
    return [];
  }
  for (const port of ports.sort()) {
    try {
      let dir = fs.realpathSync(path.join(root, port));
      while (dir !== "/" && !fs.existsSync(path.join(dir, "idVendor"))) dir = path.dirname(dir);
      if (dir === "/") continue;
      const s = stickOf({ vendorId: read(dir, "idVendor"), productId: read(dir, "idProduct"), maker: read(dir, "manufacturer"), product: read(dir, "product"), serial: read(dir, "serial") });
      if (s) out.set(s.id, s);
    } catch {
      /* unplugged while looking */
    }
  }
  return [...out.values()];
}
