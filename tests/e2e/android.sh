#!/bin/sh
# Testa o APK instalado. As legendas rodam em separado: a carga de CPU às vezes derruba o emulador
# (não o aplicativo) nas máquinas do GitHub; nesse caso ele é religado e o teste, repetido.
O=tests/e2e/out; mkdir -p $O
app() { adb shell am force-stop br.teku.editor; adb shell monkey -p br.teku.editor -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; }
registro() { adb logcat -v time > $O/logcat.txt 2>&1 & L=$!; }
registro; app
timeout 600 node tests/e2e/android.mjs; R=$?
if [ $R -eq 0 ]; then
  for i in 1 2 3 4; do
    app; timeout 300 node tests/e2e/android.mjs --ia; R=$?
    # 124: tempo esgotado. Um travamento do app se repetiria em todas as tentativas e ainda reprovaria o teste.
    [ $R -ne 75 ] && [ $R -ne 124 ] && break
    echo "== o emulador caiu; religando (tentativa $i)"; kill $L 2> /dev/null; pkill -9 qemu-system 2> /dev/null; sleep 3; adb kill-server
    "$ANDROID_HOME/emulator/emulator" -port 5554 -avd test -no-window -gpu swiftshader_indirect -no-snapshot -noaudio -no-boot-anim > $O/emulador-$i.txt 2>&1 &
    timeout 180 adb wait-for-device; for k in $(seq 60); do [ "$(timeout 5 adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break; sleep 3; done; sleep 30; registro
  done
fi
kill $L 2> /dev/null
[ $R -ne 0 ] && grep -iE "br.teku|chromium|lowmemory|FATAL|DEBUG  *\(" $O/logcat.txt | grep -v StrictMode | tail -60
exit $R
