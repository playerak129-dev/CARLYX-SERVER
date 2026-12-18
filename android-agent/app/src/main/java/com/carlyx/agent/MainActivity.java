package com.carlyx.agent;

import android.app.Activity;
import android.os.Build;
import android.os.BatteryManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.PeriodicWorkRequestBuilder;
import androidx.work.WorkManager;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public final class MainActivity extends Activity {
    private static final String AGENT_VERSION = "0.1.0";
    private static final long POLL_INTERVAL_MS = 15_000L;
    private static final long HEARTBEAT_INTERVAL_MS = 60_000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private SecureTokenStore tokenStore;
    private EditText serverInput;
    private EditText codeInput;
    private TextView statusView;
    private String deviceId;
    private volatile String serverBaseUrl;
    private Runnable heartbeatLoop;
    private volatile long lastHeartbeatAt;
    private volatile boolean activityForeground;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        tokenStore = new SecureTokenStore(this);
        buildInterface();
        android.content.SharedPreferences prefs = getSharedPreferences("agent_settings", MODE_PRIVATE);
        serverInput.setText(prefs.getString("server_url", "https://carlyx-prototype-web.onrender.com"));
        serverBaseUrl = serverInput.getText().toString();
        deviceId = prefs.getString("device_id", null);
        updateStatus("Agent prêt. Aucun appareil appairé.");
        try {
            if (tokenStore.read() != null && deviceId != null) {
                updateStatus("Identifiants sécurisés présents. Connexion en attente.");
                scheduleBackgroundHeartbeat();
            }
        } catch (Exception error) {
            tokenStore.clear();
            WorkManager.getInstance(getApplicationContext()).cancelUniqueWork("carlyx-agent-heartbeat");
            updateStatus("Identifiants illisibles : appairage requis.");
        }
    }

    private void buildInterface() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        root.setPadding(pad, pad, pad, pad);
        root.setBackgroundColor(0xFF101820);

        TextView title = new TextView(this);
        title.setText("CARLYX AGENT");
        title.setTextSize(26);
        title.setTextColor(0xFFFFFFFF);
        root.addView(title, matchWrap());

        TextView subtitle = new TextView(this);
        subtitle.setText("Passerelle Android sécurisée · v" + AGENT_VERSION);
        subtitle.setTextColor(0xFFB8C7D1);
        subtitle.setPadding(0, dp(6), 0, dp(22));
        root.addView(subtitle, matchWrap());

        serverInput = new EditText(this);
        serverInput.setSingleLine(true);
        serverInput.setHint("URL du serveur HTTPS");
        serverInput.setTextColor(0xFFFFFFFF);
        serverInput.setHintTextColor(0xFF9AAAB5);
        root.addView(serverInput, matchWrap());

        codeInput = new EditText(this);
        codeInput.setSingleLine(true);
        codeInput.setHint("Code d'appairage à usage unique");
        codeInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        codeInput.setTextColor(0xFFFFFFFF);
        codeInput.setHintTextColor(0xFF9AAAB5);
        root.addView(codeInput, matchWrap());

        Button pairButton = new Button(this);
        pairButton.setText("APPAIRER CET APPAREIL");
        root.addView(pairButton, matchWrap());
        pairButton.setOnClickListener(view -> {
            pairButton.setEnabled(false);
            String enteredServer = serverInput.getText().toString();
            String enteredCode = codeInput.getText().toString().trim();
            executor.execute(() -> {
                try {
                    String base = normalizedBaseUrl(enteredServer);
                    JSONObject body = new JSONObject();
                    body.put("code", enteredCode);
                    body.put("platform", "android");
                    body.put("osVersion", Build.VERSION.RELEASE);
                    body.put("agentVersion", AGENT_VERSION);
                    JSONObject metadata = new JSONObject();
                    metadata.put("manufacturer", Build.MANUFACTURER);
                    metadata.put("model", Build.MODEL);
                    body.put("metadata", metadata);

                    JSONObject response = postJson(base + "/v1/agents/pair", body, null);
                    JSONObject device = response.getJSONObject("device");
                    String newId = device.getString("id");
                    String token = device.getString("deviceToken");
                    tokenStore.save(token);
                    deviceId = newId;
                    serverBaseUrl = base;
                    scheduleBackgroundHeartbeat();
                    getSharedPreferences("agent_settings", MODE_PRIVATE).edit()
                            .putString("server_url", base)
                            .putString("device_id", newId)
                            .apply();
                    runOnUiThread(() -> {
                        codeInput.setText("");
                        pairButton.setEnabled(true);
                        updateStatus("Appareil appairé. Identifiant : " + newId);
                        startHeartbeatLoop();
                    });
                } catch (Exception error) {
                    runOnUiThread(() -> {
                        pairButton.setEnabled(true);
                        updateStatus("Échec de l'appairage : " + safeMessage(error));
                    });
                }
            });
        });

        Button heartbeatButton = new Button(this);
        heartbeatButton.setText("VÉRIFIER LA CONNEXION");
        root.addView(heartbeatButton, matchWrap());
        heartbeatButton.setOnClickListener(view -> executor.execute(this::sendHeartbeat));

        Button disconnectButton = new Button(this);
        disconnectButton.setText("EFFACER LES IDENTIFIANTS LOCAUX");
        root.addView(disconnectButton, matchWrap());
        disconnectButton.setOnClickListener(view -> {
            tokenStore.clear();
            WorkManager.getInstance(getApplicationContext()).cancelUniqueWork("carlyx-agent-heartbeat");
            deviceId = null;
            getSharedPreferences("agent_settings", MODE_PRIVATE).edit().remove("device_id").apply();
            updateStatus("Identifiants locaux effacés. L'appareil reste à révoquer côté serveur.");
        });

        statusView = new TextView(this);
        statusView.setTextColor(0xFFFFFFFF);
        statusView.setTextSize(15);
        statusView.setPadding(0, dp(24), 0, dp(8));
        root.addView(statusView, matchWrap());

        TextView note = new TextView(this);
        note.setText("L'agent traite uniquement les diagnostics en lecture seule reçus du serveur. Il ne contrôle pas les autres applications ni Virtual Master. Gardez l'application ouverte pour maintenir la connexion et recevoir les commandes.");
        note.setTextColor(0xFFB8C7D1);
        note.setPadding(0, dp(12), 0, dp(12));
        root.addView(note, matchWrap());

        scroll.addView(root);
        setContentView(scroll);
    }

    @Override
    protected void onResume() {
        super.onResume();
        activityForeground = true;
        startHeartbeatLoop();
    }

    @Override
    protected void onPause() {
        activityForeground = false;
        super.onPause();
        if (heartbeatLoop != null) handler.removeCallbacks(heartbeatLoop);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (isFinishing()) executor.shutdown();
    }

    private void scheduleBackgroundHeartbeat() {
        Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
        PeriodicWorkRequest request = new PeriodicWorkRequestBuilder<AgentHeartbeatWorker>(
                15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL,
                        30, TimeUnit.SECONDS)
                .build();
        WorkManager.getInstance(getApplicationContext()).enqueueUniquePeriodicWork(
                "carlyx-agent-heartbeat", ExistingPeriodicWorkPolicy.UPDATE, request);
    }

    private void startHeartbeatLoop() {
        if (heartbeatLoop != null) handler.removeCallbacks(heartbeatLoop);
        heartbeatLoop = new Runnable() {
            @Override public void run() {
                executor.execute(() -> {
                    if (System.currentTimeMillis() - lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) sendHeartbeat();
                    pollCommands();
                });
                handler.postDelayed(this, POLL_INTERVAL_MS);
            }
        };
        try {
            if (tokenStore.read() != null && deviceId != null) {
                executor.execute(() -> { sendHeartbeat(); pollCommands(); });
                handler.postDelayed(heartbeatLoop, POLL_INTERVAL_MS);
            }
        } catch (Exception error) {
            tokenStore.clear();
            updateStatus("Identifiants invalides. Un nouvel appairage est nécessaire.");
        }
    }

    private void sendHeartbeat() {
        try {
            String token = tokenStore.read();
            if (token == null || deviceId == null) return;
            String base = normalizedBaseUrl(serverBaseUrl);
            JSONObject body = new JSONObject();
            body.put("agentVersion", AGENT_VERSION);
            JSONObject response = postJson(base + "/v1/agents/" + deviceId + "/heartbeat", body, token);
            lastHeartbeatAt = System.currentTimeMillis();
            runOnUiThread(() -> updateStatus("Connecté · dernier heartbeat confirmé à " +
                    java.text.DateFormat.getTimeInstance().format(new java.util.Date())));
        } catch (Exception error) {
            if (error.getMessage() != null && error.getMessage().contains("HTTP 401")) {
                tokenStore.clear();
                WorkManager.getInstance(getApplicationContext()).cancelUniqueWork("carlyx-agent-heartbeat");
                deviceId = null;
                getSharedPreferences("agent_settings", MODE_PRIVATE).edit().remove("device_id").apply();
            }
            runOnUiThread(() -> updateStatus("Connexion non confirmée : " + safeMessage(error)));
        }
    }


    private void pollCommands() {
        try {
            String token = tokenStore.read();
            if (token == null || deviceId == null) return;
            String base = normalizedBaseUrl(serverBaseUrl);
            JSONObject response = getJson(base + "/v1/agents/" + deviceId + "/commands", token);
            if (!response.has("command") || response.isNull("command")) return;
            JSONObject command = response.getJSONObject("command");
            String commandId = command.getString("id");
            String type = command.getString("type");
            JSONObject result = new JSONObject();
            String status = "succeeded";
            String errorCode = null;
            if ("device_diagnostics".equals(type)) {
                BatteryManager battery = (BatteryManager) getSystemService(BATTERY_SERVICE);
                int batteryLevel = battery == null ? -1 : battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
                result.put("deviceModel", Build.MANUFACTURER + " " + Build.MODEL);
                result.put("androidVersion", Build.VERSION.RELEASE);
                result.put("agentVersion", AGENT_VERSION);
                result.put("batteryPercent", batteryLevel);
                result.put("appForeground", activityForeground);
                result.put("executionMode", "read_only_diagnostics");
            } else {
                status = "failed";
                errorCode = "unsupported_command";
                result.put("message", "Command type is not allowlisted.");
            }
            JSONObject body = new JSONObject();
            body.put("status", status);
            body.put("result", result);
            if (errorCode != null) body.put("errorCode", errorCode);
            postJson(base + "/v1/agents/" + deviceId + "/commands/" + commandId + "/result", body, token);
            runOnUiThread(() -> updateStatus("Commande reçue et traitée : " + type));
        } catch (Exception error) {
            if (error.getMessage() != null && error.getMessage().contains("HTTP 401")) {
                tokenStore.clear();
                WorkManager.getInstance(getApplicationContext()).cancelUniqueWork("carlyx-agent-heartbeat");
                deviceId = null;
                getSharedPreferences("agent_settings", MODE_PRIVATE).edit().remove("device_id").apply();
            }
            runOnUiThread(() -> updateStatus("File de commandes indisponible : " + safeMessage(error)));
        }
    }

    private JSONObject getJson(String address, String bearer) throws Exception {
        URL url = new URL(address);
        if (!"https".equalsIgnoreCase(url.getProtocol())) throw new IllegalArgumentException("HTTPS obligatoire.");
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(10_000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + bearer);
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder responseText = new StringBuilder();
            if (stream != null) try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) responseText.append(line);
            }
            if (status < 200 || status >= 300) throw new java.io.IOException("HTTP " + status);
            return new JSONObject(responseText.toString());
        } finally {
            connection.disconnect();
        }
    }

    private JSONObject postJson(String address, JSONObject body, String bearer) throws Exception {
        URL url = new URL(address);
        if (!"https".equalsIgnoreCase(url.getProtocol())) {
            throw new IllegalArgumentException("Une connexion HTTPS est obligatoire.");
        }
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        try {
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(10_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Accept", "application/json");
            if (bearer != null) connection.setRequestProperty("Authorization", "Bearer " + bearer);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 300
                    ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder responseText = new StringBuilder();
            if (stream != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) responseText.append(line);
                }
            }
            if (status < 200 || status >= 300) throw new java.io.IOException("HTTP " + status);
            return new JSONObject(responseText.toString());
        } finally {
            connection.disconnect();
        }
    }

    private String normalizedBaseUrl(String value) throws Exception {
        String base = value == null ? "" : value.trim();
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        URL parsed = new URL(base);
        if (!"https".equalsIgnoreCase(parsed.getProtocol()) || parsed.getHost().isEmpty()) {
            throw new IllegalArgumentException("Indiquez une URL HTTPS valide.");
        }
        return base;
    }

    private void updateStatus(String message) {
        if (statusView != null) statusView.setText(message);
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        return message == null ? "erreur réseau" : message;
    }

    private LinearLayout.LayoutParams matchWrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }
}
