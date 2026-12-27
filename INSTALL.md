# Installing Nexternel

## Raspberry Pi: the ready image

The easiest way on a Raspberry Pi 4 or 5 (2 GB of memory or more). No command to type, no screen or
keyboard needed.

You need the Pi with its own power supply, a microSD card of 32 GB or more, a network cable to your
router, and a computer with a card reader.

1. Download [nexternel-pi.img.xz](https://github.com/reynsys/Nexternel/releases/download/pi-image/nexternel-pi.img.xz)
   (1.7 GB).
2. Install [Raspberry Pi Imager](https://www.raspberrypi.com/software/). Choose your Pi, then
   **Use custom** and the image file, then your microSD card. Skip the extra settings. Press **Write**.
3. Put the card in the Pi. Plug in the network cable, then the power.
4. Wait 10 minutes, then open `http://nexternel.local` and choose **Start fresh** or
   **Restore from a backup**.
5. The image is not renewed with every version. Go to **Settings → System → Overview** and press
   **Install update** if it is there (about 7 minutes on a Pi).

Each Pi makes its own passwords at its first start. If another Nexternel already uses the name on your network, it shows the name
it got instead, for example `http://nexternel-2.local`.

The rest of this page is for installing on a mini PC, laptop or server with Debian, Ubuntu or
Raspberry Pi OS. Nexternel does not install on Windows, macOS, or other Linux distributions.

## What you need

- A small computer that stays on: a mini PC, an old laptop or a Raspberry Pi 4 or 5.
  - 64-bit system
  - 2 GB of memory or more (4 GB is comfortable)
  - 16 GB of free disk space or more (sensor history grows over time)
- **Ubuntu** (22.04 or newer), **Debian** (12 or newer) or **Raspberry Pi OS 64-bit**.
  Nexternel is tested on Ubuntu; the others use the same installer but are tested less.
- A connection to your network. A network cable is best; Wi-Fi works, but can make pages feel
  slow at times.
- A normal user account on it that can use `sudo`. Don't install as `root`.

## 1. Install

Open a terminal on the machine (or connect to it with SSH) and run:

```bash
curl -fsSL https://www.nexternel.com/install.sh | bash
```

The installer:

1. checks the machine is suitable
2. installs Docker if it isn't there yet (it asks for your password only then)
3. downloads Nexternel into `~/nexternel`
4. creates every service password itself (you never need to type or remember them)
5. detects the machine's network address and time zone
6. starts everything and shows the address to open, and a setup code (the setup asks for it only when
   it is opened from the internet)

The first start takes a few minutes while the services are built. When it's done you will see
something like:

```
  Nexternel is running. Open it in a browser on any device on the same network:

    +--------------------------+
    |  http://nexternel.local  |
    +--------------------------+
    If that one does not open, use this one instead:
    +--------------------------+
    |  http://192.168.1.20     |
    +--------------------------+
```

`nexternel.local` works on phones, tablets and computers on the same network. If a device
can't find it, use the number address.

## 2. Start fresh, or restore your home

Open that address on any phone, tablet or computer on the same network. The welcome screen offers:

- **Start fresh:** choose the username and password you'll sign in with. You start with a Home
  dashboard (clock, calendar, devices and server information). Then add the areas of your home under
  **Areas** and your devices under **Devices**.
- **Restore from a backup:** choose a `.nexbackup` file and enter its password. For automatic
  backups, that's the **backup key** from your emergency kit. Nexternel shows what's inside before
  restoring. Afterwards you sign in with the same username and password as before.

## 3. Give the server a fixed address

Your devices find Nexternel by its network address, so it should never change. In your router's
settings, look for **DHCP reservation**, **address reservation** or **static lease**, and reserve
the address the installer showed for this machine. Every router names this a little differently;
search for your router's model and "DHCP reservation" if you can't find it.

## Moving to a new server

1. On the old server, open **Settings → Backup & Restore** and press **Back up now**, or use the
   latest automatic backup. Download it.
2. Switch the old server off.
3. In your router, give the new machine the **old server's address**. Your ESP32 boards and Shelly
   switches have that address stored in them, so they reconnect by themselves, with nothing to
   update. If the address has to change, each device needs updating once afterwards.
4. Install Nexternel on the new machine (step 1) and choose **Restore from a backup**.

## New versions

Nexternel looks for a new version every night. When there is one, go to
**Settings → System → Overview** and press **Install update**. The progress shows there.

Nexternel saves a copy of your settings, downloads the new version and starts it. Your settings,
backups and device files are never replaced. If the new version does not start, the previous one is
put back.

If Nexternel itself does not open, the same update can be started in a terminal on the server:

```bash
cd ~/nexternel && ./scripts/update.sh
```

## Backups

Nexternel makes an encrypted backup every day (03:00 by default) and keeps the last 7 in
`~/nexternel/backups`. Change this under **Settings → Backup & Restore**.

- **Download the emergency kit** from that page once and keep it away from the server: in a
  password manager, on a USB stick, or printed. It holds the key that opens the automatic backups.
  Without it, they can't be restored.
- **Copy backups off the server now and then** (to another computer, a USB stick or a NAS), so a
  broken disk can't take them too.

## Network ports

| Port | Used by | Open to |
|------|---------|---------|
| 80, 8080 | Nexternel in your browser | your network |
| 443 | Secure address (https), when one is set up | your network |
| 5353 (UDP) | Announces the name nexternel.local | your network |
| 1883 | MQTT: devices send readings here (with a password) | your network |
| 6052 | ESPHome, only when opened from Nexternel | your network |
| 5013 | GPS trackers, only with the GPS Tracker extension | your network |
| 4000 | Nexternel's server (API) | this machine only |
| 1984 | Camera streams (go2rtc) | this machine only |
| 5432, 8086 | Database and sensor history | this machine only |

**On a rented server** all ports marked "your network" are open to the whole internet, and Ubuntu's
firewall (ufw) does not close them, because Docker goes around it. Close them in the firewall of the
company you rent from. The first setup asks for the setup code that the installer shows at the end.
Without https, what you type travels unprotected.

Don't open any of these on your router to the internet. To reach Nexternel from outside, use a
VPN such as WireGuard or Tailscale.

## When something is wrong

- **Settings → System** shows the state of every service. **Diagnostic report** there gives a text
  you can copy into a message when asking for help.
- In a terminal, `cd ~/nexternel && docker compose ps` lists the services and whether they're running.
- `docker compose logs --tail 100 api` shows the latest messages from Nexternel's server.

## Removing Nexternel

To stop it and delete everything, **including all your data and backups**:

```bash
cd ~/nexternel && docker compose down -v && cd ~ && rm -rf ~/nexternel
```

Copy anything you want to keep, such as backups, out of `~/nexternel/backups` first.
