# Changelog

Versions are numbered **V{generation}.{major update}.{fix}**: the middle number goes up with each major update that brings new features, the last with each fix, starting at 1. Newest first.

## V5.26.2 — 01/01/2027

- **The bell stays where it is,** also when all notifications are read or cleared. The choice "Only with new messages" is gone; if you had it, the bell now always shows. "Never" still hides it.
- **Cleared notifications can be read again:** open the bell and press Show cleared. Nexternel keeps the newest 500.
- **Clear all empties only your own list.** Before, it deleted the notifications for everybody. Everyone can now clear their own.
- **Safer against overload:** the part that carries the live values was renewed.
- **Dose rate (µSv/h) shows two digits** after the point, on panels, dials and in charts, and has a status light: yellow above 0.5, red above 1. You can change both.

## V5.26.1 — 01/01/2027

- **New: Security, with Arm Home and Arm Away.** Arm Home counts the doors and windows, Arm Away every sensor; you choose which sensor counts when. There is time to leave and time to come in, and both can be changed.
- **When the alarm goes off:** the siren (any switch in Nexternel) and the lights you choose come on, and the phones you choose get a message. The siren stops by itself after the minutes you set.
- **A Security panel for dashboards** shows whether it is armed, since when, who did it, and every sensor. If something is open when you arm, it says what.
- **Everyone their own code,** asked on your wall displays and not on your own phone or computer.
- **A sensor without a signal is reported** while Nexternel is armed, on the panel and by a message.
- **Automations can use it:** for example, turn off all lights when Security becomes Armed Away.

Choose your sensors in Settings → Security, then add the Security panel to a dashboard. Security needs the Nexternel server running. It is not a certified alarm system and does not call the police. Smoke, gas and water alarms are not part of it: always have separate smoke and gas alarms that work by themselves.

## V5.25.3 — 31/12/2026

- **GPS Tracker panel: more map, clearer information.** The information is a neat table with larger letters and takes less of the panel.
- **New signs on the map:** a blue P while parked, a green arrow in the direction of travel while moving, and an orange question mark when the signal was lost.

## V5.25.2 — 31/12/2026

- **The GPS Tracker panel is back to its own size.** The last update made low panels taller.
- **All the information fits beside the map,** without scrolling on a wall display. The map's source, OpenStreetMap, is now named there too.

These need version 1.2.2 of the GPS Tracker extension: open Extensions → Manage extensions and update it there.

## V5.25.1 — 31/12/2026

- **GPS Tracker: more beside the map.** The panel now shows whether the vehicle is moving or parked, since when it is parked, its last journey, its position and its last report. While it drives you also see the speed and the direction. On a small panel or a phone one line under the map says the main thing.
- **New: Guard, for GPS Tracker.** Turn it on when you leave the vehicle, and you get a message when it moves. Only administrators can turn it on or off.
- **The map starts a little further out,** and the panel can no longer be made too small to be useful.

These need version 1.2.1 of the GPS Tracker extension: open Extensions → Manage extensions and update it there.

## V5.24.1 — 28/12/2026

- **New: temperatures in °C or °F.** Choose it once in Settings → General → **Temperature**. Readings, gauges, charts, heating, the weather, limits, automations and the floor plan all follow. Your saved limits and automations keep their meaning when you change it. A home in a United States time zone that has not chosen starts with °F.
- **Saving a change to a device is much quicker** in homes with many devices.
- **A new MQTT address for a Shelly device now stays.** On newer Shelly models the old address could come back by itself.
- **The Extensions page no longer redraws itself every few seconds.**

## V5.23.4 — 28/12/2026

- **The left menu matches the rest in every Look.** In 3D and HUD it had a flat colour of its own; now the page background shows behind it, as it does behind the dashboard.
- **The bars match too:** the top and bottom bars on a phone, and the bar shown while you edit a dashboard.
- **Long panel names are no longer covered by the status light.**

## V5.23.3 — 28/12/2026

- **The sign-in screen fits on one page on a phone,** without scrolling.
- **Android app:** the bottom of the sign-in screen now says **App version**.

## V5.23.2 — 28/12/2026

- **Android app: the sign-in screen shows which Nexternel you are signing in to,** its address and its version, with a **Change address** button. Before, there was no way to see or change it after signing out.
- **The version of the app** is at the bottom of the same screen.

## V5.23.1 — 27/12/2026

- **Updates are quicker and lighter.** Your server no longer builds Nexternel itself: it downloads ready-made parts. They are the same parts that were tested.
- **Nexternel keeps running during the download.** If the download fails, nothing is changed. If the new version does not answer, the previous one starts again; it stays on the server until then.
- **Only real Nexternel versions can be installed.** Every version is signed with Nexternel's own key, and your server checks it before every update after this one.
- **More free disk space:** the old build files are cleared, about 2 GB on most servers.
- **An installation that stopped half way** carries on when you run the install line again.

## V5.22.1 — 27/12/2026

- **New: Logs.** Settings → System → **Logs** shows how each update went, and the errors of every part of Nexternel, with the time. Known errors are explained in plain words. They are kept for 30 days, also through updates.
- **Every update shows its times:** when it started, how long each step took, what the server used (processor, memory, disk), and the whole log with a time on every line.
- **Download logs** saves everything in one file, without passwords.
- **The bell tells you when an update did not finish,** and why.
- **Safer updates:** if a new version starts but does not answer, the previous version now comes back by itself. Before, that only happened when the new version could not be made.
- **Every new version is now tried on several servers before it is published:** a clean one, one with old files left in its folder, and a new install.

## V5.21.4 — 27/12/2026

- **The update to V5.21.3 could stop** on a server whose Nexternel folder was once filled by hand, and the previous version came back. Fixed: old files in that folder no longer matter.
- **When an update does not finish, you see why.** Settings → System → Overview → **Details** shows the reason, the time and the error.
- **Download logs:** the same window saves the full logs of the last updates in one file. They used to be erased by the next update.

## V5.21.3 — 27/12/2026

- **Safer first setup on a rented server.** When a new Nexternel is opened from the internet, the setup first asks for the code that the installer shows. At home nothing changes, also with the Raspberry Pi image.
- **Every home gets the same parts.** An update now installs exactly the versions of the building blocks that were tested. Before, it took the newest ones of that moment.
- **Port 9001 is closed.** Nexternel does not use it. During this update your boards disconnect for a few seconds and come back by themselves. Only if you connected your own program to port 9001: use port 1883.

## V5.21.2 — 26/12/2026

- **"Can’t reach Nexternel right now."** shows only when Nexternel really does not answer. Before, it could stay for a minute or more after an update or a Wi-Fi drop, while everything worked.
- **Pages stay up to date** when a browser holds back the live connection: they ask Nexternel every 10 seconds until it is back, and try to connect again sooner.

## V5.21.1 — 26/12/2026

- **Add Zigbee devices.** Plug a Zigbee stick into the Nexternel server, then Devices → Add device → **Zigbee device**. Put the device in pairing mode, tick what you want to use and press Add device. Plugs, switches, lights, blinds, heating, sensors and remotes can be added.
- **Not yet tested with real devices.** The Sonoff Zigbee 3.0 USB Dongle Plus was tested; the devices were pretend ones.
- **Remote buttons start automations:** choose the new trigger **Remote** and one of its buttons. Reset can undo it when the button is pressed again.
- Nexternel needs the internet once, when you add your first Zigbee device, to download the Zigbee service (about 50 MB). After that Zigbee works without the internet. Your backups include your Zigbee devices.
- **When the stick is unplugged,** its devices show Offline after about half a minute, and come back by themselves when it is plugged in again.
- Not possible yet: Zigbee locks, air conditioning, blinds that do not report their position, and fans with named speeds only.

## V5.20.9 — 26/12/2026

- **Backups are made even when something cannot be read.** If the keys of your Matter devices are lost or damaged, everything else is still backed up. Before, no backup was made at all.
- **You are told what is missing:** on Settings → Backup & Restore, in the bell after a daily backup, and when you inspect a backup before restoring it.
- **The bell now tells you about daily backups.** It never did, not even when one failed. A daily backup is now also listed in Activity.
- **The newest complete daily backup is always kept,** also when newer ones are not complete.
- **Restoring a backup that has no Matter keys** keeps the ones the server has.

## V5.20.8 — 26/12/2026

- **The sign-in page** is always light, also when the device is set to dark. After signing in, everyone sees their own Appearance as before.

## V5.20.7 — 26/12/2026

- **The top bar on phones and upright tablets** is solid in every Look, like the bottom bar.
- **Panel titles** are no longer cut off at the bottom when the text size is Largest.
- **Pop-ups in the Glass Look:** what is behind them no longer shows through as readable words, in every window. In HUD Glass and HUD Metal, every window now has that Look's own style.
- **Clock panel:** the time has the same colour as the other big figures, unless you chose a colour yourself. On phones and upright tablets the panel is only as tall as the clock needs.
- **Last updates from Nexternel,** on a device's Firmware card, can be read in full on every screen.

## V5.20.6 — 26/12/2026

- **Live power panel** no longer cuts off a third source such as solar. A low panel shows the smaller sources and the devices as tiles under the two dials; the Today and Yesterday lines are there when the panel is tall enough. If the devices do not all fit, only the sources show. On phones and upright tablets the panel is as tall as everything in it needs.
- **Bottom bar on phones and upright tablets** runs along the whole bottom edge and is solid, so the dashboard no longer shows under or through it.
- **Settings → System → Overview** loads as soon as you come back to it, instead of up to a minute later. The same for the Updates row, the bell, the messages at the top of the page and the Nexternel Anywhere light in the menu.

## V5.20.5 — 24/12/2026

- **New guide on www.nexternel.com/guide:** 16 chapters with a picture of every step, from what you need and installing to the Android app and help.
- **Settings rows** (Help & troubleshooting, Addresses, Energy meters) no longer squeeze their words on narrow screens: tags and buttons move under the text when there is no room beside it.
- **Names in panels** are written a little smaller before they are cut. The calendar's title fits beside its month buttons on phones. In All dashboards, Open now sits under the name.
- **One word, server:** the setup, the installer and the messages call the computer Nexternel runs on the server. The terms of use change only in that word.
- **The installer** warns when there is less than 16 GB of free space.
- **New homes and new accounts** follow the device's light or dark setting. Homes already set up keep theirs.
- **Octopus Home Mini:** added from Add a device → Octopus Home Mini, listed in Devices once set up, with plainer words.
- **Smaller fixes:** the Restore screens Backup file and Check the backup have titles; after pairing a Zherodius device the window counts its lights too; small backups show their size in KB; Activity no longer lists Nexternel's own connections; the GPS map appears when a tracker sends its location; the Nexternel Anywhere page says Not available yet; the Press to Start hint names the Edit dashboard button.

## V5.20.4 — 23/12/2026

- **Screens no longer get stuck after a network drop:** a screen that briefly loses its connection (Wi-Fi drop, sleep, router restart) now notices within about half a minute, connects again by itself and catches up, instead of showing old values until the page is reloaded. Every screen, including wall screens and the app.
- **"Can’t reach Nexternel right now."** shows at the top of the page while a screen cannot reach Nexternel, and goes away by itself when it is back. Wall screens (Display mode) now show the top messages too, such as "Updating".

## V5.20.3 — 23/12/2026

- **Floor plan panel on phones:** names, lights and readings no longer sit on top of each other. An Area's name shows only where it fits inside the Area; press the Area to see its name and tiles. On larger screens every name shows as before.

## V5.20.2 — 23/12/2026

- **Floor plan panel on phones:** a panel arranged wider than the phone is now as tall as the drawing of the home, instead of a thin strip.

## V5.20.1 — 23/12/2026

- **Floor plan:** draw your home once in Areas → Floor plan. Each Area is a rectangle, an L shape or any shape you draw corner by corner; add doors, windows, furniture, more floors, and readings such as the temperature with their value. 2D is for drawing, 3D shows how it will look.
- **Floor plan panel** for dashboards: your home in 3D or from above, its rooms lit by the real lights. Press a light to turn it on or off, press an Area to see its tiles. Choose the View, the Time of day and whether to show furniture.

## V5.19.11 — 22/12/2026

- **Security updates** to parts Nexternel is built with. Nothing changes on screen.

## V5.19.10 — 21/12/2026

- **Sign-in warnings only for administrators:** the warning about wrong passwords typed from outside, and the alarm when an account is locked, now go only to people who can manage users, in the bell and on phones. They are the ones who can unlock the account or change the password. Everything else in the bell is unchanged.

## V5.19.9 — 21/12/2026

- **The dashboard bar slides away while you scroll down** and comes back as soon as you scroll up or stop, so it no longer covers panels while you read. It stays put while you arrange dashboards.
- **Radio panel:** a tall, narrow panel (on a tablet) now has the whole player: volume, Play here, Sound and Sleep timer. A wide, low panel (on a phone) shows the buttons and the volume.
- **HUD Glass:** the top bar, and Cancel and Apply in Settings → Appearance, no longer let the page show through while scrolling.

## V5.19.8 — 20/12/2026

- **Privacy policy in App settings,** in Nexternel for Android: press Open to read it on the website.
- **The privacy policy says more:** what the app keeps on your device, how the connection is protected, and what the radio contacts on the internet.
- **www.nexternel.com is now always light.**

## V5.19.7 — 18/12/2026

- **3D and HUD are now free for everyone.** Choose them in Settings → Appearance → Look, next to Standard and Glass. They work without the internet, and no licence key is needed.
- If you had them before, nothing changes for you: the Look you chose stays, and Nexternel Anywhere keeps working.
- **Nexternel Anywhere** is now the only paid part of Nexternel.

## V5.19.6 — 18/12/2026

- **Nexternel Anywhere can have a licence of its own.** A licence key that only holds Nexternel Anywhere is now accepted. Nexternel Anywhere then shows in Manage extensions, like the other paid parts.
- **For the Google Play version of the app** (coming later): App settings says that updates come from Google Play, and its button opens Google Play.

## V5.19.5 — 18/12/2026

