package com.carlyx.agent;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Low-frequency background heartbeat. Command execution remains foreground-only. */
public final class AgentHeartbeatWorker extends Worker {
    public AgentHeartbeatWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        SecureTokenStore tokenStore = new SecureTokenStore(context);
        android.content.SharedPreferences prefs =
                context.getSharedPreferences("agent_settings", Context.MODE_PRIVATE);
        String deviceId = prefs.getString("device_id", null);
        String base = prefs.getString("server_url", null);
        String token;

        try {
            token = tokenStore.read();
        } catch (Exception error) {
            tokenStore.clear();
            prefs.edit().remove("device_id").apply();
            return Result.failure();
        }
        if (deviceId == null || token == null || base == null || base.trim().isEmpty()) {
            return Result.success();
        }

        HttpURLConnection connection = null;
        try {
            String normalized = base.trim();
            while (normalized.endsWith("/")) {
                normalized = normalized.substring(0, normalized.length() - 1);
            }
            URL url = new URL(normalized + "/v1/agents/" + deviceId + "/heartbeat");
            if (!"https".equalsIgnoreCase(url.getProtocol())) return Result.failure();

            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(10_000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Authorization", "Bearer " + token);

            byte[] body = new JSONObject().put("agentVersion", "0.1.0")
                    .put("source", "workmanager").toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body);
            }

            int status = connection.getResponseCode();
            if (status >= 200 && status < 300) return Result.success();
            if (status == 401 || status == 403) {
                tokenStore.clear();
                prefs.edit().remove("device_id").apply();
                return Result.failure();
            }
            return status >= 500 || status == 429 ? Result.retry() : Result.failure();
        } catch (Exception error) {
            return Result.retry();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
