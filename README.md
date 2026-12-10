# WallyPad

An offline-capable shared-expense tracker for student housemates in Sri Lanka.
WallyPad keeps the household ledger on the device, helps make shared costs
clear, and works without cloud accounts.

## Project Overview & Problem Statement

Housemates often need a simple way to track shared bills, agree how each bill
should be split, and see who needs to pay whom. WallyPad is a mobile-first
Progressive Web App (PWA) designed for student households using Sri Lankan
rupees (LKR). Housemates can track bills, split costs equally or by custom
exact amounts, and settle debts without creating cloud accounts. Household
data is stored locally in the browser, so the app remains useful when offline
after it has been loaded.

## Live Demo & Screenshots

- **Cloudflare Pages demo:** [https://wallypad.pages.dev/]
  *(deployment URL placeholder)*

Add current product screenshots at the paths below:

![WallyPad desktop overview screenshot](docs/screenshots/desktop.png)

![WallyPad mobile overview screenshot](docs/screenshots/mobile.png)

![WallyPad three-member demo fixture showing household balances and suggested repayments](docs/screenshots/demo-fixture.png)

The demo fixture uses three housemates—Manuja, Nimal, and Kavindu—with shared
expenses totaling LKR 5,100.00.

## Key Features

- Start as a guest with just a name: no email, password or sign-up. Several
  people can keep separate guest profiles on one device.
- Create and manage a household profile and its members.
- Record household expenses and assign who paid.
- Split a bill equally or enter custom shares that must exactly match the
  expense total.
- Enter simple addition/subtraction expressions and optionally deduct
  housemates' personal items before equally splitting a supermarket bill.
- Calculate member balances from the ledger and suggest settlements using a
  greedy repayment-matching algorithm.
- Record repayments, review repayment history, and delete a recorded repayment
  to reverse its effect on balances.
- Keep multiple isolated local Spaces with selectable theme accents and
  optional monthly category budgets.
- Preview weekly/monthly spending, then print a detailed report to PDF or
  export the ledger as CSV.
- Copy a WhatsApp settlement summary or share a compact read-only settlement
  snapshot link.
- Persist household ledgers and Spaces in browser IndexedDB.
- Optionally sync a Space live across devices with a room code and PIN;
  concurrent records merge and deleted records are retained as tombstones.
- Join a shared room from an invite link, while keeping the local ledger usable
  offline and retrying pending cloud changes when connectivity returns.
- Cache the app shell and static assets with a Service Worker for offline
  reloads, and prompt users when an app update is ready.
- Export and import JSON backups with schema, size, member-reference, date, and
  amount validation, with optional AES-256-GCM password encryption.

## Tech Stack

- React
- TypeScript
- Vite
- IndexedDB via [`idb`](https://github.com/jakearchibald/idb)
- [`vite-plugin-pwa`](https://github.com/vite-pwa/vite-plugin-pwa) and Workbox
- Vitest
- Cloudflare Pages

## Engineering Notes

### Integer-Cent Arithmetic

Money is parsed from decimal input once and stored as integer cents:
`LKR 125.50` becomes `12550`. Using integers for ledger arithmetic avoids
IEEE 754 floating-point rounding errors that can occur when decimal currency
values are repeatedly added or divided. Formatting converts the integer value
back to LKR for display.

### Deterministic Remainder Allocation

`splitEqual` calculates the base share with integer division and the remainder
with `amountCents % n`. It sorts participant IDs before assigning one extra
cent to each of the first remainder participants. The ordering is deterministic
and every share is an integer number of cents, so the shares always sum to the
exact expense total.

### Derived Balances

Balances are calculated from expense payments, expense shares, and recorded
repayments whenever they are needed. They are not stored as independently
mutable member fields. This keeps the ledger as the source of truth and means
editing an expense or removing a repayment recalculates balances without
separate balance updates becoming stale.

### Snapshot Persistence & Service Worker

Household ledgers and Space metadata are stored in the `spaces` and `settings`
object stores of the `wallypad-db` IndexedDB database. On first launch after
the rebrand, existing data is copied from `roomsplit-db` without overwriting
newer WallyPad data. The `appState` store is kept as a compatibility snapshot
for the active Space. The Service Worker is a separate layer: Workbox precaches
the built app shell and static assets,
including HTML, CSS, JavaScript, and icons, so an already-loaded app can reload
offline. The Service Worker cache does not replace or contain the household
ledger.

### Guest Profiles

WallyPad has no sign-in. On first launch the user enters a name and becomes a
guest profile stored only on that device. The profile list lives in
`localStorage` (`wallypad_profiles`, with the open profile in
`wallypad_active_profile`), and each profile has its own IndexedDB database, so
profiles never see each other's Spaces. The first profile created on a device
adopts the original `wallypad-db` database, which keeps any data saved before
guest profiles existed; every later profile gets `wallypad-db--<profile id>`,
and the original name is never reused after that profile is deleted. A new
profile starts with an empty household in which the guest is the only member
and the admin.

Settings has **Switch profile** (keeps the data) and **Delete this profile**
(permanently deletes that profile's database on this device). Clearing site
data or uninstalling the app deletes every profile, so use exports or a shared
room to keep a copy elsewhere.

### Optional Supabase Room Sync

Set `VITE_SUPABASE_URL` and either `VITE_SUPABASE_PUBLISHABLE_KEY` (recommended
for new projects) or `VITE_SUPABASE_ANON_KEY` in the local environment and in
the Cloudflare Pages build environment to enable cloud rooms. The
Supabase project must provide the `wallypad_rooms` table, the
`fetch_room_with_pin` and `upsert_room_with_pin` RPCs, and Realtime publication
for that table. The fetch RPC accepts `p_room_code` and `p_pin_hash`; the
upsert RPC accepts `p_room_code`, `p_pin_hash`, `p_household`, and
`p_deleted_ids`. The client also tries common legacy parameter names when
PostgREST returns `PGRST202`. After changing an RPC signature in Supabase,
refresh the schema cache with `NOTIFY pgrst, 'reload schema';` in the SQL
editor. Cloudflare Pages variables are embedded at build time, so add
them under the Pages build environment settings and trigger a new deployment
after changing them. Without these settings, WallyPad stays in local-only
mode.

Each Space remains stored in IndexedDB and can be edited offline. When room
sync is enabled, changes merge by record ID and deleted record IDs are shared
as tombstones; pending changes are retried after reconnecting. Room access is
based on a room code and a four-digit PIN, not user accounts. The PIN is
SHA-256 hashed in the browser before it is sent to Supabase. Share invite links
only with people you intend to give access to.

## Known V1 Limitations

- Guest profiles and their Spaces stay on one browser on one device unless the
  optional Supabase room sync is enabled. There is no user login, account
  recovery or password protection between guest profiles on a shared device.
- Moving a Space between devices or different site origins requires manually
  exporting and importing its JSON backup when cloud room sync is not enabled.
- Local browser storage is not encrypted. Exported JSON backups contain
  personal expense data unless the optional encrypted-backup export is used;
  keep both kinds somewhere private.

## Local Development & Testing Commands

Use a current Node.js installation and npm:

```sh
npm install
npm run dev
npm run test
npm run lint
npm run build && npm run preview
```

For Cloudflare Pages, build with `npm run build` and publish the generated
`dist` directory.

## Credits

Profile avatars are "Notionists" by Zoish, remixed by [DiceBear](https://www.dicebear.com/styles/notionists), licensed [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). They are generated into `src/assets/avatars/` by `npm run avatars` (`scripts/generate-avatars.mjs`).
