# InviteAll QA report

For the current release decision, see the [production readiness checklist](PRODUCTION-READINESS.md). The checks below are the earlier verification before release signing, the system contact picker and accessibility work.

## Initial fix verification · Android 0.7.3 (17)

All 15 repository suites and all 40 [regression checks](edge-cases.cjs) passed. The latter include the ten original failures and nine more checks. CI runs the additional checks and Android lint on pushes and pull requests.

| Area | Changes verified |
| --- | --- |
| Destination and export | The guest list shows the remembered second number. The CSV uses the selected event’s current preference. Removed preferences are cleaned on edit, migration and backup. |
| Messages | The formatter checks full invitation links. Contact name and greeting edits prompt review of personal messages. A cancelled import leaves messages alone. |
| Import | The review counts changed contacts by ID and shows the last four digits. The paste parser accepts two spaced numbers when there is a single valid split. |
| Backup and lock | Full messages survive the encrypted round trip. Oversized backup files are rejected before export. A dirty contact form stays in memory while locked and returns after authentication. It does not survive process termination. |
| Purchases | Lifetime owners no longer see a purchase button and stale purchase taps are ignored. Active passes can still upgrade. iPhone restoration is available without product prices, with separate failure and empty-result messages. |
| Android interface | Back uses the AndroidX dispatcher. The crest uses embedded SVG data. The app supports rotation, splits deep link attributes, and explicitly opts out of automatic backups. JavaScript remains necessary for the bundled UI. A local lint annotation documents this exception. |
| Native checks | The iOS simulator build compiled. On Android 15, a synthetic contact created in build 16 remained available after installing build 17 over it. Rotating to landscape kept the contact visible. Back returned to Events. |

**Build and package checks** · [Verification output](verification.txt)

- The original APK included AndroidX Fragment 1.1.0 through Play Billing and Google Play services. Both new packages contain Fragment 1.9.2. Gradle 9.9.4 and Android Gradle Plugin 9.5.3 build against API 37 with a minimum of API 30.
- Debug lint found no issues. Release lint, the Android build, debug signature verification and the iPhone simulator build passed. The compiler and Gradle still report deprecation notices.
- All 51 shared interface files match the source in the debug APK, release AAB and iPhone simulator build. The release AAB is unsigned. Nothing was published.
- The final Android activity opened in 1.565 seconds during the upgrade test. Play Billing now initializes when the bundled interface first requests store data. The earlier timeout and blocked crest did not recur. The original timeout's cause remains uncertain.
- Runtime testing used Android 15. Android 17 behavior, physical-device integrations and real purchases remain unverified.

The [original evidence](results.txt) and observations below describe build 16. Source line references in the original findings refer to that earlier snapshot.

## Original audit · 29 December 2026

Android 0.7.2 (16) · Android 15 emulator with WebView 124 · iPhone 17e simulator with iOS 27.0 · Chrome 159 · Node 26.12.0

The original build could show a different number from the draft destination, export a removed number or omit the invitation URL. No real guests, messages or payments were involved.

### Original results

| Check | Result |
| --- | --- |
| Repository tests, `npm test` | All 15 suites passed, including the 5,000-contact case, backup and recovery, English and Arabic UI, activation, pricing, checkout and local Cloudflare integration. Google, payments and mobile bridge responses were simulated. |
| [Additional tests](edge-cases.cjs) | **21 passed, 10 failed** in each of two identical runs. The checks include the public sample demo at widths of 320, 390 and 1,280 pixels. The failures are listed below. |
| Android debug build and APK verification | Passed. The SDK emitted a metadata version warning and the compiler reported deprecated APIs. |
| Android lint and unit tests | **Lint failed with 1 error and 7 warnings**. Gradle reported no Java unit test sources. |
| Android device checks | Passed onboarding, Back from setup, country selection, permission denial, manual entry, empty address book import after granting access, event creation, guest selection and persistence after restarting. Neither WhatsApp app was installed. Both failures kept one guest pending and 10 free drafts. See the separate runtime observations below. |
| iOS debug build and launch | Passed. Verified that the welcome screen rendered on a temporary simulator. Other iPhone-specific flows used simulated bridge responses. |

### Ten original edge cases

The priorities are recommendations. Each test runs independently with synthetic data.

