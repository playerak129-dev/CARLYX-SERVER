# CARLYX Android Agent

Native Android companion for CARLYX-SERVER. Minimum Android version: 8.0 (API 26).

## Current capabilities

- Secure one-time device pairing.
- Device bearer token encrypted at rest with Android Keystore (AES-GCM).
- Authenticated heartbeat every 60 seconds while the app is open.
- WorkManager background heartbeat with a connected-network constraint and a 15-minute periodic interval (Android's minimum periodic interval). Transient failures use WorkManager retry/backoff.
- Manual connectivity check.
- Local credential erasure.
- HTTPS-only API requests with certificate verification and bounded network timeouts.

This build executes only the allowlisted `device_diagnostics` command (model, Android version, agent version, battery percentage, and foreground flag). Foreground command polling runs while the activity is open; the WorkManager task sends only a low-frequency heartbeat and does not execute commands in the background. It does not access Accessibility Services, read other apps, run shell commands, launch apps, or control Virtual Master. Background heartbeat is best-effort and subject to Android battery and network scheduling; it is not real-time remote control.

## Pairing procedure

1. Deploy the Phase 2 server branch to the CARLYX development service after CI passes.
2. Open the CARLYX Web dashboard, navigate to **Intégrations**, enter a device label, and select **Générer un code d'association**. The operator browser session creates the challenge; no API token is entered into the browser.
3. Copy the displayed one-time code. It expires after five minutes and can be used only once.
4. Open CARLYX Agent on Android, enter the HTTPS server URL and code, then select **Appairer cet appareil**.
5. The server returns a device-specific token once. The app encrypts it with Android Keystore.
6. Keep the app open for 15-second command polling and the 60-second foreground heartbeat. When the app is not open, WorkManager attempts a heartbeat approximately every 15 minutes when network and Android scheduling conditions allow; it does not execute commands in the background.

Never share the pairing code or device token. If the device is lost, revoke it from the CARLYX Web **Intégrations** page. The browser-session endpoint is `POST /ui/agents/{id}/revoke`.

## Build

The repository CI builds `app-debug.apk` with Gradle 8.9 and Android SDK 35, then uploads it as the `carlyx-android-agent-debug` artifact. Install the APK only after the matching Phase 2 server deployment is live.