- **New Nexternel logo:** a Saturn ring around the letter N on a white tile. On the menu, the browser tab and the home screen icon.
- **The emergency administrator** that can be set in Nexternel's settings file now needs a strong password too, the same as every other password: at least 12 characters, not a well-known one. It is only used when a Nexternel has no accounts at all.
- **Nexternel for Android 1.3.2** on the website: the new logo, and the app's own code is harder to copy.

## V5.19.4 — 17/12/2026

- **The Energy panel has a chart for each source.** Electricity, gas, solar and others each have their own scale, so a small one is no longer flattened by a big one. They stand side by side, or under each other on a phone.
- **Each source has its own total,** with what was used by the same time in the day, week, month or year before.
- **Compare:** press it to see the day, week, month or year before beside this one, in a paler colour. Press a bar to see both figures.
- Electricity and gas are no longer added together in kWh. With **Show costs** on, the total cost is still shown.

## V5.19.3 — 17/12/2026

- **Two meters measuring the same:** you now choose the **Main meter**, and the other one is the **Backup**. The list of meters says which is which, and when the backup is in use. Before, this was called "Device in use".
- **Live power in Settings → Energy** keeps its right side when no device measures its own power. It used to disappear.
- "Devices in the picture" is now **Devices using electricity**, and **Everything else** shows its watts there.
- On a phone, device names are easier to read when you edit a source with two meters.

## V5.19.2 — 17/12/2026

