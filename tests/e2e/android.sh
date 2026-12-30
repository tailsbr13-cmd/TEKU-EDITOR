#!/bin/sh
# Testa o APK instalado. As partes pesadas rodam em separado: a carga de CPU às vezes derruba o emulador
# (não o aplicativo) nas máquinas do GitHub; nesse caso ele é religado e o teste, repetido.
# O modo swiftshader_indirect caía sempre ao trocar de efeito (falha de memória no próprio emulador, 7 de 7); com swangle_indirect, nenhuma queda.
O=tests/e2e/out; mkdir -p $O
app() { timeout 20 adb shell am force-stop br.teku.editor; timeout 20 adb shell monkey -p br.teku.editor -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1; }
registro() { adb logcat -v time > $O/logcat.txt 2>&1 & L=$!; }
religar() {
  echo "== o emulador caiu; religando (tentativa $1)"; kill $L 2> /dev/null; pkill -9 qemu-system 2> /dev/null; sleep 3; adb kill-server
  "$ANDROID_HOME/emulator/emulator" -port 5554 -avd test -no-window -gpu swangle_indirect -no-snapshot -noaudio -no-boot-anim > $O/emulador.txt 2>&1 &
  timeout 180 adb wait-for-device; for k in $(seq 60); do [ "$(timeout 5 adb shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ] && break; sleep 3; done; sleep 30; registro
}
registro; rm -f $O/fx-feito.json
for fase in "" --fx --voz --fundo --ia; do
  echo "== fase ${fase:-principal}"
  for i in 1 2 3 4 5 6 7 8; do
    # sem emulador vivo não há o que testar; 124 é tempo esgotado, e um travamento do app se repetiria nas quatro vezes
    [ "$(timeout 10 adb get-state 2> /dev/null)" = device ] || religar $i
    timeout 20 adb shell pm clear br.teku.editor > /dev/null; timeout 20 adb shell pm grant br.teku.editor android.permission.POST_NOTIFICATIONS; app; timeout 420 node tests/e2e/android.mjs $fase; R=$?
    [ $R -ne 75 ] && [ $R -ne 124 ] && break
    religar $i
  done
  [ $R -ne 0 ] && RUIM=$R
done
R=${RUIM:-0}
kill $L 2> /dev/null
[ $R -ne 0 ] && grep -iE "br.teku|chromium|lowmemory|FATAL|DEBUG  *\(" $O/logcat.txt | grep -v StrictMode | tail -60
exit $R
