# Ride2Go Driver — Android

Android-first Expo client for the existing Ride2View Ride2Go V3 API.

## Runtime configuration

Set the verified HTTPS staging API origin before starting the app:

```bash
export EXPO_PUBLIC_API_BASE_URL=https://YOUR-VERIFIED-STAGING-API
npm install
npx expo install --fix
npx expo-doctor
npm run start
```

Do not point development builds at production. No API origin is bundled by default.

## Session handling

The client uses the existing server-issued HttpOnly `r2v_session` cookie via native fetch with `credentials: include`. It does not copy session cookies into JavaScript storage, AsyncStorage, logs, or application state. Android device testing must confirm cookie persistence across verification, app restart and logout before pilot approval.

Email OTP and Kenyan phone OTP use the existing `/api/auth/*` challenge endpoints. The server determines account role; the app does not grant or switch roles. Only accounts whose authenticated server role is `driver` can enter the driver workspace.

## Implemented in this scaffold

- Email or phone OTP challenge and verification.
- Driver-role gate using `/api/auth/me`.
- Driver onboarding/review status.
- Online/offline availability through the existing authority.
- Ride2Go offer list and rejection; acceptance stays locked until server-backed gross fare, platform fee and driver-share disclosure is available.
- Arrival, pickup-code start and trip completion.
- External Google Maps directions handoff using the server-provided pickup/destination text.
- Explicit loading, API configuration and error states.

## Deliberately not represented as complete

- Document upload and camera capture.
- Continuous/background GPS or live ETA.
- Driver earnings, commission display or payout.
- Push notifications.
- Offline trip acceptance.
- Identity V2 multi-role runtime integration.
- Production authentication provider configuration.

These require separate server contracts, device tests and operational approval. No mock fares, GPS, payment confirmations or earnings are displayed.

## Internal APK

After setting the actual Expo project ID and configuring EAS credentials:

```bash
eas build --platform android --profile preview
```

The existing Expo project ID and Android application package must be verified before building. Neither is guessed or replaced here.