- **Live power has a new picture.** Electricity and gas each have their own triangle, and are no longer added together in one ring. Solar, battery, water and others have smaller circles under them.
- **Your day by the hour:** each circle has 24 blocks, one for each hour, with midnight at the top. A block fills with what was used in that hour. The small triangle outside shows the time now. Press a block to see its hour.
- **Today beside yesterday:** under each triangle are the device that measures it, and what was used today and yesterday by the same time.
- **Two devices measuring the same** (such as a supplier's meter and your own): press **Add meter** and choose Electricity again. You choose the **Device in use**; the other takes over when it stops. This now works for gas, water and solar too, but was tested with electricity only.
- **Devices in the picture** is shown only when a device in your home measures its own power.
- Fixed: a home with only a gas or water meter was told it had no electricity meter.
- Fixed: Day, Week, Month and Year were missing on a phone.

## V5.19.1 — 16/12/2026

- **Live power shows where your energy comes from.** The ring has a colour for each source: electricity, gas, solar. In the middle: the electricity now, and everything used today.
- Fixed: the top of the picture was cut off in homes without solar or a battery.
- **Devices are under the picture,** each with its own bar. Without devices the picture fills the panel.
- **A second electricity meter:** Settings → Energy → Meters → Edit → **Second meter**. It is used when the first one gives no reading for 30 minutes. Nothing is counted twice.
- **Settings → General** now has your time zone, first dashboard, 12 or 24-hour clock, date order, first day of the week and wind speed, next to location and currency. They count everywhere in Nexternel.

## V5.18.2 — 16/12/2026

- **Settings → Energy is tidier.** Two tabs, **Meters** and **Live power**. Press **Edit** to change a meter; **Save** keeps the change, **Cancel** drops it.
- **Live power** shows the picture, with your devices beside it. Tick a device and it appears in the picture. Up to 6 are shown, the ones using most; the others count under Everything else.
- **The Live power picture is new.** Solar, grid, gas, water and a home battery each have their own place. Gas and water show what was used today.
- **Change the name, icon and colour** of each device in the picture, and of Everything else: press the pencil beside it.
- **Home battery:** add it under Meters, with its power and how full it is. This was tested with a pretend battery only.
- The Energy panel opens in kWh. With costs on, press the money button to see the costs.
- **Show on a dashboard** puts your energy on a dashboard in one press.
- "Every" is now **Standing charge paid**: every day, month or year.
- **Costs are your choice.** With **Show costs** off in Settings → Energy, the panels show only what you use, without prices. It is off until you turn it on, unless you already typed a price.
- **New: Settings → General,** with your **Location** and **Currency**.
- **Adding an Energy panel** shows all three choices, **Consumption** (it was Use and cost), **Live power** and Devices, with a sample of each.
- District heating is removed from the list. For a heat meter, choose **Other**.
- Fixed: a new price saved without an amount made the energy free from that day.

## V5.18.1 — 16/12/2026

- **Energy.** See what your home uses and what it costs, by day, week, month or year. Start in **Settings → Energy**: press **Add**, choose Electricity, Gas, Solar, Water, District heating or Other, then the meter, the price and the standing charge.
- **A new kind of panel, Energy.** It shows **Use and cost**, **Live power** (the power used now, with solar and the grid) or **Devices** (the use and cost of each device). On a dashboard: Edit dashboard → Add panel → **Energy**.
- **Prices have a From date,** so a new price does not change the cost of earlier days.
- A new meter keeps the old totals.
- When you choose a meter, up to the last 30 days are filled in from your history.
- Your backups include the meters, prices and totals.
- You need a device that measures, such as an electricity meter reader or a plug that measures power. Prices are typed in; they do not come from your supplier.

## V5.17.1 — 16/12/2026

- **The radio in the car and on the lock screen.** With Nexternel for Android 1.3.1, the car shows the song, the station and its logo (some cars show no pictures). Play, Pause, Next and Previous work, going through My stations. The lock screen and headphones work too.
- **The radio pauses when the Bluetooth disconnects,** for example when you switch the car off.
- **The radio is louder** at the same volume setting, stations sound about equally loud, and loud stations no longer distort. You may want to turn it down a little.
- Fixed: after changing station, the song of the station before could stay on show.
- Recent songs is removed from the Radio panel.

## V5.16.2 — 15/12/2026

- **Open the guide from Nexternel.** Settings → System → Help & troubleshooting → **Open guide**. It opens in a new tab and needs the internet.

## V5.16.1 — 15/12/2026

- **Timer button.** Turn on a switch, light or fan for a set time: press the clock beside it and choose 5 minutes to 2 hours, or **Other…** for up to 24 hours. The time left shows there, and it turns off by itself. **Stay on** stops the timer.
- The Timer button is off until you choose it: on the dashboard press Edit dashboard, then the pencil on the panel, and tick **Timer button** under Look.
- **While Nexternel is off, nothing turns the device off.** It is turned off as soon as Nexternel is back. For a heater or pump, also set a timer on the device itself.
- **Nexternel switch.** Devices → Add device → **Nexternel switch**. A switch with no device behind it, for example Holiday or Guests. Use it on a dashboard, and in automations as a Trigger or a Condition. Your backups include it.
- In the Devices list, Calculated readings is now called **Made in Nexternel**. It also holds your Nexternel switches.
- **Removing a device now tells you which automations use it.**
- Fixed: a panel with one automation and one switch did not show their names.

## V5.15.2 — 15/12/2026

- **Device settings can be saved for devices added with "MQTT device".** Changing the name or area, or switching the device off, gave an error.
- **The selected device's name is readable in dark colours** in the Devices list.

## V5.15.1 — 15/12/2026

- **Calculated readings.** Devices → Add device → **Calculated reading**. Make one reading from several others: their average, highest, lowest, total or difference. For example, the average temperature of five rooms, or the total power of three plugs. You see the result before you add it.
- Use it like any other reading: on panels and charts, with a status light, and in automations. Your backups include it.
- **When a device is offline**, an average, highest or lowest uses the others; a total or difference shows no value. You can change this for each calculated reading.
- A new calculated reading starts with the last 7 days of history, as far back as its readings go.
- Removing a device warns you first if a calculated reading uses it.

## V5.14.1 — 15/12/2026

- **Add Matter devices.** Devices → Add device → **Matter device**. Type the setup code on the device, press Connect, tick what you want to use and press Add device. Plugs, lights, blinds, heating, fans, climate sensors, door contacts, and leak and smoke sensors can be added.
- **Not yet tested with real devices.** Matter was tested with pretend devices only. Setting up a new device over Bluetooth and joining it to your Wi-Fi are not tested yet.
- Nexternel needs the internet once, when you add your first Matter device, to download the Matter service (115 MB). After that Matter works without the internet. Your backups include your Matter devices.
- Not possible yet: Matter over Thread, and Matter locks, buttons, air conditioning, cameras and vacuums.
- **Device pages now show lights, blinds, fans and heating** with their current state, for every kind of device. Before, they were left out.

## V5.13.3 — 14/12/2026

- **Background effect pictures no longer look stretched** on Appearance → Look. They are now redrawn whenever their tile changes size.

## V5.13.2 — 14/12/2026

- **Settings opens quickly at Appearance → Look.** The Look tab drew a small dashboard for every Look, one after another (about a second before the page was full). It now shows the Looks by name, with one sample of six panels in the chosen Look.
- **Look tab laid out anew.** Look and Background effect sit side by side and fill the page; Amount and Speed are always shown (greyed while the effect is Off). Cancel and Apply sit beside the tabs.
- **New background effect: Falling leaves.**
- **Switches no longer cut off** in low panel tiles: the On / Off word now sits beside the switch.

## V5.13.1 — 14/12/2026

- **Add any MQTT device yourself.** Devices → Add device → **MQTT device**. Nexternel makes a login for the device; you type it on the device's own page. Nexternel then shows the messages it sends: tick the ones you want, say what each one is, and press Add device. Switches can be turned on and off from Nexternel too.
- **Each MQTT device has its own login.** Removing the device removes its login. On the device's page, **Make a new password** gives it a fresh one.
- **Controls list:** thermostats, covers, fans and lights showed "[object Object]"; they now show their value, for example 21°, Closed or Off.

## V5.12.12 — 14/12/2026

- **Device messages always start again after the computer restarts.** Nexternel reloaded the device-message service in a way that Docker wrongly remembered as "stopped by hand"; after the next restart of the computer it then stayed off, and devices could not send or receive anything. Fixed at the cause.
- Updating from an older version restarts device messages once (a second or two) to clear that wrong record. Devices reconnect by themselves.

## V5.12.11 — 14/12/2026

- **Settings copies made before updates no longer pile up.** Each update saves a small copy of your settings first; now only the newest 10 are kept. Your backups are not affected.

## V5.12.10 — 14/12/2026

- **Updates no longer fill the disk.** Every update builds Nexternel on your server, and Docker kept all the old build files (57 GB on one server after a few months). After each update Nexternel now clears them, keeping only the newest so the next update stays quick, and removes old versions of the programs it no longer uses. Your readings, settings, backups and anything else on the computer are never touched.
- Installing this update from **Settings → System** clears what has piled up so far. That can take a few minutes after Nexternel is already running again. (Updating by hand with `./scripts/update.sh` clears it with the next update.)

## V5.12.9 — 14/12/2026

- **New panels start smaller.** A panel you add now takes only the room it needs, for example the Radio, Clock and Gauge start at 2 × 2 squares and Charts and Weather at 4 × 2. Make any panel bigger or smaller as before.
- Panels already on your dashboards keep their size.

## V5.12.8 — 13/12/2026

- **Settings → System redesigned.** **Health** shows a light for each part: Nexternel, the computer, the database, device messages and Nexternel Anywhere.
- **Readings of the last 24 hours:** processor, temperature, memory and storage (new), each with the highest of the day and a line.
- **Updates** stays in one place: **Check for updates** and **Install update** never move, and the progress shows in **Status**.
- **Addresses** shows the address from anywhere when Nexternel Anywhere is connected.
- **Help & troubleshooting:** every tool says what it does and what it acts on. **Restart Nexternel** restarts Nexternel's programs; the computer stays on.

## V5.12.7 — 13/12/2026

- **Radio:** press **Play here** on the screen that should play the radio; that screen shows **Playing here**. It plays through its own speaker, or a Bluetooth speaker paired in its own settings. The list of devices is gone.
- The speaker choice in **Sound** is gone: the device picks its own speaker.

## V5.12.6 — 13/12/2026

- **Radio:** the speaker button names the device the sound comes from: **This screen**, **Tablet**, **Phone** or **Computer** (numbered when there are several). Nothing to set up; the Area choice in Sound is gone.
- The speaker button, **Sound** and **Sleep timer** sit on one row.

## V5.12.5 — 13/12/2026

- **Radio: one radio for the home.** Every Radio panel shows the same radio, and Play, Stop, Next and volume work from any screen.
- The sound comes out of one screen. The speaker button under the volume shows which, and changes it. Each screen is named by its Area: **Sound** → **This screen’s Area**.
- If that screen is closed, the panel says **Speaker screen not open**, with **Play here**.
- On a tall, narrow panel the player gets smaller, so **My stations** always shows several stations. On a wide panel the stations sit beside the player.

## V5.12.4 — 13/12/2026

- **Radio:** while the radio plays on another screen, every Radio panel shows the station and **Playing on** with that screen's name, and **Stop** turns it off there. Before, a screen that was not playing said Stopped.
- **Sound** has a new **Screen name**, the name other screens show while this one plays.

## V5.12.3 — 13/12/2026

- **Radio:** **Show more** in Find stations now always appears while there are more stations to see.
- A station you add appears on the Radio panel at once, without refreshing the page.

## V5.12.2 — 13/12/2026

- **Radio:** the Find stations list now scrolls, and the window has a **Done** button. A new Radio panel starts smaller.
- **Windows stay open** when you click beside them by mistake. Close them with their own buttons, the X, or Esc.
- **Drop-down lists** have a line under each choice, so they read as lists.

## V5.12.1 — 13/12/2026

- **Radio:** add a **Radio** panel to a dashboard and listen to stations from all over the world. **Find stations** by name, country, language or kind of music and add them to **My stations**. The panel shows the song playing now and the last 10 songs.
- **Sound** window: an equaliser with ready settings or your own, balance, night mode, fade in and out, and the same volume on every station. **Sleep timer** up to 3 hours.
- The sound plays on the screen showing the dashboard, or on a speaker paired with it, for example a Bluetooth speaker.
- My stations and your own equaliser settings are kept in backups.

## V5.11.1 — 13/12/2026

- **To-do lists:** add a **To-do list** panel to a dashboard and choose a list, or make a new one, for example Shopping. Type in the Add box, tick things off, and **Remove ticked** clears the ticked ones. Everyone shares the same lists, and every screen shows a change at once.
- **Activity** has a **Lists** filter: who added or ticked what.
- Lists are kept in backups.

## V5.10.1 — 12/12/2026

- **One press, several things (scenes):** in Automations choose the Trigger **Press to Start**. Then add the automation to a Controls panel on a dashboard, like any switch, in any switch style. On does all its Actions at once; Off puts every device back as it was before.
- **Switches move at once** when you press them. If a device does not answer, the switch goes back and says No answer.
- **Smaller panels:** a panel with one switch or one reading can now be one square wide.

## V5.9.2 — 12/12/2026

- **Automations, new words:** Trigger, Conditions, Actions and Reset. Under Actions: Control a device or Send a message.
- **A box that is missing something turns red** with a short note under it when you press Save or Try now, and the window goes to it.
- **Clearer lists** to choose a reading, switch or device: each device under its own heading, each reading on its own row with its value now.

## V5.9.1 — 12/12/2026

- **Messages on your phone:** with Nexternel for Android 1.2.2, warnings, alarms and automation messages reach your phone even when the app is closed. They come straight from your Nexternel, without Google or any other service. Each kind has its own Nexternel sound.
- **Choose what reaches your phones** in Settings → Notifications: messages from automations, warnings and alarms, messages from extensions. Your phones are listed there and can be removed.
- **Automations can send a message** to chosen people or everyone, with a picture from a camera and a button (for example "Turn on Hall light").
- **Status lights** now say Normal, Warning and Alarm.
- **AI assistant 1.3.1:** reports readings outside your own limits, without advice.

## V5.8.2 — 10/12/2026

- **Calendar:** the next days are now a table, with a row for each date, a coloured dot for each bin, and the names underneath. In a wide panel the month is bigger.

## V5.8.1 — 10/12/2026

- **Calendar:** shows dates from extensions, with a coloured dot on the day and a list of the next days. The arrows show other months.
- **Bin collection (new extension):** your bin days in the Calendar. Type in how often each bin is collected, or use your council's calendar file (.ics). A reminder comes in Nexternel's notifications at the time you choose. Install it under Extensions.
- **When dates run out or cannot be renewed,** the Calendar and the notifications say so.

## V5.7.1 — 10/12/2026

- **Automations (new, in the side menu):** when something changes, Nexternel switches what you choose. Start from a reading, a door, motion or a switch, a time, or sunrise / sunset; add checks ("only if"); switch lights, sockets, heating, fans and blinds or send a notification; and turn things off again afterwards. It works without the internet.
- **You see what happened:** each automation shows its last run, and its Activity lists every run and the reason when one did not run. Problems also go to Notifications (Settings → Notifications → Automation problems).
- **Garage doors and gates:** an automation can close one, never open it.

## V5.6.14 — 10/12/2026

- **Dashboards on a phone or upright tablet:** every panel is now as tall as its content needs. Charts, blinds, fans and lights go under each other at a readable size, lists show every row, switches and sliders are bigger, and section names show in full. Nothing to set up; the computer view stays the same.
- **Doors, motion and presence:** readings now say Open or Closed, Motion or No motion, Person or No person, instead of ON or OFF.
- **Blinds and garage doors in a list:** their switch now opens and closes them.
- **Security:** an update of the part that keeps screens live.

## V5.6.13 — 09/12/2026

- **Cameras:** a camera dashboard shows a picture at once and goes live within a second or two, for every camera together (before, cameras started one after another, again on every visit). Cameras stay connected all the time. A camera that stops shows "Camera not answering. Trying again." and comes back by itself.

## V5.6.12 — 01/12/2026

- **Zherodius updates:** when a Zherodius device (2.7.6 or newer) cannot download an update itself, Nexternel downloads it, checks it is genuine and passes it to the device over Nexternel's network. Nothing to do: Devices → Update boards as usual.
- **Update failures:** a failed board update no longer stays on the Devices page once the board runs that version or newer; its history shows it in grey.
- **Notifications:** shorter message when a new Zherodius version is ready.

## V5.6.11 — 01/12/2026

- **Logo:** new Nexternel logo colours: a rainbow ring and hexagon with a light middle (dark middle in Light). The logo keeps these colours in every theme. New icons for the browser tab and the phone shortcut.

## V5.6.10 — 01/12/2026

- **Themes:** new ready-made themes: Turquoise, Azure, Violet, Magenta, Rose, Copper, Gold, Olive, Jade and Graphite, all on plain grey backgrounds. Every account starts on Turquoise with this update; pick another on Settings → Appearance. The main colours on the Colours tab are the same ten.

## V5.6.9 — 30/11/2026

- **Address:** when another Nexternel on the network already uses nexternel.local, Nexternel now shows the name it got (for example nexternel-2.local) in setup and Settings.

## V5.6.8 — 30/11/2026

- **Manage extensions:** the Looks filter and Enter licence key show only once something paid is installed (paid parts are not on sale yet).

## V5.6.7 — 30/11/2026

- **Manage extensions:** each extension shows one status: Running, Warning or Problem, with its message below.
- **Menu:** Nexternel Anywhere is listed only once it has a licence or is set up (licences are not on sale yet).
- **Times:** the notification bell, the GPS map and the Devices panel say "5 min ago" for under an hour, then the date and time.

## V5.6.6 — 29/11/2026

- **Nexternel Anywhere page:** the name is shown once, as the page title.
- **Devices panel:** the totals fit on one line on a phone; each device shows Online, Offline, No recent data or Switched off, with the date and time it was last heard from.

## V5.6.5 — 29/11/2026

- **Nothing sent without your choice:** the GPS tracking part (Traccar) no longer sends usage figures to its maker.
- **Privacy page:** now also says that opening a board in ESPHome loads board pictures and descriptions from GitHub and Espressif.

## V5.6.4 — 29/11/2026

- **Nothing sent without your choice:** the history store (InfluxDB) no longer sends usage figures to its maker.
- **System page:** the Network line shows the local address only; Nexternel no longer looks up your internet address. The System panel's WAN line is gone.
- **Privacy page** lists everything Nexternel contacts on the internet.

## V5.6.3 — 29/11/2026

- **Nexternel's own theme:** a new ready-made theme, "Nexternel", in teal on graphite grey. New homes and new accounts start with it; your own colours stay as they are. The blue one is still there as "Midnight Blue".
- **New icon** in the browser tab and on phone and computer shortcuts.
- **Colours kept everywhere:** a ready-made theme's second colour, background tint and "Auto" light/dark now come back in full on another device and after signing in again.
- **Grey backgrounds stay grey:** a theme with a grey background tint no longer turns the backgrounds reddish.
- **New website** at www.nexternel.com, with its own Android page.

## V5.6.2 — 28/11/2026

- **Board updates on the Devices page:** each board that needs an update gets one short line ("CO2 Monitor: Zherodius 2.7.2 is ready (it runs 2.3.9)."). What is new in that version shows on the board's own Firmware box.
- **After an update:** the result shows to whoever watched it, with × to close it, and goes when you leave the page. A failed update stays for everyone until someone closes it.
- **Guide:** a guide to Nexternel is on www.nexternel.com/guide.

## V5.6.1 — 28/11/2026

- **More from Zherodius devices** (Zherodius 2.7.2): new readings show by themselves (motion, person detected, light level, soil moisture, dust, air quality, VOC index, distance, voltage, current). Wired switches and contacts show as Open or Closed. Dimmable lights and colour LEDs are lights (on, brightness, colour). A buzzer has a button that sounds it.
- **Shorter words on every page:** labels and values, no long help lines.
- **Updates** (Settings → System): Installed, Status, Last checked and Last update in rows, and one button, "Update to V…".
- **Backup:** "Last backup" shows the date and time only.

## V5.5.6 — 25/11/2026

- **Glass is much smoother, with or without a background effect:** sections and panels no longer blur the plain background behind them (they look almost the same), so dashboards move freely. And with the Glass look and a moving background (bubbles, snow, stars and the others), dashboards were jerky. The dashboard menu at the bottom, the top and edit bars, side panels and pop-ups no longer blur what moves behind them while an effect runs; they get a thicker fill instead, so everything stays readable.

## V5.5.5 — 25/11/2026

- **Settings opens at once:** pressing Settings in the menu no longer makes the screen stand still for a moment. Appearance now draws only the tab you have open, and the samples on its Look tab appear one after another.
- **Appearance without the Preview:** the whole page already shows every choice as you make it. The preview stays where you set the look of a wall screen (Users → Edit), and the line that says whether every text is readable stays too.
- **This changelog** shows the date of every version.

## V5.5.4 — 25/11/2026

- **Background effects** (Settings → Appearance → Colours): with a "From my colours" background, "Background colours" now uses all three of your colours, not only the main one. With a Plain background that choice is no longer shown, as there are no colours to take.
- **Gauges** (Edit → Look): "Accent colour" is now called "Colour", and while it is empty the small square shows the colour the gauge really uses.

## V5.5.3 — 24/11/2026

- **"Reconnect" instead of "Pair again":** the button and notice for a Zherodius device that no longer accepts Nexternel now say Reconnect.

## V5.5.2 — 24/11/2026

- **Pair a Zherodius device again:** when a Zherodius device no longer accepts Nexternel (it was removed on the device's own page, or the device was reset), its page in Nexternel says so and offers **Pair again**, and Search my home offers it too. Pairing again keeps the device as it was: its area, panels, names and history stay. Until then Nexternel asks the device only every 30 minutes instead of every minute.

## V5.5.1 — 23/11/2026

- **A faster line to Zherodius devices:** Nexternel now talks to a Zherodius device on the device's own line, apart from the device's web page, so neither has to wait for the other. Devices on older Zherodius versions are reached the old way. Install this version before updating your boards to Zherodius 2.0.1.

## V5.4.13 — 23/11/2026

- **Nexternel can update your Zherodius devices:** a Zherodius device's page shows when a new version is ready and what is new, with **Update board** and **Check for update**. The bell tells you once per new version. **Devices → Update boards** now updates every kind of board, one after another, and shows each step. A device on a version older than Zherodius 1.12.1 needs 1.12.1 installed once from its own Firmware page; after that Nexternel can update it.

## V5.4.12 — 22/11/2026

- **A Shelly is shown "online" only when it really answers:** each time Nexternel connects to the message service, it asks every Shelly to answer. A Shelly that stays silent for 30 seconds is shown as offline. Before, an old "online" could be shown for a Shelly that was switched off.
- **Removing a Zherodius device also makes the device forget Nexternel** (with Zherodius 1.11.9). If the device cannot be asked, the Activity list says where to remove Nexternel on the device itself.
- Safer inside: the part that checks saved dashboards is updated (a known weakness fixed). Every dashboard reads exactly as before.

## V5.4.11 — 21/11/2026

- **The Appearance preview shows straight away:** it is drawn in the page itself instead of starting a second copy of Nexternel.
- **Removing is easy to find:** a "Remove device" button on each device's page, and "Remove this dashboard" in Dashboard settings. If you remove the dashboard that opens first, the next one opens first instead.
- **Clearer board messages** on the Devices page; a board that does not answer is not offered an update.
- **Zherodius devices follow a new home name** (with Zherodius 1.11.2).
- Tidier inside: an unused part removed; the Nexternel Anywhere link reports its real version.

## V5.4.10 — 21/11/2026

- **Charts carry on when a device is replaced:** when a new device takes the place of an earlier one (for example a board moved from ESPHome to Zherodius), its readings go on in the same charts, after the earlier ones. Before, the charts started empty.
- **Replacing a device keeps more:** a reading that is the only one of its kind on both devices (one CO2 reading, for example) is kept even when the new device names it differently.
- **Zherodius CO2 sensors:** CO2, temperature and humidity from a Zherodius device with an SCD40 or SCD41 sensor (needs Zherodius 1.11.1).

## V5.4.9 — 21/11/2026

- **Long panel names fit better:** a name or area that is too long for its panel is written a little smaller first, and only cut with "…" if it still does not fit.
- **Exact words:** "Stay signed in" on the sign-in page; "on the same network as Nexternel" and "outside Nexternel's network" instead of "at home" and "outside the home"; the Dashboard Menu says "Loading areas…"; the board Wi-Fi is found on the Devices page (Wi-Fi for devices), and setup says so.
- **Full dates:** the Activity list's day headings and chart pop-ups give the full date and time, never "Today" or "Yesterday".
- **Clear board message:** the Devices page says "Nexternel can't find the software file for these boards" instead of "YAML missing".
- **A new dashboard's first section** is called "Section 1".
- **Extensions:** an extension with its own page keeps its settings there; the extra "Open … settings" button is gone.
- **Map panel:** the "Not updating" warning matches your Look.
- **Backups now include people's email addresses** (used for warnings and the unlock link), and a restore puts them back.
- Tidier inside: old parts nobody used are removed.

## V5.4.8 — 21/11/2026

- **Settings → System looks like every other page:** the tabs sit at the top of one card and are easy to see, and nothing sits in boxes of other colours.
- **Messages match your Look everywhere:** "Everything is running", warnings and errors are drawn like the rest of the page, with a coloured symbol and edge instead of a dark coloured box. The GPS Tracker page is tidier in the same way.
- **The Look tiles appear straight away,** also on slower computers.
- **The two panels in each Look tile** are drawn at their normal size, like on a dashboard.
- **Button style tiles** show just the button, a little bigger, in smaller tiles. Point at it to see what it does.
- **The Appearance preview keeps the same size** when you switch between Looks.
- **HUD pack 1.11.1** is needed for the HUD Look tiles to show every detail.

## V5.4.7 — 21/11/2026

- **Every choice looks the same way:** short word choices (like Light / Dark / Automatic) are buttons in your Look's style with the chosen one filled; choices with a picture are all the same tile.
- **The Appearance preview shows a real showcase:** heating, a light, a gauge, a chart, the weather, power, energy and blinds.
- **Appearance is tidier:** Cancel and Apply sit in a small box at the top right, the Look tab shows its pictures straight away, and button styles show one button each.
- **Heating panel in HUD:** the − and + buttons are back either side of the dial.
- **Weather** fills a tall, narrow panel.

## V5.4.6 — 21/11/2026

- **Appearance → Look shows the real thing:** each Look and each button style is shown drawn in that style, in your colours, instead of a description.
- **The Appearance preview** uses normal-sized panels, like a real dashboard.
- **Nexternel Anywhere has its own logo** in the menu: the Nexternel planet with a satellite on its orbit.

## V5.4.5 — 21/11/2026

- **The Appearance preview now shows a real dashboard:** a section with real panels (clock, readings with status lights, a gauge, light switches) in exactly the look being chosen, with sample readings. It also shows a wall screen's own look properly.
- **Wall screens:** when Light effects is on, Appearance says the background effect is not shown on the wall screen.
- **Tabs keep their words in every look.** In HUD with some button styles, tabs showed as empty filled boxes.
- **HUD Glass:** Delete buttons are easier to read (HUD pack 1.10.1).

## V5.4.4 — 18/11/2026

- **App settings has a Back button** at the top.
- **Check for update** in App settings no longer makes the page flicker.
- **Update details are calmer:** the long build log no longer shows warnings meant for Nexternel's makers. Those checks are now done before each release.

## V5.4.3 — 18/11/2026

- **The menu's bottom is simpler:** Nexternel Anywhere, App settings and Sign out. Your name, role and Nexternel's version are in Settings (Users → My profile, and System).
- **Nexternel Anywhere** shows a small coloured square, with the state written under its name: Connected, Connecting…, Not connected or Switched off. Pressing the square says why.
- **App settings → Home address** shows the address this app opens in its own box, with the house icon.

## V5.4.2 — 18/11/2026

- **The menu is tidier on phones and tablets.** At the top is Nexternel: Dashboards, Areas, Devices, Extensions and Settings. At the bottom: who is signed in, Nexternel Anywhere, **App settings** and Sign out. Phones and tablets now show the same menu.
- **App settings** is new (only in the app on a phone or tablet): the app's version and Check for update, **Keep the screen on while Nexternel is open** (for a tablet used as a room's screen; needs app 1.0.5), and which home the app opens, with Change home. A dot shows on App settings when an app update is ready.
- **Device pages show full dates**, like "Wednesday 18 November 2026, 10:37", instead of "Today".
- **Status light "three dots":** only the lit red dot blinks now.
- **"Switching…"** no longer flashes for a split second when a device answers just after the wait.
- Nexternel no longer assumes it is at home: setup asks for "the Wi-Fi your devices will use", and the Addresses card speaks of Nexternel's own network.

## V5.4.1 — 18/11/2026

- **Zherodius devices work in Nexternel.** Devices → Add device → Search this network finds them. Press Add, type the pairing code shown on the device's own page, and choose an area. Its switches and readings are then ready for your panels.
- **Changes made on a Zherodius device show by themselves**, and Nexternel talks to it directly and securely, with no message service in between. A switch answers in a fraction of a second.
- **The device page of a Zherodius device** shows its software version, serial number, address, Wi-Fi signal and last restart, with a link to its own page.
- **A new device can replace an earlier one** with the same name. Its panels, names, icons and limits keep working.
- **The Add device window** stays open if you click beside it, starts fresh each time, and only lists devices Nexternel can control. After pairing, it shows what came in.
- **Switches and controls from extensions** (such as Nest heating) now work like your boards. A press only counts once the device confirms it, and every change goes into the Activity log.
- **When an extension stops**, its devices show Offline at once and their values show as not current.
- **Octopus:** when Nexternel cannot read your meter, its readings show as not current until the next good reading.
- Fixed: a board that had been unplugged could show Online after a press.

## V5.3.37 — 15/11/2026

- **Nexternel Anywhere has its own place in the menu:** Extensions → Nexternel Anywhere. It used to be hidden in Settings → System → Addresses.
- **Your home's name is its Nexternel Anywhere name**, and it shows in the browser tab. The separate home name and Settings → Home are gone. Without Anywhere, the browser tab says "Nexternel".

## V5.3.36 — 15/11/2026

- **Settings → Home** is new, and first in the Settings menu. Your home's name is set there now.
- **Wi-Fi for your devices** has moved to the Devices page: press **Wi-Fi for devices**, next to Add device.
- Settings → System → Overview now starts with whether everything is running.

## V5.3.35 — 15/11/2026

- **Three new ready-made themes:** Fuchsia (bold pink-purple through glass), Moss (deep olive green) and Mono (black, white and grey, no colour). Warm Linen is gone.
- The readings colour of every theme was chosen again, so no two themes look alike.
- **The theme you've picked is easy to see:** it has a ring in its main colour and a tick before its name. The other choices in Appearance, such as Light, Dark and Automatic, are marked the same way.

## V5.3.34 — 15/11/2026

- **New ready-made themes:** Midnight Blue, Aurora, Emerald, Ocean, Warm Linen, Ember and Ruby. Each one comes in Light and Dark. Picking a theme keeps your Light, Dark or Automatic choice, which now sits right under the themes in Settings → Appearance → Theme.
- Each theme has its own colour for readings such as temperatures, so the themes no longer look alike. Green, amber and red are kept for OK, Attention and Alarm in every theme.
- Forest, Control Room, Paper, Rose Glass and Sunrise are gone. If you used one, your screens keep their colours until you pick a new theme.

## V5.3.33 — 15/11/2026

- **New Add device window** (Devices → Add device): Search my home is at the top, and below it you pick what you have in your hand. Shelly and Camera work now. ESP32 board, Zigbee and Matter show as Coming soon.
- **Adding a brand-new Shelly** is a 4-step guide with no technical settings: power it on, join its Wi-Fi on your phone, give it your home Wi-Fi, and Nexternel finds it. You choose its name and area, and can switch it on and off once to check it works.
- Close the window halfway and it opens again at the same step.
- The old board-making window, the "ESPHome files not added yet" box and the old Shelly form are gone.

## V5.3.32 — 13/11/2026

- **The six dark ready-made themes each have their own colours:** Midnight Blue (blue, amber, teal), Ember (orange-red, gold, lilac), Ocean Glass (teal, blue, sea green), Aurora (purple, mint, pink), Forest (green, gold, sky blue) and Control Room (amber, sky blue, lime). Before, four of them started from blue and got almost the same second colours.
- If you already use one of these themes, pick it again in Settings → Appearance → Theme to get its new colours.

## V5.3.31 — 13/11/2026

- **GPS Tracker** (update the GPS Tracker extension to 1.0.6 too): if a tracker stops sending while driving, for example in a tunnel or with no mobile signal, the map now says "Signal lost while moving" after 3 minutes. It no longer shows the car as still moving at its old speed.
- Extension panels now use the extension's name and plain words: an empty panel says, for example, "The summary appears here when AI Assistant writes it", a missing one says "Extension unavailable", and the Edit button says "Edit this panel".

## V5.3.30 — 13/11/2026

- **GPS Tracker** (update the GPS Tracker extension to 1.0.5 too): the map moves the moment a new position arrives, at most a few seconds after the tracker sends it (it used to be up to about 1½ minutes behind). The route line follows the car from the start of each journey instead of appearing several minutes later.
- Every extension panel on a dashboard now updates as soon as its extension has something new, without waiting.
- **Ready-made themes look clearly different:** each has its own background (navy, deep green, plum, warm brown…), and the second and third colours are bright and clear instead of olive or brown. This also applies when you choose your own colours.
- The theme "Nexternel" is now called **Midnight Blue**. If you use it, nothing changes.

## V5.3.29 — 13/11/2026

- Devices → Add device is a new window. **Search my home** looks for devices on your home network and puts them in groups: ready to bring in, cameras and doorbells, also on your network, and already in Nexternel. You can still add one yourself.
- **Bring in Shelly switches** (older and newer kinds) with one tap. If the switch has its own password, Nexternel asks for it.
- **Bring in ESP boards that are already on your Wi-Fi:** Nexternel makes the software for known board kinds and puts it on over Wi-Fi. A board locked by another system is refused, and nothing on it is changed.
- A camera that Search my home finds opens the camera form with its address filled in.
- **Wi-Fi for your devices** is now set on screen: in the setup steps for a new home, in Settings → System, and asked for when it is missing. No more editing a file.
- Nexternel checks its own home address every 5 minutes, so devices are never pointed at an old address after a router change.

## V5.3.28 — 10/11/2026

- New homes are set up on screen, step by step: welcome, terms of use, your account, your home (name and town for the weather), your colours, and a last page with the addresses to save and what to do next. The install itself now shows a few short steps instead of pages of technical text.
- Password rules show as ticks while you type.
- Weather panels: choose the place by typing a town or postcode and picking it from a list. No more latitude and longitude.
- Settings → System: give your home a name; it shows in the browser tab.

## V5.3.27 — 10/11/2026

- New homes start clean: no made-up areas, and the owner's own name instead of "Administrator".
- The password hint on the first setup screen now gives the real rule (at least 12 characters); all password hints and checks use one shared rule.
- Devices: the Octopus line now says Not set up, Switched off, Working, Needs attention or Couldn't check — it no longer says "Working" when Octopus was never set up. A confusing warning that every new home showed is gone.
- Backup page: plain words instead of a folder path.

## V5.3.26 — 10/11/2026

- Dashboards now sit in the middle of wide screens (side menu folded, zoomed out, or a big monitor) instead of on the left with an empty gap on the right. Smaller screens look the same as before.

## V5.3.25 — 09/11/2026

- The secure connection now sends the standard browser-safety instructions on every page, at home and through Nexternel Anywhere: they stop the dashboard being hidden inside another site, stop the browser guessing a file's type, pass on less of the address when you leave, and drop the server's name from replies. Nothing on the dashboard changes. (From a security review of the whole setup.)

## V5.3.24 — 09/11/2026

- The menu (phones, and the side menu): Nexternel Anywhere shows the Nexternel logo in its light's colour — green working, orange connecting, red needs a look, grey off — with "Nexternel Anywhere" and the word beside it. In Nexternel for Android the home's address is under it on its own line, never cut short.
- Nexternel for Android: "This phone", Check for update and Change home moved to the bottom of the menu, above Sign out (they are rarely needed).

## V5.3.23 — 09/11/2026

- Settings → System is in tabs instead of one long page: Overview (whether everything is running, version and updates), Addresses (how to open Nexternel at home, and Nexternel Anywhere), Activity, and Help & troubleshooting.
- Activity is now a tab of System, so the Settings menu is shorter: Appearance, System, Users, Notifications, Backup & Restore. Old links to Activity open the new tab.
- Devices → a device's Overview no longer repeats its drop-outs and updates (they are on Troubleshooting). Instead, only when something needs doing, a "What to do" box says what is wrong and what to do — for a board that is not answering, including how to set it up again with a USB cable after moving Nexternel to a new computer.
- The Devices list is drawn as a list: each area is one box with its name above it and a thin line between its devices.
- Backup & Restore no longer has "Device files for USB flashing": Install with USB on the board's own page does the same, and more simply (Nexternel builds the board's software for this server itself).

