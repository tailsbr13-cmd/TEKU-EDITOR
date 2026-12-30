#!/bin/sh
O=tests/e2e/out; mkdir -p $O
for i in 1 2 3 4 5; do
  rm -f $O/fx-feito.json; timeout 20 adb shell pm clear br.teku.editor > /dev/null; timeout 20 adb shell monkey -p br.teku.editor -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
  timeout 240 node tests/e2e/android.mjs --fx > $O/r.txt 2>&1; R=$?; echo "@@ rodada $i saida $R"; grep -E "^ok|FALHA|EFFECTS|TRANS" $O/r.txt | tail -3
  if [ "$(timeout 10 adb get-state 2>/dev/null)" != device ]; then
    echo "@@ CAIU na rodada $i"; ps aux | grep -i qemu | grep -v grep | cut -c1-160; free -m; sudo dmesg | tail -8; ls -la /tmp/android-*/emu-crash* 2>/dev/null; tail -20 $O/emulador.txt 2>/dev/null; P=$(pgrep -f qemu-system | head -1)
    [ -n "$P" ] && { echo "@@ processo vivo"; sudo apt-get install -y -qq gdb > /dev/null 2>&1; for t in 1 2; do ps -L -p $P -o tid,stat,pcpu,comm --sort=-pcpu | head -12; sleep 2; done; sudo timeout 60 gdb -p $P -batch -ex "thread apply all bt 8" 2>/dev/null | grep -E "^#|^Thread" | head -150; }
    exit 1
  fi
done
echo "@@ CINCO RODADAS SEM QUEDA"
