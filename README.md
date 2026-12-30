# InviteAll

A local wedding guest manager for iOS 16+ and Android 11+. The installed apps use a bundled HTML/CSS/JS interface in WKWebView and Android WebView. The Swift and Java hosts own permission prompts, contact access, file storage, biometrics and WhatsApp handoff. The free app needs no server, account or API keys.

See [the 50-item implementation guide](Changes.md) for the full walkthrough and test coverage.

## Repository guide

- [iOS](ios/) and [Android](android/) wrap the [shared offline interface](web/). Run `npm ci` and `npm test` on a Mac or Linux with Google Chrome to exercise the browser tests.
- [Public landing page](public/inviteall/) and [privacy policy](public/inviteall/privacy/) are for https://inviteall.app. Run `python3 -m http.server 8080 -d public` and open [the local page](http://localhost:8080/inviteall/). The older copy at moregoodthings.in/inviteall is deployed from [moregoodthings](https://github.com/amnasahamed/moregoodthings). Keep it online while store listings link to it.
- [Checkout](website/) contains the payment site, manual activation and regional pricing. [Cloudflare](cloudflare/) runs it at https://pay.inviteall.app. See [Plans and activation](#plans-and-activation).
- [Signature kit](branding/InviteAll-Signature/) contains the selected identity. [Earlier concepts](branding/archive/), [interactive prototypes](design/prototypes/) and [version previews](design/history/) document the design process.
- [Store assets](store/) include listing screenshots and Play artwork. Run `node scripts/ios-listing.cjs` or `node scripts/android-listing.cjs` from the repository root to regenerate screenshots with sample guests.
- The first nine commits import the saved source snapshots from 0.1 through 0.6. Use the current branch for development.

### Release tooling

Use the [production checklist](qa/PRODUCTION-READINESS.md) before a rollout. Run `npm test` and `node qa/edge-cases.cjs`, then verify the packaged builds with `python3 qa/check-release.py --help` for the available checks.

Use `BUNDLETOOL` to point to a local bundletool JAR for `scripts/play.sh`. For an existing Play listing, restore the registered upload key and password under `~/.android/inviteall-upload/` first. The script stops if either is missing. It signs and validates local files without uploading them. For iOS, `scripts/upload-ios.sh` archives **and uploads** to App Store Connect using the configured Xcode team. Check signing and increment build numbers before a new upload. Keep account credentials and signing keys outside Git.

## Plans and activation

| Plan | Price | Gives |
| --- | --- | --- |
| Free | ₹0 | 10 WhatsApp drafts per local calendar day |
| Wedding Pass | ₹199 once | Unlimited drafts for 90 days. Buying again adds 90 days |
| Lifetime | ₹499 once | Unlimited drafts, no expiry |