## V5.3.22 — 09/11/2026

- Readings no longer show 0 or "—" for a while after an update. Nexternel now keeps the latest readings (every half minute, and when it stops) and puts them back when it starts, each with the time it really arrived; when a board's last message comes back from the message service, a reading Nexternel already holds stays current instead of being hidden until the board sends again. A reading older than 3 minutes still shows as "no recent reading", as before.
- A gauge with no reading shows "—" with the needle at rest, like every other panel, never a made-up 0.
- Users → Edit: a person's account shows only its account details (name, role, password, email). Each person sets their own look and bell in Settings → Appearance and Settings → Notifications. A wall screen account has Appearance, Wall display and Notification bell.
- The wall screen switch now stays on: a wall screen saving its own look no longer undoes the wall settings an administrator set (an older page left open on the screen did that).
- The menu's Nexternel Anywhere line is a plain line, not a button: the Nexternel logo, "Anywhere", its light and a short word.

## V5.3.21 — 09/11/2026

A tidy-up of every page on the computer, so the same kind of thing looks the same everywhere.

- Tabs sit together in one shaded bar with a thin line between them; the open tab is filled softly in your main colour. They no longer look like loose words.
- Buttons: one size everywhere, Cancel always before Save, every Add button has a +, every Delete or Remove has a bin. A button you cannot press yet keeps its look, only faded (not a grey block).
- Choice boxes (Panels across, Panels per row, Text size…) are the same size as the buttons beside them.
- Every page starts the same way: the title and one line about the page on the left, its main buttons on the right.
- Users: Add user and Edit user are one window with the same tabs (down the side) and the same fields in the same order. New switch "This account is for a wall screen": only those accounts show Appearance and Wall display; people set their own look in Settings → Appearance. If you have a wall screen account, turn the switch on once under Users → Edit. The list of people has a heading and shows Person or Wall screen instead of colour codes. My profile fields are a comfortable width.
- Roles: no more "Slug": the name used inside is made from the role name. Plain words for every permission.
- Edit area opens in the middle of the screen like Device settings (side panels are only used while editing a dashboard).
- Editing a dashboard: the resize corner is a little smaller, so it covers less of the panel's buttons. The dashboards menu keeps its normal look; dashboards are put in order under Dashboard settings → All dashboards, as on phones.
- Backup & Restore: backups are a short list, one line each. "Include sensor history" is a switch in both places. "Back up to a file" and "Restore from a file" have their own headings.
- Cameras on dashboards show two small buttons (sound, full screen) instead of the browser's video bar, and plain messages while they start.
- Devices: the list and the details fill the screen, without a second half-hidden scroll. Cameras say "In use". The not-yet-added files count readings and switches.
- Manage extensions: the All / Features / Looks filter uses round pills like Activity, and Free / From a file are quiet grey labels instead of orange.
- Add a panel: extension panels each have their own picture (conversation, text, map).
- GPS Tracker: its page title and headings match the other pages. The Areas tab is now called Places (the places that give an alert when a tracker arrives or leaves), so it is not mixed up with the Areas of your home. Update GPS Tracker to 1.0.4 in Extensions → Manage extensions for the same word in its own texts.
- Notifications: all choice boxes are the same width.
- Fixed directions that still pointed to "Settings → Extensions" (now Extensions → Manage extensions).
- Appearance → Colours: "Background effect colour" only shows while a background effect is on.

