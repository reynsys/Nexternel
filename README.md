<p align="center">
  <img src="docs/images/nexternel-icon.png" width="96" alt="Nexternel icon">
</p>

<h1 align="center">Nexternel</h1>

<p align="center">
  <strong>The smart home system that runs on your own server.</strong><br>
  Free and open source. Works without the internet. Your data stays with you.
</p>

<p align="center">
  <a href="https://www.nexternel.com">Website</a> ·
  <a href="https://www.nexternel.com/guide">Guide</a> ·
  <a href="https://www.nexternel.com/android/">Android</a> ·
  <a href="CHANGELOG.md">What's new</a>
</p>

<img src="docs/images/github-home.webp" alt="A Nexternel dashboard: lights, blinds, a fan and sockets, and the home's power and solar use">

Nexternel puts your lights, switches, sensors, cameras, heating and energy use on dashboards you
design yourself. You use it from a computer, a wall tablet or a phone.

<p>
  <img src="docs/images/github-living-room.webp" width="49%" alt="The Living Room dashboard: light colour, blinds, heating, radio and switches">
  <img src="docs/images/github-floor-plan.webp" width="49%" alt="The floor plan in 3D, with lights and temperatures in each area">
</p>

## What it does

- **Dashboards:** readings, switches, charts, gauges, cameras, weather, calendar, lists, radio and a
  floor plan. The layout fits a computer, a phone or a wall tablet.
- **Devices:** [Zherodius](https://zherodius.com) and ESPHome boards, Shelly switches, MQTT devices,
  cameras and doorbells, and Octopus Energy readings. Also Matter devices over Wi-Fi and Zigbee
  devices, both not yet tested with real devices.
- **Automations:** when a reading, a door, a switch or the time changes, Nexternel switches what you
  choose or sends a message. Every run is shown.
- **History:** readings are stored, for charts of the last hour, day or week.
- **Energy:** electricity, gas and solar, with their cost.
- **Look:** light or dark, your own colours, and different styles for panels and switches.
- **Sign-in:** an account for each person, kept on your own server.
- **Backups:** an encrypted backup every day. Restore it on a new computer and your devices,
  dashboards and accounts come back.
- **Extensions:** AI assistant, bin collection, GPS trackers and Nest heating. All four are free.

## Install

Nexternel needs a computer that stays on, on the same network as your devices.

**Raspberry Pi 4 or 5.** No command to type:

1. Download the ready image,
   [nexternel-pi.img.xz](https://github.com/reynsys/Nexternel/releases/download/pi-image/nexternel-pi.img.xz)
   (1.7 GB).
2. Write it to a microSD card with [Raspberry Pi Imager](https://www.raspberrypi.com/software/)
   (**Use custom**).
3. Put the card in the Pi and plug in the network cable, then the power.
4. Wait 10 minutes, then open `http://nexternel.local`.

**Mini PC, old laptop or server** with Debian, Ubuntu or Raspberry Pi OS. Run this command, then open
the address it shows:

```bash
curl -fsSL https://www.nexternel.com/install.sh | bash
```

Nexternel does not install on Windows, macOS or other Linux distributions.

All the steps, and what you need: **[INSTALL.md](INSTALL.md)**.

## New versions of Nexternel

Nexternel looks for a new version every night. When there is one, open Nexternel, go to
**Settings → System → Overview** and press **Install update**. Your settings, devices and backups stay
as they are. If the new version does not start, the previous one is put back.

## Nexternel for Android

Your dashboards full screen, with their own icon. Android 10 or newer:
**[www.nexternel.com/android](https://www.nexternel.com/android/)**.

## What is inside

Nexternel's own screens are made with React, and its server with Fastify. The other programs it
installs run in Docker: Mosquitto (messages from devices), PostgreSQL (settings), InfluxDB (history),
go2rtc (cameras), ESPHome (firmware for ESPHome boards) and Caddy (web addresses). Matter, Zigbee and
GPS programs are added only when you use them.

The full list, with licences: [THIRD_PARTY.md](THIRD_PARTY.md).

## Help

- A question or a fault: [open an issue](https://github.com/reynsys/Nexternel/issues) or write to
  support@nexternel.com.
- A security problem: please read [SECURITY.md](SECURITY.md) first.

## Licence

Nexternel is free software under the **GNU General Public License v3.0**. See [LICENSE](LICENSE) and
[COPYRIGHT.md](COPYRIGHT.md). Copyright © 2026 Rey Osman.

Made by [Reynsys](https://www.reynsys.com) · [Zherodius](https://zherodius.com)