| # | Priority | Reproduction and result | Suggested change |
| --- | --- | --- | --- |
| 1 | High | Give a guest two numbers and select the second as preferred for this event. The guest list showed **0111**, while Send passed **0112** to the WhatsApp bridge. | In [app.js line 784](../web/app.js#L784), display the same event-specific number used by [handoff](../web/journey.js#L299). Identify it as the second number. |
| 2 | High | Remember the second number, remove it in Edit contact, then export guest status. The CSV still contained **0112**. A new draft correctly used **0111**. | Clear obsolete preferences across events on [contact edit](../web/app.js#L965). Check that the saved number still belongs to the guest during [export](../web/lists.js#L141). |
| 3 | High | Set the event link to `https://example.org/wedding`. Replace the message with `Map https://example.org/wedding-map`. The outgoing draft contained only the map link. | Match complete URLs in the [formatter](../web/studio.js#L80). A substring of another URL should not count as the invitation. |
| 4 | Medium | Save a message containing 20,000 letters followed by ` END {link}`. Encrypt and reopen the backup. **20,011 characters became 20,000**, silently losing the suffix. | Align [backup limits](../web/backup.js#L49) with editor validation. Preserve accepted content or warn before saving. Review the same limit for templates and individual messages. |
| 5 | Medium | Save a personal message with an extra sentence, then change Omar’s greeting name to Uncle Ali. Send still prepared “Hello Omar” without warning. The default message updated correctly. | Flag affected [personal messages](../web/journey.js#L247) for review when a name or greeting changes. Preserve intentional personal wording. |
| 6 | Medium | Enable app lock, start adding Mira, background the app, then unlock. The unsaved contact form disappeared. Unsaved event fields survived the same sequence. | Keep a temporary in-memory draft for unsaved contact fields and restore it after successful unlock. [The lock screen closes the sheet](../web/app.js#L125). |
| 7 | Medium | Simulate an active Lifetime purchase with a Lifetime price available. Your plan still offered Lifetime. Tapping it sent another purchase request to the bridge. No charge was attempted through a real store. | Hide the redundant [Lifetime offer](../web/plan.js#L61) and guard the purchase action. Keep the upgrade available to Wedding Pass owners. |
| 8 | Medium | Simulate an iPhone store response with no prices. Restore purchases disappeared. With a price present, the restore button correctly invoked the bridge. | Make [Restore purchases](../web/plan.js#L224) available independently of price loading. Give feedback if the store cannot be reached. |
| 9 | Low | Import two existing contacts at different numbers, both renamed Sam. Review reported one update and confirmation changed two records. | Count [updates](../web/people.js#L392) by guest ID. Show enough digits in the review to distinguish identical names. |
| 10 | Low | Paste `Mira 415 555 0114 415 555 0115`. The parser found zero usable numbers. A comma between the two formatted numbers preserved both. | In the [list parser](../web/lists.js#L94), handle an unambiguous two-number split or request a separator in the form. |

### Original native observations

- **Android crest rendering.** WebView blocked the CSS mask for `file:///android_asset/art/crest.svg` on three launches. This affects the decoration around the initials. The [stylesheet](../web/interface.css#L266) references a local file. The [Chrome test launcher](../tests/browser.cjs) uses `--allow-file-access-from-files`. Use an inline asset and verify it in the native WebView.
- **Android Back lint failure.** Lint flagged [onBackPressed](../android/src/app/inviteall/mobile/MainActivity.java#L112) under GestureBackNavigation. The activity also [registers a newer callback](../android/src/app/inviteall/mobile/MainActivity.java#L93) on API 33 and above. The Android 15 Back key worked. Test the Android 16 predictive gesture before deciding whether to migrate or document a narrow lint exception. Warnings concern manifest data tags, orientation, build tools, WebView JavaScript and backup rules.
- **One startup timeout.** The first Android launch took 15 seconds and logged an application-not-responding event while the machine was under heavy simulator load. Three subsequent cold launches took 0.98–1.43 seconds. These are activity display times. The cause remains unconfirmed.

## Reproduction and scope

Run from the repository root with Chrome and the native SDKs installed.

```sh
npm ci
npm test
node qa/edge-cases.cjs
npm run android
npm run ios
android/gradlew -p android testDebugUnitTest lintDebug
```

The extra script returns exit code 1 while cases fail. It runs outside the standard suite. This snapshot has no Git metadata.

The [original results](results.txt) include both initial test summaries and selected Android evidence. The temporary devices were removed after testing.

**Still unverified** are actual WhatsApp delivery and cancellation, production sign-in and payment providers, store purchases and refunds, physical biometrics, real contact libraries and limited access, file-provider behavior on physical devices, VoiceOver, TalkBack and other OS versions. This was a local functional audit with selected boundary cases.
