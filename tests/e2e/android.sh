#!/bin/sh
# Roda o teste do APK guardando o registro do sistema e o uso de memória, mesmo se o emulador cair.
mkdir -p tests/e2e/out
adb logcat -v time > tests/e2e/out/logcat.txt 2>&1 &
L=$!
(while sleep 10; do echo "== $(date +%T) livre no computador: $(free -m | awk 'NR==2{print $7}') MB"; timeout 8 adb shell "grep -E 'MemAvailable' /proc/meminfo; top -b -n 1 -m 4 -q -o PID,%CPU,RES,NAME" 2>&1; done) > tests/e2e/out/recursos.txt 2>&1 &
M=$!
timeout 1080 node tests/e2e/android.mjs; R=$?
kill $L $M 2>/dev/null
if [ $R -ne 0 ]; then
  echo "== recursos"; tail -60 tests/e2e/out/recursos.txt
  echo "== registro"; grep -iE "teku|chromium|lowmemory|lmkd|am_kill|Watchdog|FATAL|DEBUG  *\(|died" tests/e2e/out/logcat.txt | grep -v StrictMode | tail -70
fi
exit $R
