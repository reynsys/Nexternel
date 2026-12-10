<p align="center">
  <img src="docs/images/nexternel-icon.png" width="96" alt="Nexternel icon">
</p>

<h1 align="center">Nexternel</h1>

<p align="center">
  <strong>The self-hosted smart home system that runs on your own server.</strong><br>
  Free and open source. No cloud, no account.
</p>

<p align="center">
  <a href="https://www.nexternel.com">Website</a> ·
  <a href="https://www.nexternel.com/guide">Guide</a> ·
  <a href="https://www.nexternel.com/android/">Android</a> ·
  <a href="CHANGELOG.md">What's new</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-top-dark.webp">
  <img src="docs/images/dashboard-top-light.webp" alt="A Nexternel dashboard: lights, heating, blinds and sockets, and the home's power and solar use">
</picture>

Nexternel puts your lights, switches, sensors, cameras, heating and energy use on dashboards you
design yourself. Control everything from a computer, a wall tablet or your phone. It runs on a
Raspberry Pi or any small computer on your network, works without the internet, and your data stays
with you.

## What it does

- **Dashboards your way:** readings, switches, charts, gauges, cameras, weather, clock and calendar.
  The layout fits a computer, a phone or a wall tablet.
- **Your devices:** [Zherodius](https://zherodius.com) boards, Shelly switches, cameras and doorbells,
  and Octopus Energy readings. Nexternel finds devices on your network.
- **History kept:** every reading is stored, so charts show the last hour, day or week.
- **Moves with you:** an encrypted backup every day. Restore it on a new computer and every device,
  dashboard and account comes back.
- **Your look:** light or dark, your own colours, and a name and icon for every panel.
- **Safe sign-in:** accounts for everyone who uses it, with a second check by Authenticator app from
  outside your network.
- **Extensions:** add more to Nexternel from the official list in Settings, free, with one press.
- **Automations:** when a reading, a door, a switch or the time changes, Nexternel switches what you
  choose, and shows every run. No internet needed.

## Install

Nexternel runs on a machine that stays on, on the same network as your devices: a Raspberry Pi, or a
mini PC, old laptop or server with Debian, Ubuntu or Raspberry Pi OS. It does not install on Windows,
macOS, or other Linux distributions. On a mini PC, laptop or server, run:

```bash
curl -fsSL https://www.nexternel.com/install.sh | bash
```

Then open the address it shows (`http://nexternel.local`, or for example `http://192.168.1.20`) and
choose **Start fresh** or **Restore from a backup**.

On a Raspberry Pi 4 or 5 there is a ready image instead, with no command to type: download
[nexternel-pi.img.xz](https://github.com/reynsys/Nexternel/releases/download/pi-image/nexternel-pi.img.xz), write it to a microSD card with Raspberry Pi Imager (Use custom), put the card in the Pi, plug in the
network cable and power, wait 10 minutes and open `http://nexternel.local`. The image is not renewed with every version: after the
first setup, install the newest one in **Settings → System → Overview**.

The full steps cover what you need, giving the computer a fixed address, moving to a new computer,
updating, and backups: **[INSTALL.md](INSTALL.md)**.

## Update

```bash
cd ~/nexternel && ./scripts/update.sh
```

Your settings, backups and devices stay as they are. If an update fails, the previous version is put
back.

## Nexternel for Android

Your dashboards full screen, with their own icon, and you stay signed in. Download it from
**[www.nexternel.com/android](https://www.nexternel.com/android/)**.

## Built with

ESPHome, Eclipse Mosquitto (MQTT), PostgreSQL, InfluxDB, go2rtc, React and Fastify, all running in
Docker. See [THIRD_PARTY.md](THIRD_PARTY.md).

## Licence

Nexternel is free software under the **GNU General Public License v3.0**. See [LICENSE](LICENSE) and
[COPYRIGHT.md](COPYRIGHT.md). Copyright © 2026 Rey Osman.

Found a security problem? Please read [SECURITY.md](SECURITY.md) before reporting it.

Made by [Reynsys](https://www.reynsys.com) · [Zherodius](https://zherodius.com)
