# WallyPad Test Notes

**Test date:** 2026-11-08  
**Environment:** Windows; Node.js 24.14.0; npm 11.15.0; Vite 8.3.6;
TypeScript 6.0.3; Vitest 5.1.0

## Automated results

The initial suite passed all 11 tests on 2026-11-08. The Phase 2 suite passed
all 16 tests on 2026-11-09, including the original ledger and backup cases plus:

- Inline money-expression evaluation and personal-item supermarket splits.
- Weekly/monthly date grouping, category totals, and top-category summaries.
- URL-safe read-only settlement snapshot round-trip.
- AES-256-GCM encrypted backup round-trip and wrong-password rejection.

Release checks:

- `npm run test` — passed
- `npm run lint` — passed
- `npm run build` — passed

### 2026-12-23 full QA pass

All 52 automated tests, lint and the build passed. The app was also driven in
Chromium at 340, 390 and 1280 px, in light and dark mode:

- Every screen, empty and with the demo ledger; no content past the screen edge.
- Two devices in one room, against a simulated Supabase: joining, adding,
  editing and deleting bills, renaming, setting and clearing the budget, and
  merging changes made offline. Both ended identical, with no writes while idle.
- Two tabs of one profile with different Spaces open.
- An offline reload through the Service Worker keeps the app and its data.
- `supabase/schema.sql` on PostgreSQL 16: runs twice, rejects a wrong PIN, and
  does not expose households or PIN hashes to direct reads.

Not covered: a real Supabase project, real phones, and the update prompt.

## Hands-on release checklist

These are manual release checks and remain unchecked until performed on the
target browser/device:

- [ ] Confirm the installed PWA manifest shows WallyPad with both PNG icons.
- [ ] Install the app and confirm it launches in standalone display mode.
- [ ] Load the app once, go offline, and confirm the cached app shell opens.
- [ ] Confirm household data remains available after an offline reload.
- [ ] Publish a new version and confirm the update pill appears.
- [ ] Dismiss the update prompt and confirm the current app remains usable.
- [ ] Reopen the prompt, save or cancel any open form, then choose **Update Now**.
- [ ] Confirm the updated app reloads and saved household data remains available.
- [ ] Export a JSON backup, import it, verify the preview, and confirm the
  restored ledger and balances.
