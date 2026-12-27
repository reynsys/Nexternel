# Third-party software

Nexternel stands on the work of many open-source projects. Each keeps its own license.

## Services (run as Docker containers from their official images)

| Component | What it does in Nexternel | License |
|-----------|---------------------------|---------|
| [ESPHome](https://esphome.io) | Builds and updates firmware for ESP32 devices | MIT and GPL-3.0 (see project) |
| [Eclipse Mosquitto](https://mosquitto.org) | MQTT broker that devices send readings to | EPL-2.0 / EDL-1.0 |
| [PostgreSQL](https://www.postgresql.org) | Stores devices, areas, dashboards and accounts | PostgreSQL License |
| [InfluxDB 2](https://www.influxdata.com) | Stores sensor history for charts | MIT |
| [go2rtc](https://github.com/AlexxIT/go2rtc) | Plays camera streams in the browser | MIT |
| [Matter Server](https://github.com/matter-js/matterjs-server) | Talks to Matter devices; downloaded with the first one | Apache-2.0 |
| [Zigbee2MQTT](https://github.com/Koenkk/zigbee2mqtt) | Talks to Zigbee devices; downloaded with the first one | GPL-3.0 |
| [Caddy](https://caddyserver.com) | Opens Nexternel's addresses, and the secure one | Apache-2.0 |
| [Traccar](https://www.traccar.org) | Receives what GPS trackers send; downloaded with the GPS Tracker extension | Apache-2.0 |
| [Node.js](https://nodejs.org) | Runs Nexternel's server | MIT |
| [nginx](https://nginx.org) | Serves Nexternel's web app | BSD-2-Clause |

The exact versions are pinned in `docker-compose.yml` and the `Dockerfile`s.

Nexternel's own ready-made parts (`ghcr.io/reynsys/nexternel`) are built from this repository. They contain
Node.js or nginx on [Alpine Linux](https://alpinelinux.org) (several licenses, listed per package there), and the
server part also contains Mosquitto's password tool, the [InfluxDB command line](https://github.com/influxdata/influx-cli)
(MIT) and the [Docker command line](https://github.com/docker/cli) (Apache-2.0).

## Libraries (built into Nexternel)

| Library | Used for | License | Copyright |
|---------|----------|---------|-----------|
| [React](https://react.dev) | Screens | MIT | Meta Platforms, Inc. and affiliates |
| [React Router](https://reactrouter.com) | Screens | MIT | 2015-2019 React Training LLC; 2020-2021 Remix Software Inc.; 2022-2023 Shopify Inc. |
| [MUI (Material UI)](https://mui.com) and Material Icons | Buttons, forms and icons | MIT (icons: Apache-2.0) | 2014 Call-Em-All |
| [Emotion](https://emotion.sh) | Styles | MIT | Emotion team and other contributors |
| [Apache ECharts](https://echarts.apache.org) | Charts and gauges | Apache-2.0 | The Apache Software Foundation |
| [echarts-for-react](https://github.com/hustcc/echarts-for-react) | Charts and gauges | MIT | 2018 AntV team |
| [react-grid-layout](https://github.com/react-grid-layout/react-grid-layout) | Moving and sizing panels | MIT | 2016 Samuel Reed |
| [three.js](https://threejs.org) | The floor plan in 3D | MIT | 2010-2026 three.js authors |
| [Leaflet](https://leafletjs.com) | Maps | BSD-2-Clause | 2010-2023 Volodymyr Agafonkin; 2010-2011 CloudMade |
| [flag-icons](https://github.com/lipis/flag-icons) | Country flags in the Radio panel | MIT | 2013 Panayiotis Lipiridis |
| [hls.js](https://github.com/video-dev/hls.js) | Playing streams | Apache-2.0 | 2017 Dailymotion |
| [Zustand](https://github.com/pmndrs/zustand) | Screens | MIT | 2019 Paul Henschel |
| [Zod](https://zod.dev) | Checking data | MIT | 2025 Colin McDonnell |
| [Fastify](https://fastify.dev) | Server | MIT | 2016-present The Fastify team |
| [MQTT.js](https://github.com/mqttjs/MQTT.js) | Messages from devices | MIT | 2015-2016 MQTT.js contributors; 2011-2014 Adam Rudd |
| [node-postgres](https://node-postgres.com) | Database | MIT | 2010-2021 Brian Carlson |
| [influxdb-client-js](https://github.com/influxdata/influxdb-client-js) | Sensor history | MIT | 2019 InfluxData |
| [ws](https://github.com/websockets/ws) | Live values | MIT | 2011 Einar Otto Stangvik; 2013 Arnout Kazemier and contributors |
| [jose](https://github.com/panva/jose) | Sign-in | MIT | 2018 Filip Skokan |
| [bcrypt.js](https://github.com/dcodeIO/bcrypt.js) | Passwords | MIT and BSD-3-Clause (see project) | 2012 Nevins Bartolomeo, Shane Girish; 2014 Daniel Wirtz |
| [noble-curves](https://github.com/paulmillr/noble-curves) | Pairing with Zherodius boards | MIT | 2022 Paul Miller |
| [node-qrcode](https://github.com/soldair/node-qrcode) | QR codes | MIT | 2012 Ryan Day |
| [JSZip](https://stuk.github.io/jszip/) | Backups and extensions | MIT or GPL-3.0 | 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso |
| [ical.js](https://github.com/kewisch/ical.js) | Calendar files, in the Bin collection extension | MPL-2.0 | Philipp Kewisch and contributors |

The full list, with versions, is in each `package.json` and in `package-lock.json`.

## Data

- **Maps:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- **Radio stations:** the free list of [Radio Browser](https://www.radio-browser.info).
- **Common passwords that are refused:** from [SecLists](https://github.com/danielmiessler/SecLists),
  MIT, © 2018 Daniel Miessler.

## Fonts (built into Nexternel)

All under the [SIL Open Font License 1.1](https://openfontlicense.org).

| Font | Copyright |
|------|-----------|
| Aldrich | 2011 Matthew Desmond |
| Atkinson Hyperlegible | 2020 Braille Institute of America, Inc. |
| Audiowide | 2012 Brian J. Bonislawsky DBA Astigmatic (AOETI) |
| Electrolize | 2011 Cyreal |
| Exo 2 | 2013 The Exo 2 Project Authors |
| IBM Plex Sans | 2019 IBM Corp. |
| Inter | 2016 The Inter Project Authors |
| JetBrains Mono | 2020 The JetBrains Mono Project Authors |
| Lexend | 2019 The Lexend Project Authors |
| Manrope | 2019 The Manrope Project Authors |
| Michroma | 2011 The Michroma Project Authors |
| Nunito | 2014 The Nunito Project Authors |
| Orbitron | 2018 The Orbitron Project Authors |
| Poppins | 2020 The Poppins Project Authors |
| Rajdhani | 2014 Indian Type Foundry |
| Roboto | 2011 The Roboto Project Authors |
| Space Grotesk | 2020 The Space Grotesk Project Authors |

## License texts

### MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### BSD 2-Clause License (Leaflet)

All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

The Apache License 2.0 is at <https://www.apache.org/licenses/LICENSE-2.0>, the Mozilla Public License
2.0 at <https://www.mozilla.org/MPL/2.0/> and the GNU General Public License in [LICENSE](LICENSE).
