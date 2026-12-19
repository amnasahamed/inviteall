# InviteAll 0.6 · UX implementation guide

## Motion update

- Navigation moves in the direction of travel and mirrors in Arabic. The selected event heading and guest portrait connect the dashboard, list and Quick Send.
- Press feedback, selection haptics, inline field hints, focus highlights and switch movement clarify changes. System menus and permission prompts retain their platform behavior.
- Drag down from the sheet handle or heading to dismiss. Short drags spring back. Close, Back and Escape also work.
- Import placeholders are only present during contact reading. Empty contact and event views have gentle ambient movement.
- In the editor, Next and Back move the form between steps. The preview settles after typing pauses. Guest selection uses animated checks and totals.
- With at least four guests, the first crossing of 25%, 50% and 75% reviewed gives a progress highlight. These include skipped guests. The final review celebration remains separate.
- Returning from WhatsApp shows the guest portrait in the Undo notice. Automatic marking is still a checklist and cannot verify that a message was sent.
- Settings → Motion & touch controls haptics and animation. Reduced motion preserves functional feedback while removing decorative animation.


The numbers follow the 50-item visual audit. This is a guide to the implemented behavior and where to try it. Verification coverage is summarized below.

## Welcome and setup
1. Tap Get started to lift the heart and move the welcome portraits into setup. Device motion preferences take priority.
2. Setup explains choosing a guest, sending in WhatsApp and returning to the list.
3. Three illustrated guests and the local storage explanation lead into settings.
4. Search by country or calling code. Choose a country in onboarding or Settings. App language is separate. Import uses the selected country for local numbers.
5. Practice a swipe works with either direction or buttons and never opens WhatsApp.

## Contacts and import
6. Each event has a separate list. Choose individuals, groups or everyone. Existing events retain their previous membership on upgrade.
7. Review proposed additions, updates, duplicate matches and unusable numbers before committing. Exact phone matches merge by normalized number. Ambiguous entries still need human review.
8. New imports only join the active events you explicitly check in import review.
9. Contacts retains the latest import time, added count and exceptions. A busy state prevents repeated requests.
10. Denied permission offers system settings or manual entry. Import explains what is shared.

## Dashboard
11. The cover uses the couple’s initials with blush, ivory or plum stationery. Optional photos support vertical positioning.
12. Reviewed combines Sent and Skipped with separate segments and counts.
13. Continue restores the event, mode, group, search and list position or Quick Send guest. From top clears the session view and preserves progress.
14. A sample invitation replaces duplicate creation actions. Empty archives stay hidden.
15. The cover opens a preview. Tap the status counts to open the corresponding lists.

## Invitation studio
16. One local draft is saved as you type. Leaving offers keep or discard. Resume from Events.
17. Details and message occupy separate steps. A fixed footer and viewport handling keep actions reachable during editing.
18. The preview and WhatsApp draft share a formatter. It adds a missing invitation link and checks for missing fields and dates.
19. Localized insertion chips reveal sample values. Tap an inserted token in the text to inspect it.
20. Choose short or long examples, real guests, language and stationery or chat preview.

## Lists
21. Quick Send from search offers matching pending guests or all pending. The deck names the active scope.
22. Rows allow two name lines, show the group and emphasize the last four digits. Tap for full details.
23. Ruby Send pills sit beside Skip. Quick Send remains the primary action.
24. Drag the alphabetical index on lists of 25 or more contacts or pending guests. A large letter appears as you drag.
25. Contacts → Select supports group changes and adding several people to an event with Undo. Sending is always individual.

## Quick Send
26. Check the couple, group or query, remaining count and event totals before sending.
27. Cards have paper edges, a subtle texture, initials and a heart at the fold.
28. Swipe to reveal direction labels under the card. Haptics signal the threshold when supported.
29. Skip and Guest list stay in the footer. Undo appears once in a timed notice. Use the guest list for later status corrections.
30. Read full message opens a separate scrolling view with the guest name above it and disables deck interaction.

## Return from WhatsApp
31. Returning marks the guest Sent automatically, even when you cancel. The list explains delivery is unknown. Undo or Restore to correct it.
32. Launch failure leaves the status unchanged and offers Retry, switching clients or copying the message to the system clipboard.
33. After a restart with a saved unresolved handoff, choose Sent, Pending or keep the previous status. The app never reopens the draft automatically.
34. Resending requires confirmation showing the prior timestamp. The most recent activity appears first.
35. Completed groups offer the next pending group. Reviewing the last guest triggers hearts and a summary with skipped guests available for review.

## Personalization
36. For two numbers, select the primary or second number and remember the choice per wedding. Change it in guest details.
37. Separate display and greeting names support personal salutations in both languages.
38. Changes to event details flag personal overrides. Compare and edit or refresh them before sending.
39. View all expands the portrait strip into a grid with selection outlines and individual descriptions.
40. Removing a guest from one event retains history. Deleting the local contact removes its local history without changing the phone address book.

## English and Arabic
41. The event’s default language and guest overrides are independent of menu language. Missing message versions require input. The app does not translate text automatically.
42. Separate name fields retain both scripts for events and people.
43. Compact Arabic headers have dedicated wordmark sizing.
44. Direction-aware fields, isolated numbers and links, localized dates and normalized digits support mixed-script data.
45. Direction hints keep left for Skip and right for WhatsApp in both languages. Buttons remain available.

## Accessibility and feedback
46. Settings includes a haptics switch and explicit animation preference.
47. The dashboard title and matching guest avatar transition into their destination views.
48. Sheets focus their title, disable the background, contain keyboard navigation and restore focus when the trigger still exists. Repeated actions include guest names.
49. Status updates use a live region. Field errors, Restore and reduced-motion options remain available without animation.
50. Adjusted metadata sizes, button emphasis, typography, shadows and dark-mode stationery.

## Verification and limits
All four offline browser suites passed with a simulated native bridge. Android launched in an emulator and its denied-permission recovery opened system settings. The simulator build launched on iOS. A separate iOS test installation with fictional contacts restored the expected Quick Send guest after restart. The unsigned iPhone Release target compiled.

These checks do not certify every device, keyboard, system text size, screen reader or haptic response. Before distribution, exercise VoiceOver and TalkBack, large accessibility text, real permission prompts, two-number contacts, incoming calls and both WhatsApp clients on physical iPhone and Android hardware. No real messages were sent during development. Test builds require normal release signing and store preparation.
