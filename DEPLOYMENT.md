# G-Creative AI — Installation, Deployment & Android APK Guide

Developer: **G-Creative**
Android Package ID: **`com.gcreative.ai`**

## 1. Architecture Overview

- **Frontend**: React 19 + TypeScript + Tailwind CSS v4 (Responsive Desktop Sidebar + Mobile/Android Bottom Navigation + Dark & Light Themes + English/Hausa UI)
- **Backend**: Node.js + Express (`server.ts`, port `3000`)
- **Database**: Cloud SQL PostgreSQL via Drizzle ORM (`src/db/schema.ts`)
  - Tables: `users`, `user_settings`, `conversations`, `messages`, `generated_images`, `projects`, `usage_records`, `error_logs`, `password_reset_tokens`
  - Every query enforces strict per-user `user_id` scoping; admin routes require `role === 'admin'`.
- **Authentication**:
  - Firebase Google Sign-In (`signInWithPopup` + server-side `adminAuth.verifyIdToken`)
  - Email & Password registration/login (`crypto.scrypt` hashing + `HttpOnly; Secure; SameSite=None; Partitioned` signed session cookies)
- **AI Engine (`@google/genai` server-side only)**:
  - Chat & Bilingual EN/HA Streaming: `gemini-4-hydrogen` / `gemini-3.5-flash-lite`
  - Speech Transcription & TTS: `gemini-3.5-transcribe` & `gemini-3.8-flash-lite-tts` (`v1beta`)
  - Photo Studio: `gemini-3.1-flash-lite-image` & `gemini-nano-banana-3` (`v1beta` transparent background + 4K upscaling)
  - Coding Studio: `gemini-4-hydrogen` / `gemini-4-neon`
  - Music Studio: `gemini-4-hydrogen` (lyrics, Hausa gospel, chords, mix guide) + `lyria-3-clip-preview` / `lyria-3-pro-preview` (MP3 audio)
  - Video Studio: `gemini-4-hydrogen` (scripts & storyboards) + `gemini-omni-1.2-flash` (`ai.interactions.create` video rendering)

## 2. Environment Secrets

Set these in **Settings > Secrets** (or `.env` in production):

- `GEMINI_API_KEY` *(Required)* — Must be a **billing-enabled (paid) Gemini API key** to unlock Photo generation/upscaling (`gemini-3.1-flash-lite-image`, `gemini-nano-banana-3`), `gemini-4-neon`, Lyria audio (`lyria-3-*`), and Omni Flash video (`gemini-omni-1.2-flash`).
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` *(Provisioned automatically via Cloud SQL)*
- `GITHUB_TOKEN` *(Optional)* — Enables 1-click repository pushes from Coding Studio without pasting a PAT.
- `STRIPE_SECRET_KEY` / `PAYSTACK_SECRET_KEY` *(Optional)* — Keep blank until merchant approval is complete.
- `SMTP_HOST` *(Optional)* — Required for automated password reset emails; otherwise administrators can issue one-time reset tokens in the Admin Console.

## 3. Local / Cloud Run Deployment

```bash
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
npm run build
npm start
```

## 4. Building the Android APK (`com.gcreative.ai`)

Because Android APK compilation requires the Android SDK and Gradle toolchain, run these steps on a local machine or CI runner with Android Studio / JDK 17 installed:

```bash
# 1. Build the production web bundle
npm run build

# 2. Initialize Capacitor Android platform (one-time)
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android

# 3. Point capacitor.config.ts server.url to your live Cloud Run backend URL
#    so all /api/* routes (PostgreSQL + Gemini server secrets) work inside the APK.

# 4. Sync web assets & open Android Studio / build release APK
npx cap sync android
cd android && ./gradlew assembleRelease
```

The signed/unsigned APK output will be generated at:
`android/app/build/outputs/apk/release/app-release.apk`
