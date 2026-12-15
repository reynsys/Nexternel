#!/bin/sh
# Starts the Matter Server (docker-compose.yml, service "matter") with the Bluetooth this computer has.
# New Matter devices are set up over Bluetooth. Nobody should need a terminal for it, so:
#  - the computer's own Bluetooth program runs (Raspberry Pi OS, most desktops): it is asked (D-Bus),
#  - it does not (Ubuntu Server): the Matter Server uses the Bluetooth adapter itself,
#  - no adapter: Matter works without Bluetooth, for devices that are already on the network.
# Bluetooth trouble must not take the devices down: when the server ends within a minute of a start with
# Bluetooth, it is started again without it.
RUN="node /app/node_modules/matter-server/dist/esm/MatterServer.js"
export STORAGE_PATH=/matter-data
rm -f /matter-data/matter.sock

adapter=$(ls /sys/class/bluetooth 2>/dev/null | sed -n 's/^hci\([0-9][0-9]*\)$/\1/p' | head -n 1)
child=""
trap 'if [ -n "$child" ]; then kill -TERM "$child" 2>/dev/null; wait "$child"; fi; exit 0' TERM INT

if [ -n "$adapter" ]; then
  if timeout 5 bluetoothctl list 2>/dev/null | grep -q Controller; then NOBLE_BINDINGS=dbus; else NOBLE_BINDINGS=hci; fi
  export NOBLE_BINDINGS
  echo "Bluetooth: adapter hci$adapter ($NOBLE_BINDINGS)"
  began=$(date +%s)
  BLUETOOTH_ADAPTER="$adapter" $RUN &
  child=$!
  wait "$child"
  code=$?
  child=""
  [ $(( $(date +%s) - began )) -ge 60 ] && exit "$code"
  echo "Bluetooth: the Matter Server ended ($code) with it, starting without"
  rm -f /matter-data/matter.sock
else
  echo "Bluetooth: no adapter"
fi
$RUN &
child=$!
wait "$child"
