#!/bin/sh
# Starts Zigbee2MQTT (docker-compose.yml, service "zigbee") with the Zigbee stick its owner uses.
# Nexternel writes which stick, and its login to the message service, in nexternel.env. The stick is found by what
# it says about itself, so it may be plugged into any USB socket. While it is not plugged in, this waits for it.
DATA=/zigbee-data
. "$DATA/nexternel.env"

if [ ! -s "$DATA/configuration.yaml" ]; then
  # A new home: a Zigbee network of its own, with keys made here.
  umask 077
  cat > "$DATA/configuration.yaml" <<'YAML'
advanced:
  network_key: GENERATE
  pan_id: GENERATE
  ext_pan_id: GENERATE
YAML
fi

find_port() {
  for tty in /sys/class/tty/ttyUSB* /sys/class/tty/ttyACM*; do
    [ -e "$tty" ] || continue
    dir=$(readlink -f "$tty")
    while [ "$dir" != / ] && [ ! -e "$dir/idVendor" ]; do dir=$(dirname "$dir"); done
    [ "$dir" = / ] && continue
    id=$(cat "$dir/serial" 2>/dev/null)
    [ -n "$id" ] || id="$(cat "$dir/idVendor"):$(cat "$dir/idProduct")"
    if [ "$id" = "$STICK_ID" ]; then basename "$tty"; return; fi
  done
}

trap 'exit 0' TERM INT
port=$(find_port)
[ -n "$port" ] || echo "Zigbee stick not plugged in: waiting for it"
while [ -z "$port" ]; do sleep 2; port=$(find_port); done
trap - TERM INT

export ZIGBEE2MQTT_DATA="$DATA" Z2M_ONBOARD_NO_SERVER=1
C=ZIGBEE2MQTT_CONFIG
export ${C}_SERIAL_PORT="/host-dev/$port" ${C}_SERIAL_ADAPTER="$STICK_ADAPTER" ${C}_SERIAL_BAUDRATE="$STICK_BAUD" ${C}_SERIAL_RTSCTS="$STICK_FLOW"
export ${C}_MQTT_SERVER="$MQTT_SERVER" ${C}_MQTT_USER="$MQTT_USER" ${C}_MQTT_PASSWORD="$MQTT_PASSWORD" ${C}_MQTT_BASE_TOPIC=nexternel-zigbee
# Last values are kept by the message service, so Nexternel has them at once after a restart.
export ${C}_DEVICE_OPTIONS='{"retain":true}' ${C}_AVAILABILITY_ENABLED=true
# Nothing leaves the home, no page of its own, and no program code taken from messages.
export ${C}_OTA_DISABLE_AUTOMATIC_UPDATE_CHECK=true ${C}_FRONTEND_ENABLED=false ${C}_HOMEASSISTANT_ENABLED=false ${C}_ADVANCED_ENABLE_EXTERNAL_JS=false
# Channel 15 lies between the usual Wi-Fi channels 1 and 6.
export ${C}_ADVANCED_CHANNEL=15 ${C}_ADVANCED_LOG_OUTPUT='["console"]' ${C}_ADVANCED_LOG_LEVEL=warning
cd /app && exec node index.js