## V5.3.20 — 09/11/2026

- Charts: the pop-up when you touch or point at a moment on a chart stays inside that chart, at its top beside your finger. It no longer lands on other panels below, or out of sight under the dashboards row on a phone. It shows the time (with the day when it is not today) and the value with its unit, written as the chart's axis writes it.
- The menu shows Nexternel Anywhere with its light (green working, orange connecting, red needs a look, grey off), for people who may see system settings, once Anywhere is set up. Pressing it opens Nexternel Anywhere in Settings → System.
- This phone (in the menu): the home address has a small house in front instead of the word "Home:", so the address fits beside Change.

## V5.3.19 — 09/11/2026

- Phones with the bell switched off (Settings → Notifications → When the bell shows → Never): new messages put a small dot on the menu button at the top right, in the colour of the most important one, and the menu has a Messages button with their number that opens the list.
- The list's Clear all looks like a button.

## V5.3.18 — 09/11/2026

- Phones: the dashboards row at the bottom fades softly at an end where more dashboards are hidden, instead of showing half a button, so it is clear you can slide it.

## V5.3.17 — 09/11/2026

- GPS map panel: the tracker's name, state and last report are one slim line along the bottom edge of the map (for example "DAMN GPS · Parked · 5 min ago"), so the label no longer covers most of a small map.
- GPS Tracker page on phones and tablets: the Live map fills the screen down to the bottom, with no empty space under it.

## V5.3.16 — 09/11/2026

- Phones: the menu at the top right is narrower, so more of the page stays in view.
- Settings on phones and tablets: no more row of page buttons at the top (it slid sideways and cut the names); every Settings page is in the menu under Settings.
- Settings → Appearance: the Layout choice (side menu or top menu) is not shown on phones, where the menu is always behind the button at the top right. Its description no longer uses the word "app".
- Settings → Notifications: "Where it sits" is not shown on phones, where the bell is always in the top bar.
- Settings → Users on phones: one card per person (name, can sign in, role, Edit) instead of a table that ran off the screen. The Edit button looks like a button.
- Backup & Restore: every backup has Download and Restore buttons with their words, and Delete apart from them at the right.

## V5.3.15 — 09/11/2026

- Phones: every gauge is at most half the screen wide, so gauges sit two side by side, also those made 4 squares wide on a computer (which used to fill the whole phone screen). Computers and wall screens keep their layout exactly as arranged.

## V5.3.14 — 09/11/2026

- Editing a dashboard on a phone: every button has its words. At the top, the dashboard's name with Save and Cancel, and under it Add section and Dashboard settings; in each section, Add panel and Section settings on a line of their own.
- Editing on a phone, the dashboards row at the bottom stays a plain row (no grips, arrows, + or cog). Add dashboards and put them in order in Dashboard settings → All dashboards.
- Phones no longer show a panel's resize corner (it sat on top of switches, and a size changed on a phone also changed the computer's layout). Panel sizes are set on a computer or a wall screen.
- Short panels (one square high) keep their move grip and pencil on the name's line while editing, so their content still shows.

## V5.3.13 — 09/11/2026

- Phones: the menu (button at the top right) is now solid, so the dashboard no longer shows through it, and has a close button at its top right. A swipe to the right also closes it, as does a tap beside it.
- This phone (in the menu, inside Nexternel for Android): shows which home the phone opens ("Home: …") with a small Change button on that line. Change home no longer sits beside Sign out; it still asks first.
- Inside Nexternel for Android the page no longer zooms with two fingers, so the dock always stays on screen. For bigger text use Settings → Appearance → Text size, or the phone's own text size.
- The glow round a lit status light is no longer cut off under the panel name.

## V5.3.12 — 09/11/2026

- Panel names get the whole first line of the title: a status light now sits at the end of the line under the name (the area), slightly smaller on phones and in narrow panels so it is never cut off, so names like "Kids Room Temperature" are no longer cut to a few letters. While editing a dashboard, the move grip and the pencil have a line of their own above the name.
- Gauges on phones: a gauge that used to fill the whole screen width is now half as wide, so two sit side by side. On needle gauges the number always sits below the furthest point the needle reaches, so the needle never runs through it.
- Charts with no readings say so in the middle of the chart, for the chart's own period ("No readings in the last 24 hours"), instead of a small "No data" in the corner.
- The calendar always fits its panel: the weeks share the panel's height and the text gets smaller if needed, so the month no longer slides up and down inside its panel.
- Switches with a pressed-in track (such as the light switch with its little lights) have a faint edge round the track, so the switch shows its full shape even when the track has the same colour as the panel.

## V5.3.11 — 09/11/2026

- Phones: one row at the bottom of the screen, your dashboards (the dock, or the row at the top if you chose it). The menu with every page, This phone and Sign out is now behind the menu button at the top right, beside the bell.
- Tapping the Nexternel logo or name at the top takes you to the start dashboard.
- Change home (Nexternel for Android) now sits apart from the update button, beside Sign out, and asks first.

## V5.3.10 — 09/11/2026

- Phones have their own Dashboard menu choice (Settings → Appearance → Dashboards, kept on the phone): the Dock at the bottom, as before V5.3.8 (and the starting choice), or a Row at the top that now stays under the Nexternel bar while you scroll, so you can change dashboard from anywhere on the page.

## V5.3.9 — 09/11/2026

- Phones keep their own Appearance: what you change in Settings → Appearance on a phone stays on that phone, and your computer and tablet keep theirs. The page says so on a phone, with a button to use the same as your other screens again. The Dashboard menu choice (Dock, Top tabs, Right rail) is not shown on a phone, which always uses its row at the top.
- More → This phone (inside Nexternel for Android): the version, Check for update and, with Nexternel for Android 1.0.2, Change home.

## V5.3.8 — 09/11/2026

- Phones: the row of dashboards now sits at the top of the dashboard, so the bottom of the screen has only one row (Dashboards, Areas, Devices, Extensions, More). Slide the row to see all dashboards, or swipe sideways on the dashboard to move to the next one. The Dock, Top tabs or Right rail choice in Appearance is for bigger screens; phones always use this row.
- Only one dashboard can be the start dashboard. Restoring a backup onto a Nexternel that already had dashboards could leave two marked, and then one of them could not be opened from the dashboard row; Nexternel now repairs this by itself.

## V5.3.7 — 09/11/2026

- Nexternel for Android: More (on a phone) or the menu (on a tablet) now shows which version of Nexternel for Android you have, with a Check for update button. When a newer version is ready, the button says Update to … and one tap updates it. Shown only inside Nexternel for Android 1.0.1 or newer; get it from www.nexternel.com.

## V5.3.6 — 08/11/2026

- Nexternel can now be installed on your phone or computer from your Nexternel Anywhere address: the browser offers Install (or Add to Home screen). The Nexternel logo goes on your home screen, and one tap opens Nexternel full screen, without the address bar. Already added a shortcut before? Remove it and install again to get the full screen.
- When Nexternel cannot be reached (for example, no internet on the phone), you now see a page with the Nexternel logo and a Try again button instead of the browser's error page.

## V5.3.5 — 08/11/2026

- Nexternel Anywhere: your home now remembers its GPS port number (also in backups). If Nexternel Anywhere ever has to set your home up again, it asks for the same number back, so your GPS trackers keep working without a new text message.

## V5.3.4 — 08/11/2026

- Nexternel Anywhere → GPS trackers: most makes of tracker now work through Nexternel Anywhere, not only SinoTrack: Concox, Teltonika, Coban, TK103, GPS watches and tracker apps on a phone. They all use your same port number; Nexternel tells them apart by itself.
- Nexternel Anywhere → GPS trackers: the card now gives the server as a name (door.nexternel.net), so trackers keep working if the server ever moves. The number is still shown for trackers that do not accept a name.

## V5.3.3 — 08/11/2026

- Nexternel Anywhere → GPS trackers: the card now shows where your tracker should send its positions (server and your own port number), with the exact text message for a SinoTrack tracker and a Copy button.
- Nexternel Anywhere: names with swear words, slurs or hate words are no longer accepted.
- Nexternel Anywhere: the phone hint now says how to add the Nexternel shortcut to your home screen, on iPhone and on Android.

## V5.3.2 — 08/11/2026

- Already signed in? Opening the sign-in page (from a shortcut, a bookmark or a link) now takes you straight to your dashboard instead of asking for your password again.

## V5.3.1 — 08/11/2026

- Users → Edit user is tidy again: a wider window with four tabs (Account, Appearance, Wall display, Notification bell) and one Save. The appearance settings get their full width with the preview beside them, instead of squeezed into a narrow window. On phones it fills the screen.
- Buttons all look alike: choice buttons (like Plain / From my colours / Soft glow / Gradient) and red buttons (Delete, Unlock…) are now drawn by your Look like every other button, also in Glass, 3D and HUD.
- Appearance → Colours: Background now comes right after Mode, above Main colour.
- Appearance: the background effect hint names the Look tab (it said Style).
- Notifications: the "Report a device after" choice no longer presses against the line above it.
- Sign-in record (for finding faults): Nexternel keeps a short list of recent sign-ins and of sign-ins it turned away, with the reason, so we can see why a phone is asked to sign in again. In memory only, never any password, readable by an administrator.

## V5.3.0 — 08/11/2026

**Nexternel Anywhere**: open Nexternel away from home, on mobile data or any Wi-Fi, with the padlock, and with nothing to change on your router. It is a paid service (with its own licence, in Settings → Extensions); without it Nexternel works at home exactly as before.

