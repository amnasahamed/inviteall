# InviteAll

A local wedding guest manager for iOS 16+ and Android 11+. The installed apps use a bundled HTML/CSS/JS interface in WKWebView and Android WebView. The Swift and Java hosts own permission prompts, contact access, file storage, biometrics and WhatsApp handoff. No development server, account or API keys are needed.

See [the 50-item implementation guide](Changes.md) for the full walkthrough and test coverage.

## Repository guide

- [iOS](ios/) and [Android](android/) wrap the [shared offline interface](web/). Run `npm ci` and `npm test` on a Mac with Google Chrome to exercise the browser tests.
- [Public landing page](public/inviteall/) and [privacy policy](public/inviteall/privacy/) mirror the More Good Things site. Run `python3 -m http.server 8080 -d public` and open [the local page](http://localhost:8080/inviteall/). Production is deployed from [moregoodthings](https://github.com/amnasahamed/moregoodthings).
- [Checkout](website/) contains the test server and regional pricing. The store builds have the payment pilot disabled.
- [Signature kit](branding/InviteAll-Signature/) contains the selected identity. [Earlier concepts](branding/archive/), [interactive prototypes](design/prototypes/) and [version previews](design/history/) document the design process.
- [Store assets](store/) include listing screenshots and Play artwork. Run `node scripts/ios-listing.cjs` or `node scripts/android-listing.cjs` from the repository root to regenerate screenshots with sample guests.
- The first nine commits import the saved source snapshots from 0.1 through 0.6. Use the current branch for development.

### Release tooling

Use `BUNDLETOOL` to point to a local bundletool JAR for `scripts/play.sh`. For an existing Play listing, restore the registered upload key and password under `~/.android/inviteall-upload/` first. The script generates a new key if both are missing. For iOS, `scripts/upload-ios.sh` archives **and uploads** to App Store Connect using the configured Xcode team. Check signing and increment build numbers before a new upload. Keep account credentials and signing keys outside Git.

## Free beta and private payment pilot

The default build is free and has no purchase link or test receipt form. Each installation gets ten WhatsApp drafts per local calendar day, shared across events, resends and both WhatsApp clients. Opening failures and skips are free. Returning counts a draft even if you cancelled in WhatsApp. Undo within five seconds reverses that count. A later Restore changes guest status only. Interrupted drafts count when resolved as sent. A draft belongs to the day it opened.

The local counter is for beta testing. Clock changes, data deletion or reinstalling can reset it. No sign-in, cross-device purchase recovery or live payments are enabled.

### Local India checkout

Use Node 22 or newer. Run `npm run checkout` and visit http://127.0.0.1:4899 for a preview. The website runs separately from the bundled app.

1. For private testing only, run `node website/key.cjs --pilot` before rebuilding both apps. It creates a local test key at `~/.inviteall-razorpay-test.pem` and puts only the public key into the app. The prebuilt Private-pilot apps use the original development machine’s key.
2. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in the server process environment using a Razorpay test account. Restart the checkout. It rejects live keys. Enable automatic capture and check UPI and card availability in the test account.
3. In the pilot app open Settings → Your plan → Test lifetime access. Copy the random installation ID into the site. Complete the ₹499 one-time test checkout using Razorpay test details. Paste the receipt back on the same installation. No contact list, phone number or invitation is sent by the app to the website.
4. Keep the server running until verification completes. Pending orders expire in an hour or on restart. The server checks the checkout signature, payment ID, order, captured amount, refund amount and currency. It signs a device-specific test receipt. After activation, offline verification cannot detect subsequent refunds. This is a sandbox demonstration only.
5. Run `node website/key.cjs` without flags and rebuild for a free beta. Verify `web/pilot.js` sets pilotKey to null. Keep the private key outside version control. Never distribute a pilot build through the stores.

Before selling, implement durable account-based lifetime access and restore, verified payment webhooks, refund handling, store billing and any applicable regional program requirements. Follow [Razorpay Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/#business) and [Google Play payments policies](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en-IN).

### Regional pricing

[Price worksheet](website/regional-pricing.csv) uses ₹499 multiplied by the market’s 2025 [World Bank household consumption PPP](https://data.worldbank.org/indicator/PA.NUS.PRVT.PP) divided by India’s. These are reference values in local currency. Only India is configured for sandbox payments. Review local taxes, rounding, storefront tiers and billing country verification before expanding. The contact country selector has no effect on prices.

## First run

1. Choose your country during setup. Select English or Arabic from App language and choose your preferred WhatsApp app. You can change all three in Settings. Use + and the complete international number for contacts from other countries.
2. Review and confirm an import or continue without syncing. The Contacts tab supports manual entries, local nicknames, optional avatars and custom groups. The sample faces on the welcome screen are decorative.
3. Create an event with your invitation URL. Preview the message in your chosen language. Save the event and choose individuals, groups or all contacts. Tap a name to preview an individual message. Send opens the selected WhatsApp client. Confirm the recipient and send there.
4. Returning to InviteAll marks the guest Sent. If you cancel, use Undo within five seconds or Restore from Sent. This is a personal checklist. It cannot verify delivery, read status or whether you pressed Send. After an interrupted handoff, check the conversation before resolving the recovery prompt.
5. Quick Send works through pending contacts. Swipe right to open a draft and left to skip. Use the filter to choose a group.

## Country and language

Country sets how local numbers are interpreted. Switching countries does not rewrite existing international numbers. The country picker accepts names, two-letter codes and calling codes. Older installs retain their saved prefix. For ambiguous prefixes, choose a country in Settings.

Arabic is always available through App language. The app shows additional Arabic fields for a supported Arabic-speaking country until a language is explicitly chosen. Choosing English hides those extra fields. Choosing Arabic enables them anywhere. Existing Arabic messages, names and guest language selections are preserved.

## Motion and feedback

Drag down on the heading of an open sheet to dismiss it. You can always use Close. Progress milestones count both sent and skipped guests. A guest portrait in the return notice identifies the contact you can restore with Undo.

Portraits orbit the welcome envelope and stay upright. Pending guests cycle across the event dashboard every 3.5 seconds. This changes only the preview order. Both animations respect Reduce motion.

Quick Send shows a direction label during a swipe. A light tick signals the threshold. Release before it to cancel or drag back to center. You can also use the buttons. Tap the welcome envelope for a shower of hearts. The Undo timer lasts five seconds. A completed review counts sent and skipped separately.

Settings → Motion & touch lets you disable haptics or reduce motion. System reduced motion takes precedence. Haptic availability depends on the phone and its settings.

## Building

- iOS — Open ios/InviteAll.xcodeproj in Xcode. Select the InviteAll scheme and an iPhone simulator. For a phone, choose your Apple signing team, a registered bundle identifier and the device, then Run. scripts/ios.sh produces a simulator build under build/ios/Build/Products/Debug-iphonesimulator. The simulator build cannot be installed on a physical phone.
- Android — Install JDK 17, Android SDK Platform 36 and Build Tools 36.0.0. Set JAVA_HOME and ANDROID_HOME if outside the Homebrew defaults. Run scripts/android.sh from a Bash shell on macOS or Linux with zip installed. The script uses the standard Android debug keystore or creates a local test key. Install with adb install -r build/InviteAll.apk on an authorized test phone. Do not distribute the debug APK as a store release.
- Tests — npm ci, then npm test with Chrome installed. Set CHROME if its executable is outside the macOS default path. The tests run the actual UI offline with an instrumented native bridge. Neither the npm dependencies nor the tests are shipped in the app.

## Data and platform limits

InviteAll stores a single encrypted snapshot with AES-GCM. The key is held by the iOS Keychain or Android Keystore. The snapshot is excluded from normal backup and the device lock option uses the OS biometric or device credential prompt. There is no server copy or account recovery. Settings can erase all local events and contacts. The app does not write to the system address book.

Refresh merges phone entries based on normalized numbers and preserves locally edited names. Numbers removed from the device stay in the local list. A person with more than two numbers may have multiple entries. The local address book is shared. Each event has an independent guest list. Status and individual messages are event-specific. Import is user-initiated. Reopen Contacts and tap Sync after phone-book changes.

Android targets com.whatsapp or com.whatsapp.w4b explicitly. iOS requests whatsapp or whatsapp-smb. The Business scheme is best effort. If unavailable, InviteAll leaves the guest unchanged and the sender can switch clients from the recovery sheet. The chosen number and personalized text are passed to WhatsApp, whose own privacy settings apply.

Before release, test on physical phones with both WhatsApp variants, including Arabic names, emoji, URLs with query strings, multi-number contacts, cancellation, switching clients, background locking, permission denial and changes to limited contacts access. Confirm signing, privacy declarations and store metadata. This is an early test build.

## Layout

- web/ contains the shared offline interface, phone-number library, brand assets and font licenses.
- android/ contains the Android manifest, resources and Java activity.
- ios/ contains Swift code, the Xcode project and app icon.
- scripts/ contains repeatable build commands.
- tests/ contains the UI integration checks.
