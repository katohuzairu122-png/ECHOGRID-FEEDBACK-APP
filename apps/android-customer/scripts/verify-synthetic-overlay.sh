#!/usr/bin/env bash
# Requires an isolated Android emulator. Only the debug fixture is used; never a customer account.
set -euo pipefail

apk=${1:?debug APK required}
evidence=${2:?evidence directory required}
app=com.tentaship.customerfloat
adb_e() { adb -e "$@"; }
mkdir -p "$evidence"
for attempt in $(seq 1 90); do
  if [[ $(adb_e shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then break; fi
  if [[ $attempt == 90 ]]; then adb devices -l; exit 1; fi
  sleep 2
done
adb_e shell getprop ro.build.version.sdk
adb_e install -r "$apk"
adb_e shell input keyevent KEYCODE_WAKEUP
adb_e shell wm dismiss-keyguard
adb_e shell pm grant "$app" android.permission.POST_NOTIFICATIONS
adb_e shell appops set "$app" SYSTEM_ALERT_WINDOW allow
adb_e shell am start -W -n "$app/.MainActivity"
adb_e shell uiautomator dump /sdcard/floating-card-control.xml
adb_e pull /sdcard/floating-card-control.xml "$evidence/control.xml"
read -r demo_x demo_y < <(python3 - "$evidence/control.xml" <<'PY'
import re, sys
from xml.etree import ElementTree
for node in ElementTree.parse(sys.argv[1]).iter('node'):
    if (node.get('package') == 'com.tentaship.customerfloat'
            and node.get('clickable') == 'true'
            and node.get('text', '').strip().casefold() == 'start synthetic demo'):
        x, y, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
        print((x + right)//2, (y + bottom)//2)
        break
else:
    raise SystemExit('Synthetic debug control not found')
PY
)
adb_e shell input tap "$demo_x" "$demo_y"
sleep 2
adb_e shell input keyevent KEYCODE_HOME
sleep 2
adb_e shell dumpsys window >"$evidence/collapsed-over-home.txt"
adb_e exec-out screencap -p >"$evidence/home-secure-surface.png"
grep 'mCurrentFocus' "$evidence/collapsed-over-home.txt" | grep -i launcher
density=$(adb_e shell wm density | tr -d '\r' | awk 'END { print $NF }')
adb_e shell input tap "$((40 * density/160))" "$((201 * density/160))"
sleep 3
adb_e shell dumpsys window >"$evidence/expanded-over-home.txt"
grep 'mCurrentFocus' "$evidence/expanded-over-home.txt" | grep -i launcher
# A 56dp bubble becomes a wider native panel; display metrics vary by emulator.
python3 - "$evidence/collapsed-over-home.txt" "$evidence/expanded-over-home.txt" "$app" <<'PY'
import re, sys
def width(path):
    dump = open(path).read()
    for section in re.split(r'(?=\n\s*Window #\d+ Window\{)', dump):
        if sys.argv[3] + '}' in section and 'ty=APPLICATION_OVERLAY' in section:
            assert 'SECURE' in section, 'FLAG_SECURE missing'
            assert 'mHasSurface=true' in section, 'No surface for overlay'
            match = re.search(r'(?:mRequestedWidth=|Requested w=)(\d+)', section)
            if match: return int(match[1])
    raise SystemExit('Application overlay requested width not found')
assert width(sys.argv[2]) > width(sys.argv[1]), 'The window did not expand'
PY
adb_e shell appops set "$app" SYSTEM_ALERT_WINDOW ignore
sleep 2
adb_e shell dumpsys window >"$evidence/permission-revoked.txt"
if grep -A10 -F " $app}" "$evidence/permission-revoked.txt" | grep -q 'ty=APPLICATION_OVERLAY'; then
  echo 'Overlay still attached after permission withdrawal' >&2
  exit 1
fi
echo 'Synthetic bubble and expanded FLAG_SECURE panel verified above Android Home; permission withdrawal removed overlay.'
