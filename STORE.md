# Getting Hide & Paint into the Meta Horizon Store

The game is a WebXR web app. Meta lets web apps like this be packaged as a
**PWA (progressive web app)** and listed in the Horizon Store like any other app:
players find it, press Install, and it gets its own icon in their library.
Under the hood it opens your website full-screen, so **the game must be online
at a permanent HTTPS address**.

Already done in this project:
- `public/manifest.webmanifest`: app name, icons and Quest package name
- `public/icons/icon-192.png`, `icon-512.png`: app icons
- `public/sw.js`: service worker (needed to count as an installable app)
- `public/privacy.html`: privacy policy draft (fill in the `[BRACKETS]`)

Meta changes its tools and flags now and then, so check each step against Meta's current
"PWA" and "Submitting your app" pages on developers.meta.com/horizon.

---

## 1. Host the game permanently (HTTPS + WebSockets)
The tunnel from your PC is only for testing; store players need a server that is always on.
- Any Node host with WebSocket support works: **Render** (paid "Starter" instance, so it
  never sleeps), **Railway** or **Fly.io**. The free tiers that sleep when idle are not suitable.
- Build command: `npm install`. Start command: `npm start`. The host sets `PORT` itself.
- Optional but recommended: your own domain (e.g. `play.hideandpaint.com`), because the
  store app is tied to this address and moving it later means re-packaging.
- Check it works: open the address in the Quest browser and play a round.

## 2. Pick your package name
A unique reverse-domain ID, e.g. `com.yourstudio.hideandpaint`. Put it in
`public/manifest.webmanifest` in place of `com.CHANGE_ME.hideandpaint`. It can never change after you publish.

## 3. Meta developer account
1. Sign up at developers.meta.com/horizon and create an **organization** (account verification required).
2. In the Developer Dashboard: **Create New App**, platform **Meta Horizon Store (Quest)**.
3. Note the **App ID** (and create an app secret / token for uploading).

## 4. Package the website as a Quest app (APK)
Install:
- **Meta Quest Platform Utility** (`ovr-platform-util`), from the Meta developer site
- **Android SDK** build tools (easiest: install Android Studio), plus a Java JDK

Then, roughly (see Meta's "Packaging a PWA" page for current flags):
```
ovr-platform-util create-pwa -o HideAndPaint.apk ^
  --android-sdk "%LOCALAPPDATA%\Android\Sdk" ^
  --manifest-content-file public\manifest.webmanifest ^
  --package-name com.yourstudio.hideandpaint ^
  --web-manifest-url https://YOUR-DOMAIN/manifest.webmanifest
```
If Meta's guide asks for **Digital Asset Links** (proof you own the website), it gives you a
`assetlinks.json` to host at `https://YOUR-DOMAIN/.well-known/assetlinks.json`. Put it in
`public/.well-known/` and redeploy.

Test the APK on your headset: enable **Developer Mode** on the Quest (Meta Horizon phone app),
then `adb install HideAndPaint.apk`. It appears under *Unknown Sources* in your library.

## 5. Private testing (release channels)
Upload to the **ALPHA** channel and invite testers by email. They install it straight from the store, unlisted:
```
ovr-platform-util upload-quest-build --app-id YOUR_APP_ID --token YOUR_TOKEN --apk HideAndPaint.apk --channel ALPHA
```
Get a dozen people playing at once: it's the best test for the 12-player rooms and server load.

## 6. Store listing + submission
In the Developer Dashboard fill in:
- Store name, short and long description, genre (Action / Casual), **comfort rating**
  (smooth locomotion = "Moderate"), supported devices (Quest 3, 3S, 2, Pro)
- **Art**: cover images, hero art, logo, screenshots, trailer (the dashboard lists the exact pixel sizes)
- **Privacy policy URL**: `https://YOUR-DOMAIN/privacy.html` (fill in the brackets first)
- **Age rating**: IARC questionnaire (it asks about online interaction with strangers)
- **Data Use Checkup**: declare what's in the privacy policy (display name, user content, IP address)
- Price: free or paid

Then **Submit for review**. Meta checks it against its **VRCs** (Virtual Reality Checks):
performance, comfort, safety, content. Expect feedback rounds.

## 7. Things the review is likely to flag (to-do before submitting)
Strangers playing together means Meta will look closely at safety. Not built yet:
- [ ] **Report / block players**: a menu to mute or hide a player and report them
- [ ] **Name filter**: block offensive display names (they're typed freely right now)
- [ ] **Paint moderation**: players could draw something offensive on their body; at least let players hide others' paint
- [ ] **Server-side kick/ban** for reported players
- [ ] **Performance**: hold 72 fps on Quest 3S in a full 12-player room
- [ ] **Code of conduct / terms** link next to the privacy policy

## Long term: web app vs. native app
The PWA route keeps this codebase and gets you into the store fastest. A native rebuild
(Unity + Meta XR SDK) would be a large rewrite. It would buy better performance headroom, Meta
accounts/friends/party invites, in-app purchases and voice chat. Worth considering once the game proves popular.
