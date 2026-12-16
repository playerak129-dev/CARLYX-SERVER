# CARLYX Android Agent

Native Android companion for CARLYX-SERVER. Minimum Android version: 8.0 (API 26).

## Current capabilities

- Secure one-time device pairing.
- Device bearer token encrypted at rest with Android Keystore (AES-GCM).
- Authenticated heartbeat every 60 seconds while the app is open.
- Manual connectivity check.
- Local credential erasure.
- HTTPS-only API requests with certificate verification and bounded network timeouts.

This build is a control-plane companion only. It does not execute commands, access Accessibility Services, read other apps, run shell commands, or control Virtual Master.

## Pairing procedure

1. Deploy the Phase 2 server branch to the CARLYX development service after CI passes.
2. Using the operator API token, create a pairing challenge:
   `POST /v1/agents/pairing-challenges` with JSON `{"deviceLabel":"My Android"}`.
3. Copy the returned one-time code. It expires after five minutes.
4. Open CARLYX Agent on Android, enter the HTTPS server URL and code, then select **Appairer cet appareil**.
5. The server returns a device-specific token once. The app encrypts it with Android Keystore.
6. Keep the app open to maintain the 60-second heartbeat. The current build does not run a background service.

Never share the pairing code or device token. If the device is lost, revoke it with the operator endpoint `POST /v1/agents/{id}/revoke`.

## Build

The repository CI builds `app-debug.apk` with Gradle 8.9 and Android SDK 35, then uploads it as the `carlyx-android-agent-debug` artifact. Install the APK only after the matching Phase 2 server deployment is live.
