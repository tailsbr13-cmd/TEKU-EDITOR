package br.teku.editor;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/** Mantém o aplicativo ativo durante exportações e tarefas de IA, mesmo em segundo plano. */
public class WorkService extends Service {
    private static volatile boolean running = false;

    private static Notification build(Context c, String title, String text, int percent) {
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(c, "trabalho").setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(text).setContentIntent(open)
            .setProgress(100, Math.max(0, percent), percent < 0).setCategory(NotificationCompat.CATEGORY_PROGRESS).setOngoing(true).setOnlyAlertOnce(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE).build(); // sem isto o Android espera até 10 s para mostrar
    }

    /** Atualiza o andamento. Só vale enquanto o serviço está ativo, para não deixar aviso perdido depois do fim. */
    static void update(Context c, String title, String text, int percent) {
        if (!running) return;
        try { c.getSystemService(NotificationManager.class).notify(1, build(c, title, text, percent)); } catch (Exception ignored) { /* aviso é opcional */ }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int id) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("trabalho", "Exportação e IA", NotificationManager.IMPORTANCE_LOW));
        Notification n = build(this, "TEKU EDITOR está trabalhando", "Toque para voltar ao projeto", -1);
        int type = Build.VERSION.SDK_INT >= 35 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING : Build.VERSION.SDK_INT >= 29 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC : 0;
        try { ServiceCompat.startForeground(this, 1, n, type); running = true; } catch (Exception e) { stopSelf(); }
        return START_NOT_STICKY;
    }

    @Override
    public void onTimeout(int startId, int fgsType) { stopSelf(); }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
        getSystemService(NotificationManager.class).cancel(1);
    }

    @Override
    public IBinder onBind(Intent i) { return null; }
}