Rupee prices and durations live only in [plans.cjs](website/plans.cjs); other countries are [worked out from them](#regional-pricing). Neither plan renews.

There are three ways to get a plan:

| | Android | iPhone |
| --- | --- | --- |
| Bought in the app | Google Play | App Store |
| Bought on the website, then Google sign-in | Yes | Yes, from 1.1 build 20 |
| Given by you | From `/admin`, by Google email or installation ID | [App Store offer code](#give-an-iphone-user-a-plan) |

Store purchases stay with the buyer’s Apple or Google Play account. The store reports them to the app at every start, and they do not reach the website’s database or the other platform.

### App Store and Google Play products

Create both products in each console with these exact IDs. The buttons appear only once the store returns the products, with the store’s own price.

| Product ID | Google Play | App Store |
| --- | --- | --- |
| `app.inviteall.mobile.pass` | One-time product | Non-renewing subscription |
| `app.inviteall.mobile.lifetime` | One-time product | Non-consumable |

The 90 days are also set as `passDays` in [plan.js](web/plan.js), so change both places. Android uses up an expired pass only when the user buys another one. Test StoreKit with a sandbox account. Check there that a non-renewing pass is still reported after a restart.

### Website plans

A website plan is a signed code tied to one installation ID. The app verifies it locally and checks for revoked gifts online. A code is issued after a verified Razorpay payment on the website, or by you. There are two ways to get it into the app:

- **Google sign-in:** the plan belongs to a Google account. The buyer signs in on the website and pays. They then tap **Open InviteAll to activate** and **Activate this phone**. Nobody copies a code: the paid page opens the app (or its Play listing), the app opens `/connect` with its ID, and the site returns the signed code through an `app.inviteall.mobile://activate` link. Someone who paid on a computer uses Settings → Your plan → Sign in with Google. Works on up to three phones per account. Reinstalling uses a new slot.
- **Pasted code (Android), from you only:** the user copies the ID from Settings → Your plan → Enter an activation code, and you send them a code from `/admin`. The website never sells this way: the payment page supports sign-in before sales open and keeps payments disabled until the live provider is configured.

An account is the email at first sign-in, pinned to Google’s permanent ID. Private passkey accounts use a random identifier and a discoverable credential instead of email. Android 0.7.2 and iPhone 1.1 (20) and later use the public key in `web/activation.js` to verify website plans. Keep the matching private key out of Git. In-app iPhone purchases still use StoreKit.

The free allowance is shared across events, resends and both WhatsApp clients. Opening failures and skips are free. Returning counts a draft even if you cancelled in WhatsApp. Undo within five seconds reverses that count. A later Restore changes guest status only. Interrupted drafts count when resolved as sent. A draft belongs to the day it opened.

Limits of an offline check: changing the phone clock can reset the free allowance or stretch a pass, and a refund cannot switch off a code already in the app. For a code you sent by hand, reinstalling or changing phones creates a new ID, so issue a new code after checking the payment ID.

### Activate a user yourself

Open [InviteAll Admin](https://pay.inviteall.app/admin) and sign in with the authorized Google account. The hosted Worker compares the verified email with its private `ADMIN_EMAIL` setting. Admin access lasts 30 minutes, is separate from customer checkout and ends on sign-out. The hosted Worker ignores the old bearer token.

1. Choose **Grant premium**, or open **Users** to find a Google account. Enter a Google email even if the recipient has never signed in. For an Android installation ID, copy the resulting code and send it privately.
2. Choose **Wedding Pass** for 7, 30, 90 or 1–3,650 custom days, or choose a last active date in your local timezone. Each pass starts immediately. **Lifetime** has no expiry. Review the recipient and plan before confirming. No payment or automatic email is sent.
3. For email grants, ask the Android recipient to open **Settings → Your plan → Sign in with Google** with that address.
4. **Activations** lists website purchases and gifts. Search by email, installation ID, payment or order ID, or note. Filter by status, inspect a record, renew an expired gift, or free the account’s three activation slots with **Reset phones**.
5. **Manage → Revoke** blocks future activations of that complimentary record. Other grants and paid plans remain independent. The updated app checks on launch, unlock, return to the foreground, reconnection and every five minutes while active. Offline or failed checks preserve access and retry. A signed revocation clears the matching activation and blocks local reuse, including after guest reset. A remaining website entitlement on the same linked account can replace it. Store purchases are evaluated independently.

The native clients POST the installation ID, code and a fresh nonce to the fixed HTTPS endpoint `/plan/status`. WebView networking remains disabled. New account codes are linked to grants by fingerprint. Legacy codes are identified by exact device code or by a unique matching account activation. A legacy account code that lost its phone mapping or matches several grants cannot be identified safely. Older app versions never check. A lifetime unlock on those versions can last indefinitely. Resetting phone slots alone does not revoke a grant.

For a self-hosted installation, run the following on the machine that holds the key and database.

```bash
PLAN_MODE=live npm run activate -- <email or installation ID> pass --days 30 --note "Name"
```

### Give an iPhone user a plan

Use a free [offer code](https://developer.apple.com/help/app-store-connect/manage-in-app-purchases/create-offer-codes-for-in-app-purchases) from App Store Connect. Apple treats it as a purchase, so the app unlocks at once and restores it like any other. It needs no server or sign-in, and it is Apple’s own route, so the ban on typed license keys does not apply.

1. The app must be live and both products approved.
2. Open the product in App Store Connect, find **Offer Codes** and create a **free** offer that every customer can use, in all countries.
3. Create **one-time use** codes. The smallest batch is 500, and codes last up to six months. They can take an hour to start working.
4. Send each user one unused code or its redemption link, and note who got it. The user needs iOS 16.3 or later and can also enter it in the App Store under their account → **Redeem Gift Card or Code**.

A customer can redeem one code per offer, so a second free Wedding Pass needs a new offer. An offer cannot be edited, and an app can have 10 active ones. These plans do not appear in `/admin`. Test with sandbox codes before the first real one.

### Store rules

Read this before you ship a build with activation on. Checked December 2026.

- **Android:** Google Play lets an app unlock something [paid for elsewhere](https://support.google.com/googleplay/android-developer/answer/10281818?hl=en-IN), but the app may not lead users to that payment. The activation screen therefore has no price, link or mention of the website, and neither do the `/connected` and `/account` pages the app opens. The tests check this. Keep it that way in the Play listing too.
- **Account deletion:** Play requires [an in-app path and a public web page](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en). The app links to `/account` from Your plan. Enter that address in Play Console, and update the Data safety form to declare email address, user IDs and purchase history.
- **iPhone:** [Guideline 3.1.3(b)](https://developer.apple.com/app-store/review/guidelines/#multiplatform-services) allows plans bought on a website if the same plans are also sold in the app. 3.1.1 bans typed license keys, so the iPhone app never shows the code field. 4.8 requires another private login option next to Google, such as Sign in with Apple. InviteAll offers an email-free passkey account alongside Google. Use `--ios` and set `IPHONE_PLANS=1` on the server.
- **Not a reader app:** the exception for apps that sell nothing in the app covers magazines, newspapers, books, audio, music and video. InviteAll does not qualify.

### Try it locally

Use Node 22.13 or newer.

1. Run `node website/key.cjs --test`, then rebuild the app. `scripts/play.sh` and `scripts/upload-ios.sh` refuse a test key.
2. Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to Razorpay **test** keys and run `npm run checkout`. Visit http://127.0.0.1:4899. Without keys it is a preview.
3. Before committing, run `git checkout web/activation.js` to put back the released setting.

### Go live on Cloudflare

`inviteall.app` serves the public page and `pay.inviteall.app` serves payments, sign-in, activation and `/admin`. The payment site is the same `website/server.cjs`, running in one Durable Object with its own SQLite database. Run these on your own computer, in the repository:

1. Sign in with `npx wrangler login`, then run `npm run deploy:site` and `npm run deploy:pay`. Cloudflare creates the DNS records and certificates. The payment site loads but sells nothing until step 5.
2. Run `node website/key.cjs --live --site https://pay.inviteall.app`. It creates `~/.inviteall-plan-live.pem` and puts the public half in the app. Back the file up privately and never commit it. If you lose it, new codes need a new app release. If it leaks, anyone can make codes. Commit the updated `web/activation.js`: the public half is not secret, and a release built without it drops every buyer to the free plan.
3. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), set up the consent screen with the `openid` and `email` scopes and publish it. Create an OAuth client of type **Web application** with the redirect URI `https://pay.inviteall.app/auth/callback`. No Android client is needed.
4. In Razorpay, turn on automatic capture and add the webhook `https://pay.inviteall.app/webhook` for `payment.captured` and `refund.processed`.
5. Store each secret. The command asks for the value and Cloudflare never shows it again:

   ```bash
   npx wrangler secret put PLAN_SIGNING_KEY -c cloudflare/pay.jsonc < ~/.inviteall-plan-live.pem
   ```

   Do the same, without the `<` part, for `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_KEY_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ADMIN_EMAIL` (one exact, verified Google address). The site shows errors while a pair is half set.
6. Make one real purchase, sign in from a phone, then refund it. Build the app with `scripts/play.sh`.

The database holds emails, Google account IDs, installation IDs, plans, payment IDs and your notes, and no guest data. Cloudflare can restore it to any point in the last 30 days. Deleting the `inviteall-pay` Worker deletes it. Give plans from `/admin`: the `npm run activate` command reaches only a self-hosted database.

To host it elsewhere, run `node website/server.cjs` behind HTTPS as one process with a persistent disk, pass on the original `Host` header, and set the same names as environment variables plus `PLAN_MODE=live`, `PUBLIC_ORIGIN`, `PLAN_DB`, `HOST` and `PORT`. Leave local prices off there unless Cloudflare is in front, because the country comes from its `CF-IPCountry` header.

The server charges its own prices, checks every payment against Razorpay before granting a plan, and grants one plan per order. If Razorpay is unreachable when a buyer activates a phone, a plan already on record still activates. Refunds reported by the webhook still apply. If a buyer closes the page early, reopening it in the same browser recovers the code. See [Razorpay Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).

### Regional pricing

[The price list](website/regional-pricing.csv) covers 218 countries. `npm run prices` rebuilds it, and `website/prices.json` for the checkout, from the rupee prices. Run it about twice a year, review the change, then deploy. Each country uses the first of these that gives a believable price:

1. **App prices**, in high-income countries only: the US price moved by what popular apps charge there, from the [Global App Store Price Index](https://opentherank.com/app-price-index/) by OpenTheRank ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). It covers nine such countries.
2. **Household PPP**: the rupee price × the country’s [World Bank household PPP](https://data.worldbank.org/indicator/PA.NUS.PRVT.PP) ÷ India’s.
3. **GDP PPP**, in the same way.
4. **Income group**: the middle dollar price of countries with similar incomes.

Prices are rounded to familiar amounts. Currencies Razorpay does not list are charged in US dollars. The files do not include sales tax or VAT.

**Website:** local prices are **off** (`REGIONAL_PRICES` is `0` in [pay.jsonc](cloudflare/pay.jsonc)), so everyone pays in rupees. To switch them on, activate [international payments](https://razorpay.com/docs/payments/international-payments/) in Razorpay, set it to `1`, deploy, and make one payment from abroad before you advertise. Check that the plan is given even if the card converts the currency, and that an Indian card works for someone living abroad. The country is where Cloudflare sees the visitor, so a VPN can get another country’s price. Unknown countries pay the US price.

**App stores:** enter the prices per country in [Play Console](https://support.google.com/googleplay/android-developer/answer/6334373) and [App Store Connect](https://developer.apple.com/help/app-store-connect/manage-in-app-purchases/set-a-price-for-an-in-app-purchase/), choosing the nearest price offered. The app shows whatever the store charges.

## First run

1. Choose your country during setup. Select English or Arabic from App language and choose your preferred WhatsApp app. You can change all three in Settings. Use + and the complete international number for contacts from other countries.
2. On Android 17 or later select the numbers to share in the system contact picker. Review and confirm an import or continue without syncing. The Contacts tab supports manual entries, local nicknames, optional avatars and custom groups. The sample faces on the welcome screen are decorative.
3. Create an event with your invitation URL. Preview the message in your chosen language. Save the event and choose individuals, groups or all contacts. Tap a name to preview an individual message. Send opens the selected WhatsApp client. Confirm the recipient and send there.
4. Returning to InviteAll marks the guest Sent. If you cancel, use Undo within five seconds or Restore from Sent. This is a personal checklist. It cannot verify delivery, read status or whether you pressed Send. After an interrupted handoff, check the conversation before resolving the recovery prompt.
5. Quick Send works through pending contacts. Swipe right to open a draft and left to skip. Use the filter to choose a group.

## Country and language

Country sets how local numbers are interpreted. Switching countries does not rewrite existing international numbers. The country picker accepts names in English or Arabic, everyday names such as UAE or England, small misspellings, two-letter codes and calling codes. Older installs retain their saved prefix. For ambiguous prefixes, choose a country in Settings.

Arabic is always available through App language. The app shows additional Arabic fields for a supported Arabic-speaking country until a language is explicitly chosen. Choosing English hides those extra fields. Choosing Arabic enables them anywhere. Existing Arabic messages, names and guest language selections are preserved.

## Motion and feedback

Drag down on the heading of an open sheet to dismiss it. You can always use Close. Progress milestones count both sent and skipped guests. A guest portrait in the return notice identifies the contact you can restore with Undo.

Portraits orbit the welcome envelope and stay upright. Pending guests cycle across the event dashboard every 3.5 seconds. This changes only the preview order. Both animations respect Reduce motion.

Quick Send shows a direction label during a swipe. A light tick signals the threshold. Release before it to cancel or drag back to center. You can also use the buttons. Tap the welcome envelope for a shower of hearts. The Undo timer lasts five seconds. A completed review counts sent and skipped separately.

Settings → Motion & touch lets you disable haptics or reduce motion. System reduced motion takes precedence. Haptic availability depends on the phone and its settings.

## Building

- iOS — Open ios/InviteAll.xcodeproj in Xcode. Select the InviteAll scheme and an iPhone simulator. For a phone, choose your Apple signing team, a registered bundle identifier and the device, then Run. scripts/ios.sh produces a simulator build under build/ios/Build/Products/Debug-iphonesimulator. The simulator build cannot be installed on a physical phone.
- Android — Install JDK 17, Android SDK Platform 37.0 and Build Tools 36.0.0. Set JAVA_HOME and ANDROID_HOME if outside the Homebrew defaults. Run scripts/android.sh from a Bash shell on macOS or Linux. The Gradle wrapper downloads Gradle and the Google Play billing library, which adds the internet permission. The app’s own web view still blocks all network access. Install with adb install -r build/InviteAll.apk on an authorized test phone. Do not distribute the debug APK as a store release. Raise versionCode in android/build.gradle before each upload.
- Tests — npm ci, then npm test with Chrome installed. To run some of them, name them: npm test -- flows plans. Set CHROME if its executable is not found. GitHub runs the tests and builds both apps on every push. The tests run the actual UI offline with an instrumented native bridge. Neither the npm dependencies nor the tests are shipped in the app.

## Guest lists

[lists.js](web/lists.js) holds custom groups, pasted lists and the guest status file. Contacts store a group's position, so deleting a group moves the later ones down. **Paste a list** accepts one guest per line and uses the same review screen as a contact import. **Export guest status** in the event menu saves an unprotected CSV file where the user chooses.

## Backup

Settings → Privacy & data → **Back up guest list** saves a password-protected JSON file wherever the user chooses. **Restore a backup** is there too, and on the welcome screen. The file works on both iPhone and Android. A forgotten password cannot be recovered.

[backup.js](web/backup.js) encrypts the file with AES-256-GCM and a key from PBKDF2-SHA-256 (600,000 rounds). It holds guests, events, statuses, messages, cover photos, templates, groups, an unfinished draft and preferences. It leaves out the plan, installation ID, device lock and daily usage, which stay with the phone. Restoring replaces the current guest list after a confirmation. Every field is checked against a list in `clean`, so **add any new saved field there** or it will be lost on restore.

## Data and platform limits

InviteAll stores a single encrypted snapshot with AES-GCM. The key is held by the iOS Keychain or Android Keystore. The snapshot is excluded from normal backup and the device lock option uses the OS biometric or device credential prompt. There is no server copy or account recovery. Users can save their own copy: see [Backup](#backup). Settings can erase all local events and contacts. The app does not write to the system address book.

Refresh merges phone entries based on normalized numbers and preserves locally edited names. Numbers removed from the device stay in the local list. A person with more than two numbers may have multiple entries. The local address book is shared. Each event has an independent guest list. Status and individual messages are event-specific. Import is user-initiated. Reopen Contacts and tap Sync after phone-book changes.

Android targets com.whatsapp or com.whatsapp.w4b explicitly. iOS requests whatsapp or whatsapp-smb. The Business scheme is best effort. If unavailable, InviteAll leaves the guest unchanged and the sender can switch clients from the recovery sheet. The chosen number and personalized text are passed to WhatsApp, whose own privacy settings apply.

Before release, test on physical phones with both WhatsApp variants, including Arabic names, emoji, URLs with query strings, multi-number contacts, cancellation, switching clients, background locking, permission denial and changes to limited contacts access. Confirm signing, privacy declarations and store metadata. This is an early test build.

## Layout

- web/ contains the shared offline interface, phone-number library, brand assets and font licenses.
- android/ contains the Android manifest, resources and Java activity.
- ios/ contains Swift code, the Xcode project and app icon.
- scripts/ contains repeatable build commands.
- tests/ contains the UI integration checks.
