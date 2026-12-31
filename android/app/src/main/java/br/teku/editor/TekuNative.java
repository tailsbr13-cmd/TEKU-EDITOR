package br.teku.editor;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Grava arquivos exportados na galeria, compartilha e mantém tarefas longas ativas. */
@CapacitorPlugin(name = "TekuNative", permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }), @Permission(alias = "avisos", strings = { Manifest.permission.POST_NOTIFICATIONS }) })
public class TekuNative extends Plugin {
    private static final String FOLDER = "TEKU EDITOR";
    private static class Item { Uri uri; OutputStream out; File file; String where; String mime; }
    private final ConcurrentHashMap<String, Item> open = new ConcurrentHashMap<>();

    @PluginMethod
    public void saveBegin(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) requestPermissionForAlias("storage", call, "storageReply");
        else begin(call);
    }

    @PermissionCallback
    private void storageReply(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) begin(call);
        else call.reject("Sem permissão para salvar na galeria. Libere o armazenamento nas configurações do Android.");
    }

    private void begin(PluginCall call) {
        String name = call.getString("name", "video.mp4"), mime = call.getString("mime", "application/octet-stream");
        boolean video = mime.startsWith("video/"), audio = mime.startsWith("audio/"), image = mime.startsWith("image/");
        String dir = video ? Environment.DIRECTORY_MOVIES : audio ? Environment.DIRECTORY_MUSIC : image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
        Item it = new Item();
        it.mime = mime;
        it.where = (video || image ? "Galeria, " : "") + dir + "/" + FOLDER;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContext().getContentResolver();
                Uri base = video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : audio ? MediaStore.Audio.Media.EXTERNAL_CONTENT_URI : image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, dir + "/" + FOLDER);
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                it.uri = cr.insert(base, v);
                if (it.uri == null) throw new java.io.IOException("Sem acesso ao armazenamento");
                it.out = cr.openOutputStream(it.uri);
            } else {
                File folder = new File(Environment.getExternalStoragePublicDirectory(dir), FOLDER);
                if (!folder.isDirectory() && !folder.mkdirs()) throw new java.io.IOException("Não foi possível criar a pasta");
                int dot = name.lastIndexOf('.');
                File f = new File(folder, name);
                for (int i = 1; f.exists(); i++) f = new File(folder, name.substring(0, dot) + " (" + i + ")" + name.substring(dot));
                it.file = f;
                it.out = new FileOutputStream(f);
            }
            String id = UUID.randomUUID().toString();
            open.put(id, it);
            call.resolve(new JSObject().put("id", id));
        } catch (Exception e) {
            discard(it);
            call.reject("Não foi possível salvar: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void saveChunk(PluginCall call) {
        Item it = open.get(call.getString("id", ""));
        if (it == null) { call.reject("Arquivo fechado"); return; }
        try { it.out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT)); call.resolve(); }
        catch (Exception e) { call.reject("Falha ao gravar. Verifique o espaço livre: " + e.getMessage(), e); }
    }

    @PluginMethod
    public void saveEnd(PluginCall call) {
        Item it = open.remove(call.getString("id", ""));
        if (it == null) { call.reject("Arquivo fechado"); return; }
        try {
            it.out.close();
            if (!Boolean.TRUE.equals(call.getBoolean("ok", false))) { discard(it); call.resolve(new JSObject().put("uri", "").put("where", "")); return; }
            if (it.file != null) {
                MediaScannerConnection.scanFile(getContext(), new String[] { it.file.getAbsolutePath() }, new String[] { it.mime }, null);
                it.uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", it.file);
            } else {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContext().getContentResolver().update(it.uri, v, null, null);
            }
            call.resolve(new JSObject().put("uri", it.uri.toString()).put("where", it.where));
        } catch (Exception e) { discard(it); call.reject("Falha ao concluir o arquivo: " + e.getMessage(), e); }
    }

    private void discard(Item it) {
        try { if (it.out != null) it.out.close(); } catch (Exception ignored) {}
        try { if (it.file != null) it.file.delete(); else if (it.uri != null) getContext().getContentResolver().delete(it.uri, null, null); } catch (Exception ignored) {}
    }

    @PluginMethod
    public void share(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_SEND).setType(call.getString("mime", "*/*")).putExtra(Intent.EXTRA_STREAM, Uri.parse(call.getString("uri", ""))).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(i, "Compartilhar"));
        call.resolve();
    }

    /** Permissão para mostrar o andamento de tarefas longas. A resposta não muda o funcionamento do aplicativo. */
    @PluginMethod
    public void notify(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("avisos") != PermissionState.GRANTED) requestPermissionForAlias("avisos", call, "notifyReply");
        else notifyReply(call);
    }

    @PermissionCallback
    private void notifyReply(PluginCall call) { call.resolve(new JSObject().put("ok", NotificationManagerCompat.from(getContext()).areNotificationsEnabled())); }

    @PluginMethod
    public void progress(PluginCall call) {
        WorkService.update(getContext(), call.getString("title", ""), call.getString("text", ""), (int) Math.round(100 * call.getDouble("k", 0.0)));
        call.resolve();
    }

    @PluginMethod
    public void busy(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        Intent s = new Intent(getContext(), WorkService.class);
        try { if (on) ContextCompat.startForegroundService(getContext(), s); else getContext().stopService(s); } catch (Exception ignored) { /* sem serviço a tarefa continua com o app aberto */ }
        call.resolve();
    }
}