- Settings → System has a new card, Nexternel Anywhere: choose your name (it says straight away whether it is free, and offers free ones when it is not), and your address becomes https://yourname.nexternel.net. One switch turns it on and off; a light says how it is (green: open from anywhere), and a QR code opens the address on your phone. On the phone, Add to Home screen makes Nexternel open like an app.
- The padlock ends at your home: Nexternel Anywhere passes the sealed connection on and cannot read it. Your home gets its own padlock certificate (Let's Encrypt), renewed by itself.
- Switches, readings and everything at home never depend on Nexternel Anywhere; if the internet is down, home works as always.
- Everyone coming in from outside counts as outside: the second check, the outside lock and the stronger password rules always apply, and the sign-in is only ever sent over the padlock.
- GPS trackers can reach your home through Nexternel Anywhere too, so no router changes are needed for them (each home gets its own tracker port).
- Changing your name: the old address stops at once; GPS trackers keep working without any change.
- Backups now include your Nexternel Anywhere name and key. After a restore it is switched off; one click turns it on again (so two servers never share one address).
- If Nexternel Anywhere ever loses track of your home, Nexternel sets it up again by itself within a few minutes.
- Help & troubleshooting → Restart now also restarts the Nexternel Anywhere link.

## V5.2.198 — 07/11/2026

- Second check (two-step sign-in), optional, in My profile: when you sign in from outside the home, Nexternel also asks for the 6-digit code from Google or Microsoft Authenticator on your phone. Someone who guesses your password still cannot get in. At home nothing changes.
- Setting it up on a phone: an "Add to my Authenticator app" button opens the app with Nexternel filled in, and the key can be typed in by hand (with the exact steps for Google and Microsoft, and a Copy button). On a computer, a QR code to scan.
- "Trust this phone" when signing in: that phone skips the code until it is removed in My profile, goes 90 days unused, or you use Sign out everywhere else or set a new password. Wrong codes count like wrong passwords (5 from outside lock the account from outside). Each code works once.
- Lost phone: the home's administrator can turn someone's second check off in Users (Edit). A code by email as a back-up comes with Nexternel Anywhere.
- Every account can now open My profile (Settings → Users), to change their own name, email, password and second check. Before, only administrators could reach it. Other accounts see only their own profile there.
- Safety updates of parts Nexternel is built on (the web server and two smaller parts).

## V5.2.197 — 07/11/2026

- Locked from outside: after 5 wrong passwords for an account from outside the home, nobody can sign in with it from outside until it is unlocked. Waiting does not undo it; only a right sign-in from outside starts the count again. While it is locked, even the right password is refused from outside, so it cannot be tested. At home it still works, so wall screens keep working.
- The bell warns after 3 wrong passwords from outside ("Someone outside is trying to sign in as …") and again when the account is locked.
- Users: a locked account shows "Locked from outside" and an Unlock button for the home's administrator. Accounts can have an email address (optional), for the warnings and an unlock link once Nexternel can send emails.
- Stronger passwords: new passwords need at least 12 characters, and the most common passwords are refused (also with numbers or signs added, like "Password1234!"). Existing passwords keep working at home; signing in from outside needs a password that meets the new rules.
- My profile: everyone can now change their own password and add their email address there.
- Cameras: the video now opens only for someone signed in to Nexternel who opened that camera. Before, anyone on the home Wi‑Fi could open the camera service directly, without a password, and see the list of cameras with their own passwords; that service could also be told to run commands. Now only the video itself passes, nothing else.
- The server's internal service ports (4000 for Nexternel's API, 1984 for cameras) are closed to the home network; only the server itself uses them. Screens reach everything through the normal address, so the sign-in rules apply to every request. Camera and doorbell apps (for example the maker's own phone app) are not affected: they talk to the cameras or recorder, not to the Nexternel server.
- A role change in Users applies at once (before, a signed-in screen kept its old role for up to 15 minutes). "Sign out everywhere else" and a new password also end the passes for ESPHome and camera video.
- Version numbers: the middle number now counts major updates that bring new features (it used to stand for hardware). The next one, Nexternel Anywhere, will be V5.3.0.

## V5.2.196 — 07/11/2026

- Signing in is safer, ready for Nexternel Anywhere. After 5 wrong passwords from the same place, each new try has to wait (30 seconds, then longer each time, up to 15 minutes). Before, every screen counted as the same visitor, so one person guessing could block everyone.
- From outside the home only: after 10 wrong passwords for one name within an hour, signing in with that name from outside pauses for 15 minutes and the bell says so. At home it always still works, so nobody outside can lock you out.
- My profile has a new button, Sign out everywhere else: every other screen signed in as you has to sign in again, this one stays signed in. A new password does the same, and so does switching an account off in Users.

## V5.2.195 — 07/11/2026

- Maps: the route a tracker took is drawn in its own bright magenta with an outline, instead of the Look's main colour, so it no longer disappears among orange or blue roads, on light and dark maps.

## V5.2.194 — 07/11/2026

- Phones and tablets: one menu. More in the bottom bar now shows who is signed in and has Sign out; the ☰ button at the top is gone while signed in (it stays when nobody is signed in, for Sign in).

## V5.2.193 — 07/11/2026

- Tablets held upright and screens just too narrow for the whole dashboard: panels keep about the size they have on a laptop, instead of each one filling the width. A screen a little narrower loses two squares across, not half of them. Phones are unchanged.
- Boards: a board given other software (for example installed with a USB cable) no longer keeps showing as up to date because of its last message from before. A board counts as up to date only while it keeps saying which software it runs (every minute), so Update boards no longer skips it.

## V5.2.192 — 07/11/2026

- Phones: the dock is back, in one row you slide left and right with a finger; the open dashboard sits in the middle and Dashboard Options stays at the end.
- Phones: Extensions in the bottom bar opens a list of its pages instead of jumping to the first one. In More and the ☰ menu, Settings and Extensions open their list of pages.
- Status lights: power readings start with limits (keep an eye on it above 1 kW, act now above 3 kW; no bell until you choose). A reading without limits shows no light, and its empty "set limits" light appears only while editing the dashboard.
- History charts fit their readings, so a room going from 21 to 23 °C shows as a real rise. A range you set yourself is kept; bars still start at zero.

## V5.2.191 — 07/11/2026

- Gauges: the numbers round the dial are tidy, evenly spaced steps close to the arc, in kW once watts reach a thousand (0, 1, 2 … 5). Small gauges show fewer numbers but never skip unevenly. History charts say 1kW, 2kW instead of 1000W.
- Calendar: the whole month always fits its panel, six-week months too, with no scrolling.
- Cameras: on a phone the cameras of a panel sit under each other at full width; on a tablet two side by side. The panel grows to hold them.
- Phones: no floating dock any more, so panels have the whole screen. Dashboards in the bottom bar opens all your dashboards, a sideways swipe moves to the next or previous one, and the Dashboard Options cog sits in the top bar.

## V5.2.190 — 06/11/2026

- One word for one thing across Nexternel. Plugin, Add-on, Widget and Capability are gone from the screen: anything you add to Nexternel is an Extension.
- One Extensions button in the side menu: it holds each extension's page and Manage extensions, which replaces Settings → Extensions.
- Looks: Appearance and Manage extensions now say Look for Standard, Glass, 3D and HUD.
- Area is the word for parts of your home. The Rooms panel is now the Dashboard Menu panel.

## V5.2.189 — 06/11/2026

- Heating panels turn orange while the heating is actually running, on full and one-line panels.
- The side menu no longer grows with each extension: extensions with their own page sit inside one Extensions button. GPS Tracker is there now.
- Nest Heating has no side menu button any more. Open it from Settings → Extensions.

## V5.2.188 — 06/11/2026

- New gauges start smaller: a quarter of the width and two rows high. Gauges you already have stay as they are.
- Pressing + or - on a heating panel now lands on a neat half degree straight away.
- nexternel.com has a privacy page.

## V5.2.187 — 06/11/2026

- New Nest Heating extension: control a Google Nest thermostat from a heating panel. A guided page takes you through Google's one-time setup, step by step. Google charges a one-off US$5.
- Heating panels show Eco. While Eco is on, the temperature is locked and the panel says Eco.
- Pressing + or - several times now sends only the final temperature, once you stop pressing.
- Devices that work through the internet have a small cloud mark on their panel.

## V5.2.186 — 06/11/2026

- GPS Tracker: the Bell section is gone from the Settings tab. Bell choices stay in Settings → Notifications.

## V5.2.185 — 06/11/2026

- GPS is now called GPS Tracker, in the side menu and on the Extensions page.
- GPS Tracker has a new Settings tab holding all its settings in one place: map colours, speed units, route, speed limit and quiet hours. Areas have their own tab. Update the extension to see these changes.
- An extension with its own page now keeps its settings there; Settings → Extensions has a button that opens them.
- Extensions: an open extension has a Close button, Remove is always visible, and Settings, Permissions and Activity are proper buttons.

## V5.2.184 — 06/11/2026

- GPS map: the zoom you choose now stays while the map follows the tracker.

## V5.2.183 — 06/11/2026

- GPS maps can be dark or light: choose under Settings → Extensions → GPS tracking → Map colours.
- The tracker's dot on the map is green while moving and red while parked.

## V5.2.182 — 06/11/2026

- New GPS tracking plugin: see your car or other tracker live on a map, on your dashboard and on a new GPS page. Installing the plugin sets everything up, with no address or login to enter.
- GPS page: journeys for any day with a route and replay, reports for distance, driving time and top speed, areas that alert you when a tracker arrives or leaves, and alerts for speeding or moving during quiet hours.
- GPS history is kept for one month and older history is deleted automatically.
- Plugins can now offer map panels and pages of their own. Maps come from OpenStreetMap, so they need the internet.
- Fixed: a plugin panel could say "Plugin unavailable" until the page was reloaded.

## V5.2.181 — 06/11/2026

- New control panels for heating, air conditioning, dimmable lights, colour lamps, blinds and fans. Every panel keeps all its content and shrinks or grows with the panel.
- At the smallest size a control shows what it is, its value, a quick control and its switch. The button in the corner opens the complete panel.
- Colour lamps have White, even when the lamp has no separate white lights.
- Devices that connect through plugins can now use these panels, and heating can offer settings such as Comfort, Eco and Away.
- The room dock always shows every room: rooms shrink evenly, then move to two rows, and nothing goes off the screen.

## V5.2.180 — 05/11/2026

- Saving or checking a board's settings file from Devices no longer fails on a file that is fine.

## V5.2.179 — 05/11/2026

- A switch that gets no answer when pressed on is now cancelled. If the board reports it came on anyway, Nexternel switches it off again and says so in the Activity log.
- Presses with no answer are written in the Activity log.
- A board taken off the shared settings can stay quiet without being marked offline.

## V5.2.178 — 05/11/2026

- **Background effect tiles are true miniatures** of the real effect: the same look and crowding at a small size. In **Network (follows you)**, the tile reacts when the pointer is over it. The real backgrounds have not changed.
- **Background effect colour** now says **Main colour** and **Background colours**. "Accent" was another name for your main colour, not a separate setting.

## V5.2.177 — 05/11/2026

- **Appearance is easier to find your way around.** All colours are now together on the new **Colours** tab: Light or Dark, main, second and third colours, background and background effect colour. **Style** holds how panels and buttons are drawn, and background effects. **Theme** holds the ready-made themes only and says that picking one replaces your colours. No option was removed.
- **Apply and Cancel stay in one place** at the top of Appearance. They are greyed out until you change something, and no longer pop up at the bottom of the page.

## V5.2.176 — 05/11/2026

- **New: Wi‑Fi signal history** for every board (Devices → a board → Troubleshooting): the signal over the last 24 hours, 7 days or 14 days, how many of its reports arrived, and how often it lost the message service. A gap in the line means no report arrived.
- **Clearer connection messages:** a board that keeps losing touch and coming back no longer says two devices are probably using the same name. That message now appears only when the same name really comes from two different addresses.
- **"Its Wi‑Fi stayed connected" now says what it means:** the board stayed joined to the Wi‑Fi, but its messages were not getting through.
- **An old Wi‑Fi signal reading says so:** when a board's reports stop arriving, Devices shows when the signal was last heard.

## V5.2.175 — 02/11/2026

- **Restoring a backup says what opens it.** A backup the server made itself (**Back up now** or the daily backup) is locked with that server's **backup key** from its emergency kit, not with a password. When you pick such a file, the box now says **Backup key** and where to find it. A one-off backup you made with your own password says **Backup password**. A wrong key or password now says which one is needed.
- **After Back up now**, a note reminds you that this backup opens with the server's backup key, so keep the emergency kit. A backup that failed is now shown as failed, not in green.
- **The message service (MQTT) reconnects by itself after its login changes**, for example after restoring a backup from another server. Before, Nexternel stopped trying after one refused login and showed "MQTT broker is not connected" until the services were restarted.
- **Restoring a backup no longer switches ESPHome on.** After a restore, ESPHome is restarted only when it was already running. A restore on a system without ESPHome no longer ends with "MQTT broker is not connected".
- **Sign-in passes are no longer written in the server's request log.**

## V5.2.174 — 01/11/2026

- **Board updates only when something changed for that board, and you see why.** "Update ready" now says the reason, for example "the shared board settings changed (emergency Wi-Fi hotspot, new in V5.2.168)" or "its settings file was changed (1 Nov, 17:46)". With no reason, there is no update.
- **A newer ESPHome on the server alone no longer asks for board updates.** The board's own settings decide.
- **Editing an explanation in the shared board settings never asks for board updates.** Only real setting changes count.
- **Who started a board update** is shown while it runs ("Started by … at …") and in the Activity log. Nexternel never updates boards on its own.

## V5.2.173 — 01/11/2026

- **A sensor that stops answering is now shown clearly.** When a board is online but cannot read its sensor (loose wire, wrong pin, failing sensor), its readings no longer stay empty, and a gauge no longer shows 0. They now say **Sensor not answering**.
  - **Devices:** the board shows **Sensor not answering** and is counted under **Needs attention**. **Board health** names the sensors that are not answering.
  - **Activity log:** one line when a sensor stops answering, and one when it reads again.
  - **Bell:** a warning after the same wait as for a device that went offline (one message per board), and a message when it reads again.

## V5.2.172 — 01/11/2026

- **Panels per row.** In a section's settings (while editing a dashboard), choose **2, 3, 4, 5 or 6** panels per row: every panel in that section gets the same width and they line up in neat rows, with no gap at the end. Heights stay as they are, and you can still resize panels afterwards. A choice is greyed out when it would make a panel narrower than it can be (a history chart needs at least the width of two standard panels).
- **Finer resizing.** Dragging a panel's resize corner now moves in smaller steps (a sixth of before), so panels can be sized more precisely.
- Your dashboards look exactly as before: every saved panel size is converted once, automatically, to the finer steps (also when a backup is restored, and when updating from any older version).

## V5.2.171 — 01/11/2026

- **New sign-in screen.** It now fills the whole screen: a welcome side with the logo, and the sign-in box beside it (stacked on a phone). The welcome side shows the background and effect last chosen in Appearance on that device; on a new device it shows the standard Nexternel look. The sign-in box always stays plain and easy to read.
- **Show password** button (the eye) in the password box.
- **Keep me signed in on this device** — untick it on a shared computer and you are signed out when the browser tab is closed.

## V5.2.170 — 01/11/2026

- **Nexternel has its own logo** — a hexagon planet with its ring. You see it in the menu (in your Appearance colours), in the browser tab, as the icon when you add Nexternel to a phone's home screen, and on the sign-in page.

## V5.2.169 — 01/11/2026

- **Fixed: switches flashed "Switching…" for a moment** between Off and On. A switch now goes straight to its new position when the board answers quickly; "Switching…" only shows when the board takes longer than half a second.

## V5.2.168 — 01/11/2026

- **Every board now has an emergency Wi‑Fi hotspot.** If a board cannot reach your Wi‑Fi (new router, changed password), it opens its own Wi‑Fi; join it from a phone and choose your Wi‑Fi again. Its name and password are in **Devices → a board → Advanced**. Boards need one update (**Update boards** on Devices).

## V5.2.167 — 01/11/2026

- **Activity log is easier to read.** A switch that the board turns on and off by itself all the time (for example a sensor that measures in turns) now shows one line an hour saying how often, instead of hundreds of lines.
- **Clearer connection messages.** A board that lost touch for a moment and came straight back no longer suggests that two devices share a name; that warning now only shows when it really looks like it.

## V5.2.166 — 01/11/2026

- **Fixed: after installing V5.2.165, Settings → System → Updates still offered it.** The update itself was installed; only the version number shown by the server was not raised. This can no longer happen — a release now stops when the two numbers differ.
- **Appearance:** the Cancel / Apply bar now stays on the Appearance page instead of following you to every page. If you leave with changes not applied, Nexternel asks: **Stay here**, **Don't keep** or **Apply and continue**.

## V5.2.165 — 01/11/2026

- **New Right rail:** it now works just like the Dock, standing up on the right — the room under the pointer grows and its name shows beside it. No more fold button; the rail always stays slim.

## V5.2.164 — 31/10/2026

- **New: built-in connection troubleshooting.** When a device loses its connection, the Activity log now says why, in the message service's own words — for example that the board stopped answering, or dropped the connection without saying goodbye.
- Boards now report how long their last break lasted, which Wi‑Fi access point and channel they use, and their own warnings (Troubleshooting → Board health). They also send less routine traffic than before. Each board needs one update (**Update boards** on Devices).

## V5.2.163 — 31/10/2026

- **Fixed: switches that did not turn on or off.** A switch now waits for the board to confirm and shows "Switching…" meanwhile. If the board does not answer within a few seconds, it shows "No answer from …" and goes back to the real position — the dashboard no longer shows a switch as on when the relay is off.
- The Activity log shows who pressed each switch.

## V5.2.162 — 31/10/2026

- **New Appearance page:** five tabs (Theme, Style & colours, Background, Text, Dashboards) instead of one long page, with the preview staying in view. Each background effect shows a small moving picture, Text size comes first, and the fonts are shown in their own letters.
- **Apply and Cancel:** Appearance changes show straight away but are only kept when you press **Apply**; **Cancel** puts everything back. The bar stays visible on every page until you choose.
- The brand logo upload is removed; Nexternel will use its own logo.

## V5.2.161 — 31/10/2026

- **Tabs now look like tabs** everywhere (an underline under the chosen one, no box), so they are never mistaken for buttons.

## V5.2.160 — 31/10/2026

- **Fixed:** after V5.2.159 the boards did not show that the health report was waiting for them. When an update changes the shared board settings, Nexternel now prepares the new software for every board by itself (Devices shows the progress) and then offers **Update boards**.

## V5.2.159 — 31/10/2026

- **New: board health report.** Every board sends one small report a minute — how long it has been running and why it last restarted (for example a power dip or a crash), its Wi‑Fi strength, how often it lost Wi‑Fi or the message service, and its free memory. See it on the device's **Troubleshooting** tab, with **Check now** to ask the board straight away. Restarts and their reasons appear in the Activity log. Each board needs one update to start sending it.

## V5.2.158 — 31/10/2026

- **New: Activity log** (Settings → Activity, and on each device's Troubleshooting tab) — what happened in Nexternel, newest first: devices going offline and back, restarts, switches turned on or off and by whom, board updates, dashboards changed, and Nexternel's own events. Kept 30 days.

## V5.2.157 — 31/10/2026

- **Fixed:** dashboards made with New dashboard were only visible to the person who made them; every dashboard is now for everyone (wall screens and other people too).
- **Fixed:** a board that stops sending without saying goodbye is now shown offline after 3 minutes, instead of staying "online".
- Each device message is now handled once (it was received twice).

## V5.2.156 — 31/10/2026

- **The Devices page is redesigned:** one tidy list grouped by area with live values and one clear status word per device (never listed twice), quick filters, and a device page with Overview, Readings & switches, Troubleshooting (connection history, update details, technical details, Copy report) and Advanced. **Device settings** keeps only everyday choices: name, area, use this device, delete.
- Nexternel no longer looks for a board's settings file by a similar name — only the board's own linked file is used.

## V5.2.155 — 31/10/2026

- **Clearer button names everywhere:** every button now says plainly what it does (for example **Update boards**, **Reload from ESPHome**, **Install with USB**, **Reset name**), with the same wording and capitals throughout. A built-in check keeps it that way.
- **Fixed:** after updating, boards still showed "not known" — Nexternel now reads the software each board reports. No further board update is needed.

## V5.2.154 — 31/10/2026

- **Fixed:** Devices kept saying every board needed an update. Each board now reports which software it runs, and Nexternel only says "needs an update" when that differs from the newest build. Boards that don't report it yet show "Not known yet" — one update starts it.
- Notifications is now at the bottom of the Settings menu.

## V5.2.153 — 31/10/2026

- **New resize corner** for panels while editing: two triangles and a dot on a small square, drawn in your Appearance (its colour, corners and button style), replacing the round arrow button.

## V5.2.152 — 31/10/2026

- **Arrange your dashboards while editing:** every dashboard has a grip to drag it to a new place (also with a finger on a touch screen), and the open one has arrow buttons. Works the same in the tabs, the Dock and the Rail.
- **The same Cancel and Apply buttons at the bottom of every side menu** while editing a dashboard. Cancel puts back how it was when you opened the menu.
- **A new Add panel menu in three steps:** pick the kind of panel from picture tiles, then exactly what it shows from a clear list grouped by area with live values, then where it goes and how it looks.
- **The line under a panel's title is always the area**, worked out the same way for every panel, and you can choose it yourself (or hide it) in the panel's menu.

## V5.2.151 — 31/10/2026

- **Fixed:** after updating boards, Devices kept saying every board needed an update. Nexternel now has ESPHome itself do the update, so ESPHome always knows what each board runs, and a board that already runs the newest software is not sent it again.
- **Show details** for every board update: what went wrong in plain words, the errors ESPHome reported, and its full record to copy. The last 10 updates of each board are kept.
- A board whose Wi-Fi keeps dropping is flagged before updating, with the advice to use a USB cable.
- **Fixed:** the preview in the panel editor drew gauges and charts small in a corner; it now looks exactly like the panel on the dashboard.
- The red "act now" status light flashes quickly to catch the eye. "Traffic light dots" is renamed "Three dots".
- Switches have clear labels that no longer change when switched (for example "Show the name above the panels").

## V5.2.150 — 30/10/2026

- **Fixed:** updating ESP32 boards from Nexternel stopped with "does not match the source … used to generate cache". Nexternel now builds with exactly the same setup as the ESPHome page, and clears a board's old build files by itself when they no longer match.

## V5.2.149 — 30/10/2026

- **Update boards from Nexternel:** the Devices page shows which boards need an update, with **Update all boards**; each board also has **Update board**. Nexternel prepares the update, sends it over Wi‑Fi and waits until the board is back — no ESPHome needed.
- **Installing a new board with a USB cable** is a short three-step guide.
- ESPHome tools for experienced users are together under the device's **Advanced** tab.

## V5.2.148 — 30/10/2026

- **New dashboards** open ready to edit, with an **Add panel** button in their empty section, and you choose the icon when you add one.
- The **+** (add dashboard) shows only while editing.
- **Change the order of dashboards** by dragging them in the tabs, dock or rail while editing.

## V5.2.147 — 30/10/2026

- **Safer ESPHome page:** it now opens only from Nexternel (Devices → Open in ESPHome) for people allowed to change devices. Before, anyone on the home network could open it.
- **Boards that are quiet are shown as Online** (for example relay boards), not "No recent data".
- **Connection history** for each device: when it dropped out, for how long, its Wi-Fi signal and last restart (Devices → the device).
- **The bell reports a device only when it stays offline** for the time you choose in Settings → Notifications (5 minutes unless changed), and says how long it was gone when it is back.
- **Board settings:** Wi-Fi power saving off and two health readings. Boards take them when they are next installed.

## V5.2.146 — 30/10/2026

- **Dashboards:** the Dashboard Menu (tabs, dock or rail) stays visible while editing, with a **+** button to add a dashboard. Leaving a dashboard with unsaved changes asks whether to save them.
- **Settings → Notifications:** your notification bell (when it shows and where: top or bottom of the side menu, or with the dashboard tools) and which messages reach it.
- **My appearance** is now called **Appearance**.
- **Extensions:** Check for updates now covers everything installed.
- **System:** the troubleshooting tools open with a clear button under the title.

## V5.2.145 — 30/10/2026

- **Users** is now inside Settings, with Roles opened from the Users page.
- Fixed: saving a person in Users → Edit no longer resets their Auto light/dark and second and third colours.
- **The bell now tells you when Nexternel needs you:** a device went offline (and is back), device messages stopped working, the disk is getting full, or an automatic backup failed.
- "New version available" messages disappear once that version is installed.

## V5.2.144 — 30/10/2026

- **Settings menu:** Settings is now a proper fold-out group with an arrow. Its pages have their own icons and sit indented under it, and only the page you are on lights up.
- With the menu folded to icons, pointing at Settings shows its pages in a small pop-out list.
- The side menu is slightly wider, so page names fit on one line in every style.

## V5.2.143 — 28/10/2026

- **Settings** pages are listed under Settings in the side menu: My appearance, System, Extensions, Backup & Restore.
- **Extensions:** plugins and add-ons together in one place, each marked Feature or Style and Free or Paid.
- **System** is simpler: updates, addresses, one-line health check, and troubleshooting tools folded away.
- **Areas** look like dashboard panels, with icons, their devices listed, and drag to reorder.
- **Devices:** cameras are part of the device list; no more Cameras tab or Sync button.

## V5.2.142 — 28/10/2026

- HUD: the glowing-border status light is one glowing line along the panel's frame — no extra rectangle around the panel.

## V5.2.141 — 22/10/2026

- Panels with several readings keep their readings side by side on every screen, switching to a compact one-line form when short (no more cut-off lists on wall displays).
- Readings named from device ids are written properly: PM2.5, PM1.0, PM10, CO2…
- PM1.0 now has a status light out of the box.
- While editing a dashboard, opening or creating another one waits until you save or cancel.

## V5.2.140 — 22/10/2026

- Panels keep enough room for their content in every style, including HUD on phones.

## V5.2.139 — 22/10/2026

- **One set of text sizes everywhere,** following your chosen font; big values (temperatures, clock, gauges) all in your second colour.
- A proper **fold button** on each section; **grip dots** back on panels while editing.
- **Compact icon choice** (Change to open the list).
- **Moving a panel to another section:** pick the section in the panel's Edit panel.
- The dock and right rail match the side menu.

## V5.2.138 — 22/10/2026

- **All-new Appearance.** Pick a main colour and Nexternel finds a second and third colour that go with it (or choose them yourself); every text and button is checked to stay easy to read.
- **Ready-made themes** and a **live preview** in Settings → Appearance.
- **Mode: Light, Dark or Automatic** (follows your device).
- **17 built-in fonts** for every style, working offline.
- **Backgrounds made from your own colours.**
- Standard is solid and Glass is see-through — everywhere, consistently.
- Choosing a light glow background no longer switches you to Light mode.

## V5.2.137 — 22/10/2026

- The edit bar is now a proper bar across the top, matching the side menu, with the dashboard's icon.
- Each panel has a single **Edit** button; moving to another section and removing are in its Edit panel.
- Opening a side panel no longer shrinks or shuffles the dashboard.
- Status lights stay visible while editing; section edges are easier to see.
- The panel "Animations" choice only appears where something can actually move.

## V5.2.136 — 22/10/2026

- **Tidy, simple edit mode.** One bar at the top (Add section, Dashboard settings, Save, Cancel) that stays in view. Settings open in a **side panel** on the right while the dashboard stays visible: Dashboard settings (name, icon, panels across, all dashboards), Section settings (name, icon, width, position, delete), Add panel and Edit panel. No pop-up windows.
- Panels show their own names while arranging; drag them by the title; **Edit** and **More** (move to another section, remove) sit in the title.
- Panels no longer stick out past the right side of their section, and nothing moves when switching into edit mode.
- No more hint text, dotted line or empty space in edit mode.

## V5.2.135 — 21/10/2026

- **Glowing border status light:** a solid, thicker band that sits flush on the panel's edge — no grey rim or corners showing outside it. In HUD, the panel's own frame lights up in the status colour.

## V5.2.134 — 21/10/2026

- After an update, every screen (wall displays too) now loads the new version instead of an old copy.
- Less empty space under the dashboard when the Dock is used.

## V5.2.133 — 21/10/2026

- **Room menu is now called Dashboard Menu** (Settings → Appearance).

## V5.2.132 — 21/10/2026

- **Wall display:** half-height panels, the calendar and system information fit without a scrollbar.
- **Glowing border status light:** thicker, sits exactly on the panel's edge, no corners sticking out.

## V5.2.131 — 21/10/2026

- The page scrolls again with the mouse pointer on a panel; panel scrollbars only show while the pointer is on the panel.
- **New Right rail:** a floating menu on the right, centred, growing with the number of rooms; Dashboard Options sits apart at the bottom.
- **Top tabs** sit higher, in line with the menu title, and the Dashboard Options cog is a button like the tabs.

## V5.2.130 — 21/10/2026

- **All dashboards now show at most 5 panels across** — no need to create a new dashboard. To switch a dashboard to 4 across, use **Panels across** in the Dashboard Options bar.
- **Room menu:** choose Dock, Top tabs or Right rail. The Rooms panel is added like any other panel (Add Panel → Rooms).
- No empty gap above the dashboard with the Dock or Right rail.
- Half-height panels (switches, readings) now show all their content, also in edit mode.

## V5.2.129 — 21/10/2026

- **Rooms panel:** a new panel type (Add Panel → Rooms) that lists every room — put it anywhere, move and resize it like any panel.
- **Smoother dock:** rooms grow gently under the pointer and stay inside the dock; no empty strip above the dashboard; the Dashboard Options button matches the other buttons.

## V5.2.128 — 21/10/2026

- **Panels across:** in **Dashboard Options → Tab settings**, choose 6, 5 or 4 panels across for each dashboard — fewer means bigger panels (new dashboards start at 5).
- **Half-height small panels:** switches, single readings and status lists can now be made half the height of a standard panel.
- A little more space between panels.

## V5.2.127 — 21/10/2026

- **New room menu:** choose in **Settings → Appearance → Room menu** where your rooms are — a **Dock** at the bottom (new default; the room under the pointer grows, like on a Mac), **Top tabs** as before, a **Right rail** that folds away, or a **Rooms panel** beside the dashboard. Phones use the dock.

## V5.2.126 — 19/10/2026

- **Fixed:** status lights without limits keep the Look's shape; the glowing border of small boxes inside a panel no longer shows a square behind it.

## V5.2.125 — 19/10/2026

- **Status lights:** smaller in narrow panels so titles have more room; add-on Looks can give them their own shapes, and the glowing border follows the panel's own outline.
- **Glass:** dialogs and menus are frosted glass like the panels.
- Gauges keep a little more space from the panel edge.

## V5.2.124 — 19/10/2026

- **Autoscroll on wall displays:** panels with more content than fits slowly scroll down, pause and return to the top — switch it in **Users → Edit → Wall display → Autoscroll**.
- **Fixed:** a chart or gauge could show an error after its style was changed until the page was refreshed; charts now start fresh with a new style, and a panel that fails is drawn again when its settings change.

## V5.2.123 — 18/10/2026

- **Easier panel resizing:** the resize corner is now a clear round handle with an arrow; while you drag it near the bottom of the screen the page scrolls by itself so panels low on the page can be made taller; the size preview is striped in your accent colour so it stands out on any background.

## V5.2.122 — 18/10/2026

- **Fixed:** panels can be resized again in Dashboard Options.
- **Fixed:** a section bar you hide now stays hidden after saving (also on other screens). The option is now called **Section bar — Show / Hide**.

## V5.2.121 — 18/10/2026

- **Nothing cut off in small panels:** when a panel has more text than fits (small screens, large text), it now scrolls, and its bottom edge fades to show there is more — instead of cutting lines off at the top or bottom. Calendar rows no longer overlap.

## V5.2.120 — 18/10/2026

- **Sections without a title bar:** in **Dashboard Options**, switch off **Show section title** for a section to show just its frame around the panels — more room for the panels. Width, order and everything else stay as they are.

## V5.2.119 — 18/10/2026

- **Readable gauges and charts on every screen:** the small numbers round a gauge and on charts never get too small to read, and they follow Settings → Appearance → Text size. When there is not room for all of them, a gauge shows every second number instead of shrinking them.
- **Smaller screens keep your arrangement:** screens down to about 1024 pixels wide now show the dashboard as you arranged it instead of rearranging panels into fewer columns.

## V5.2.118 — 18/10/2026

- **Wall display settings:** in **Users → Edit → Wall display** choose, for the account a wall screen uses, which dashboard it starts on, whether it moves through the dashboards, the text size, the room buttons and light effects. The wall screen applies changes within seconds — nobody needs to touch it.

## V5.2.117 — 18/10/2026

- After signing in you return to the page you were opening (for example a wall display's Display mode address) instead of the home dashboard.

## V5.2.116 — 18/10/2026

- **Display mode for wall screens and tablets:** open **<your Nexternel address>/display** to show the dashboard alone, full screen, with larger text and lighter effects for small computers such as a Raspberry Pi. Optional: `?rotate=60` moves through the dashboards every minute, `?tabs=0` hides the room buttons. Details in **Settings → System → Addresses**.

## V5.2.115 — 18/10/2026

- **Changes show everywhere at once:** when you change a dashboard, your appearance, a device or anything else, every other open screen (another computer, a phone, a wall display) shows it within a second or two — no refreshing. After a Nexternel update, open screens switch to the new version by themselves.

## V5.2.114 — 18/10/2026

- **Bigger buttons with more space between them:** buttons, tabs and menu entries are a little larger and no longer sit cramped together — easier to use by touch and on wall screens. Looks with decorated buttons automatically get the extra room they need.

## V5.2.113 — 18/10/2026

- **Everything you can click looks like a button:** the side menu entries and all tab bars (for example Devices / Cameras) are now drawn as buttons, the chosen one filled.

## V5.2.112 — 18/10/2026

- **Button styles:** add-on Looks that come with several button styles let you choose one in **Settings → Appearance → Buttons**.

## V5.2.111 — 18/10/2026

- **Clock:** it now always uses the dashboard's font (Settings → Appearance), like every other panel; its own font setting is gone.

## V5.2.110 — 18/10/2026

- **Text size:** choose Smaller, Normal, Larger or Largest in **Settings → Appearance → Text size**. It applies to all text, for your account.
- **Clock:** its Font choices are clearer. Pick "Same as the dashboard" to follow the font chosen in Appearance.

## V5.2.109 — 18/10/2026

- **Fonts:** a Look's font now applies to all text — menus, labels, buttons, small text and charts — not only headings.
- **Font choice:** add-on Looks that come with several fonts let you choose one in **Settings → Appearance → Font**.

## V5.2.108 — 18/10/2026

- **Every button now looks like a button:** buttons that used to look like plain text (for example "Edit", "Remove", "Check for update") now have a visible outline, in every Look.
- **Settings → Add-ons:** the result of **Check for add-on updates** now appears right under the button.

## V5.2.107 — 18/10/2026

- **Settings → Add-ons:** the button is now called **Check for add-on updates** and tells you what it found — for example "Updated: HUD Looks to 1.5.2" or "All add-ons are up to date".

## V5.2.106 — 18/10/2026

- **Animations on/off:** in **Settings → Appearance** you can switch off the moving decorations of add-on Looks, and each panel can choose its own in **Edit → Look**.
- Groundwork for add-on Looks: they can now decorate the menu edge, the menu dividers, the line under the room tabs and the dashboard sections, always keeping clear of neighbouring parts. Nothing changes in Standard.

## V5.2.105 — 17/10/2026

- **Add-ons are ready:** with a licence key from Nexternel you can now install extra Looks in **Settings → Add-ons**.

## V5.2.104 — 17/10/2026

- Groundwork for add-on Looks: the last hand-made boxes in Settings, Devices and the Edit menus now follow the chosen Look too. Nothing changes in Standard.

## V5.2.103 — 17/10/2026

- **Tidier menu footer:** your name, role and version each on their own line, with a proper **Sign out** button and the menu-collapse button beside it. The letter in your picture circle is easier to read.
- Groundwork for add-on Looks: a Look now restyles every part of Nexternel (menu, top bar, buttons, cards, pop-ups, fields), not only the panels. Standard looks the same as before.

## V5.2.102 — 17/10/2026

- Groundwork for add-on Looks: a Look can now bring its own background, fonts and panel frames. Nothing changes on your dashboards.

## V5.2.101 — 17/10/2026

- **Add-ons (coming soon):** a new **Settings → Add-ons** page where you will enter a licence key from the Nexternel shop to install extra Looks and features. The shop is not open yet.

## V5.2.100 — 17/10/2026

- **Switch styles per panel, like gauges:** open a panel's **Edit menu → Look → Switch style** and tap the picture you want. In a panel with several switches, each switch can have its own style: open its options in the **Content** tab. The style choice in Settings → Appearance is gone.
- **Status lights per panel:** style, place, blink and now the **colours** are all in each panel's **Edit menu → Status light**. They are no longer in Settings → Appearance; panels keep the look they had.
- **Appearance:** smaller Light / Dark buttons with sun and moon icons, brighter soft-glow backgrounds, and six new light ones: Pearl, Sky, Mint, Peach, Lilac and Lemon. Picking a light one switches to Light mode so text stays easy to read.

## V5.2.99 — 17/10/2026

- **Switch styles.** Switches on your dashboards can now look 12 different ways: the classic toggle, a power button, a wall rocker, an ON / OFF pair, a tile that lights up, a lever, day & night, a cyber 0 / 1 block, a neon ring, turning gears, a 3D switch with a light, and a 3D big knob. Choose your starting style in **Settings → Appearance → Switch style**, and give any panel its own in its **Edit menu → Look**. The classic toggle stays the default.
- **Looks.** **Settings → Appearance** now starts with a **Look** choice for the whole dashboard: **Standard** (clean, solid panels, as before) or **Glass** (frosted see-through panels over a colourful background). This replaces the old "Panels: frosted glass or solid" setting, and your dashboard keeps the look it had. Switches follow the Look you choose. More Looks will follow.

## V5.2.97 — 15/10/2026

- **Tidier Edit menus with a live preview.** Every panel's Edit menu now shows a preview of the panel at the top, which changes as you edit, with three tabs underneath: **Content** (what it shows), **Look** (title, icon, layout and style) and **Status light**. A tab only appears when the panel needs it.
- Choosing an icon and changing a reading's limits now happen inside the menu instead of in separate windows.
- Panels from plugins can now be given their own title and icon too.

## V5.2.96 — 15/10/2026

- The notification bell's second position is now **next to the dashboard options** (the cog above your dashboards) instead of taking a column of its own at the right of the page. On other pages it stays at the top of the side menu.

## V5.2.95 — 15/10/2026

- **Calmer notification bell:** its number is coloured by the most important new message: your accent colour for information (such as a summary or an available update), amber for "keep an eye on it", and red only when something needs doing now.
- **Your bell, your way:** in **Settings → Appearance → Notification bell**, choose whether it shows always, only when there are new messages, or never, and whether it sits at the top of the side menu or the top right of the page.
- **Plugins:** for each plugin, choose which of its messages reach the bell (**Settings → Plugins → Permissions**): only important ones (the starting choice), all, or none. The AI assistant's morning summary now stays on its own panel unless you choose "all". Plugin messages are never red.

## V5.2.94 — 15/10/2026

- **Every panel that shows a number now has a status light.** Readings without limits yet, such as power or gas, show an empty outline; hover over it and it tells you to open **Edit → Status light** to set limits. Readings that haven't reported since Nexternel started show grey. (Before, these panels showed nothing although the Edit menu said the light was on.)

## V5.2.93 — 15/10/2026

- **Status lights when adding a panel:** the **Add Panel** window now has a **Status light** section, so you choose how the light looks while creating the panel. Readings without limits yet (such as power or gas) show a **Set limits** button right there, so any reading can get a light.

## V5.2.92 — 13/10/2026

- Panels such as **Weather**, **System information** and **Devices** now recover by themselves within seconds if the connection to the server drops for a moment (for example while Nexternel updates), instead of showing an error until their next refresh. The message they show meanwhile is in plain words and no longer cut off.

## V5.2.91 — 13/10/2026

- **Status lights:** readings now show a small coloured light: green when normal, amber to keep an eye on it, red when something needs doing, grey when there is no recent reading. Hover over it to see why. It only changes colour after a reading has stayed past a limit for a minute, so it does not flicker.
  - Sensible starting limits for temperature, humidity, CO₂ and fine dust; change them for any reading from the panel's **Edit** menu (**Status light → Change limits**) or from **Devices**. They apply wherever that reading is shown.
  - If a reading stays red for 10 minutes the bell lets you know (the minutes can be changed or switched off), and again when it is back to normal.
  - Choose the look (rounded rectangle, bar, dots or glowing border), where it sits, blinking and the colours in **Settings → Appearance**; each panel can have its own.
- Panels with several readings show each reading as its own small panel, each with its own light.

## V5.2.90 — 13/10/2026

- **Simple addresses at home:** open Nexternel at **http://nexternel.local** (or the server's number address) on any device at home. No certificate warnings and nothing to install. A secure address that every device trusts automatically is on the way.
- The Updates section shows when the last update was installed, without a separate OK button.

## V5.2.89 — 13/10/2026

- **Maintenance mode:** while Nexternel is updating or restoring a backup, a banner says so and settings, dashboards, devices and plugins can't be changed until it finishes. Lights and switches keep working. When an update finishes, the banner offers to reload the page.
- **Updates:** Nexternel looks for a new version every night at 01:15. The buttons are now simply **Download** and **Update**, and the update screen shows the step it is on.

## V5.2.88 — 12/10/2026

- **Secure connection (https):** Nexternel is now reached at `https://<your server>`, encrypted with its own **home certificate**. The old address with `:8080` forwards there automatically.
  - Each phone, tablet or computer trusts the home certificate once: **Settings → System → Secure connection → Download home certificate**, with short steps for iPhone, Android, Windows, Mac and Linux. Until then the browser shows a warning you can continue past.
  - Optional: use **your own domain** by adding its certificate there.
  - Needed later for voice commands from the browser.

## V5.2.87 — 12/10/2026

- **Update Nexternel from the screen:** **Settings → System → Updates** shows when a new version is available (Nexternel checks once a day and tells you in the bell), what is new, and **Check for update**, **Download** and **Update** buttons. Your settings are kept, a copy is saved first, and if anything goes wrong the previous version is put back by itself. No terminal needed.
- **Plugin panels:** plugins can add their own dashboard panels, drawn by Nexternel so they look like every other panel.
- **New official plugin: AI assistant** — ask questions about your home in plain words, get a morning summary, and hear about unusual readings, using an AI server on your own network, so your data stays at home. Install it from Settings → Plugins.

## V5.2.86 — 12/10/2026

- **Plugins:** add-ons that bring new abilities into Nexternel. Find them in **Settings → Plugins**.
  - Each plugin runs separately and can only do what you approve when installing it: add its own devices, see your readings, switch devices you choose, or post notifications. You can change this at any time.
  - Official plugins install with one click and are checked before installing; a plugin file from elsewhere can be installed after a clear warning.
  - Each plugin has its own settings page (passwords and keys are stored encrypted), an on/off switch, updates, and an activity list.
  - Plugin devices work on every panel and keep history, and backups include your plugins and their settings.
  - A **Practice plugin** lets you check that plugins work.
- **Notifications:** a bell next to the Nexternel name (top bar on phones) shows messages from plugins.

## V5.2.85 — 12/10/2026

- **One labelling rule for every panel:** a panel with one item names it in its title only; a panel with several items labels each item's tile the same way, with its icon and name at the top. Switches now show **On / Off** like a reading instead of drawing their own power symbol, and camera names sit at the top of their tile instead of floating over the video.
- An item's area is no longer repeated under its name when both are the same word.

## V5.2.84 — 11/10/2026

- **Update script:** no longer stops silently when a code folder is missing or when there is nothing to remove; if it ever stops, it now says which step failed. Scripts in the download can be run directly as `./scripts/update.sh`.

## V5.2.83 — 11/10/2026

- **Updating a server that was set up by copying files** (for example with FileZilla) now works cleanly: the first `./scripts/update.sh` removes leftover code files the new version no longer has, keeps a copy of the old code to put back if anything fails, and never touches settings, device files or backups.
- Every update also removes leftover files from Nexternel's code folders, and the settings copy made before updating skips ESPHome's build cache (rebuilt automatically, and often very large).

## V5.2.82 — 11/10/2026 — first public release

Everything Nexternel does today:

- **Install with one command,** then a welcome screen: **Start fresh** (with a starter Home
  dashboard), or **Restore from backup** before any account exists.
- **Dashboards:**
  - readings, switches, charts, gauges, cameras, weather, clock, calendar, device and server panels
  - layouts that flow to fit laptops, phones and wall tablets
  - short dashboard addresses such as `/d/kitchen`
- **Names and icons, one rule for every panel:**
  - each panel has a title and icon (automatic, or your own)
  - each reading has its own name and icon, which device updates never undo
  - a panel can give an item its own name or icon on that panel only
  - 177 icons to choose from
- **Devices:**
  - ESP32 boards with ESPHome, built and flashed from the browser
  - Shelly switches over MQTT
  - Octopus Energy electricity and gas usage
  - cameras playing live in the browser
- **History:** Nexternel stores every reading for charts itself.
- **Appearance:**
  - light or dark, and an accent colour
  - ten soft-glow and 33 gradient backgrounds
  - ten background effects (snow, rain, stars, fireflies, bubbles, bokeh, network, aurora,
    waves, …), downloaded only when switched on, paused when the screen is hidden, and off on
    devices that ask for less motion
- **Backups:**
  - an encrypted automatic backup every day, with an emergency kit holding the key
  - restoring on a new server keeps the devices' MQTT login, so ESP32 and Shelly devices reconnect
    by themselves when the new server takes the old address
- **Updates:** `./scripts/update.sh` keeps your settings, removes old files, and puts the previous
  version back if the new one fails to start.
- **Security:** the database and history ports answer only the server itself, every service
  password is random, and every service runs a pinned, tested version.
