# Black Rose Lounge — website + admin panel

Next.js 15 (App Router) · TypeScript · Supabase · Vercel.

Concept **B** from the design phase, productionised. The static concept in
`/home/user/blackrose_concept_b.html` stays the design reference; this repo is the site.

```bash
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000 (persists menu + bookings in .data/ without Supabase)
npm run build && npm start
npm test           # hours, stores, branding, reservation API + SQL migration checks
```

The `next` → `postcss` npm override selects a patched PostCSS 8.x while this version of
Next.js specifies an older vulnerable release. Re-evaluate the override when upgrading
Next.js and rerun the build and tests.

## Two front doors

| Route | Who | What |
| --- | --- | --- |
| `/` | guests | the lounge: hero, room, interactive digital menu book, the week, inside, reserve |
| `/menu` | guests (QR / table) | standalone full-screen interactive flipbook digital menu |
| `/admin/login` | the owners | password, 12-hour session |
| `/admin/bookings` | the owners | table requests, manual text/call shortcuts, status |
| `/admin/menu` | the owners | add / edit / hide / delete chapters, items, Shot/Bottle & Full/Half prices |

The admin is a different room on purpose: daylight-legible, no glass, no animation, no
brand ornament. The site's decorative layers are scoped to a `.site` wrapper in the
`(site)` route group so none of it can leak into a work screen.

## Where things live

| Path | What |
| --- | --- |
| `content/site.ts` | **Everything static the owners change**: address, phones, hours, the week, gallery captions, socials. |
| `content/blackrose-menu.json` | Official 6-chapter, 125-item Black Rose menu with sub-headings, Shot/Bottle & Full/Half columns, inline Friday Happy Hour prices, and bespoke chapter plates. |
| `components/DigitalMenuBook.tsx` | Interactive editorial flipbook menu (cover, 7 two-page chapter spreads including live-compiled Friday Happy Hour, 3D corner drag/swipe, live search). |
| `lib/hours.ts` | `venueStatus()` — open/closed in East Africa Time, past-midnight spill included. |
| `lib/menu.ts` | Menu read + `formatPrice` / `parsePrice` (minor units, no float money). |
| `lib/supabase.ts` | Server-only REST client. Service-role key never reaches the browser. |
| `lib/auth.ts` | Signed-cookie session (HMAC + expiry, constant-time compare). |
| `lib/store.ts` | Reservation read/write path: Supabase, or `.data/reservations.json` in local dev. |
| `lib/local-store.ts` | Atomic JSON persistence in `.data/` for local development (menu + bookings). |
| `app/api/reservations` | Public form endpoint: validate → throttle → persist → `BR-XXXXX`. |
| `app/api/admin/login` | Password → session cookie. JSON or form POST. |
| `app/admin/actions.ts` | All admin mutations, each re-checking the session. |
| `supabase/` | Migration + notes for the reservation and menu tables. |
| `scripts/import-menu.ts` | Bulk-load a menu from JSON (see `menu.example.json`). |

## PWA branding

The PWA and browser icons use the complete venue illustration already stored as
`public/img/watermark.jpg`. Their paths are centralised in `lib/brand-assets.ts` and
pre-cached in `public/sw.js`; the existing face-only mark remains available for other
site and admin uses. `scripts/generate-brand-icons.sh` regenerates the checked-in icon
sizes with ImageMagick. App and Apple icons have a small ochre surround, while the
Android maskable versions fit the entire artwork inside the required circular safe zone.
Run `npm run test:branding` after changing the artwork or icon paths.

## The menu is data, not markup

The page renders whatever is in `menu_categories` / `menu_items`, in the owners' order.
Hiding an item (`is_available = false`) takes it off the site without deleting it — that is
the button for a serve you have run out of. Prices are stored in **minor units**
(`price_cents`) and formatted at render, so no float maths ever touches money.

In the admin Menu, **Add a category** is at the top; a newly created category opens
automatically. Choose a category from the contents list to manage its items, including
hidden categories and any uncategorised items. On smaller screens, the category picker
stays available while scrolling. Save edits before switching categories.

A unique index on `(category_id, lower(name), lower(group_name))` makes a duplicate within a chapter and group impossible.
Re-importing the same JSON updates prices rather than duplicating the menu.

```bash
npx tsx scripts/import-menu.ts content/blackrose-menu.json --dry-run   # see what would change
npx tsx scripts/import-menu.ts content/blackrose-menu.json             # add / update
npx tsx scripts/import-menu.ts content/blackrose-menu.json --replace   # wipe and reload
```

See `supabase/README.md` for the existing project, migration history, and the staged
reservation rollout. Do not assume a checked-in migration has been applied.

## Reservation requests and manual replies

**No SMS provider, sender, notification worker, or staff alert is configured.** The
website gives guests an on-screen reference, but sends no SMS. Hosts must regularly check
`/admin/bookings`, verify availability, and reply themselves; status changes do not notify
anyone. No callback deadline or table hold is guaranteed. If a response is lost, the guest
should call before retrying because form submission itself is not idempotent.

For each request, the host checks availability and contacts the guest. Where phone/SMS
consent is recorded and the number is suitable for the shortcut, **Text from your phone**
opens the host's device messaging app addressed to the guest. The host writes and sends
their own message. It has no prewritten body and does not send automatically; availability
of an SMS app and text capability depends on the device and number. Known fixed-line and
invalid numbers have no shortcut. Older records without recognised SMS consent also have
no shortcut; call rather than assume permission to text. Once the booking is approved and
the guest has been contacted, the host selects **Confirmed** and saves the status. The
website cannot verify or track a manual text, its delivery, or whether a call took place.

1. The guest chooses an actual date and approximate time in `Africa/Addis_Ababa`, a party
   size, a phone number and explicit contact consent. Local Ethiopian numbers default to
   Ethiopia; valid international numbers are stored in E.164. A valid number can be a fixed
   line, and validity does not verify ownership or SMS capability.
2. `/api/reservations` applies the same validation on the server, accepts at most 4 KB of
   JSON, silently drops honeypot hits, and limits valid attempts to six per phone and (when
   a trusted proxy supplies it) IP in each fixed ten-minute bucket. Across bucket boundaries
   more than six can occur in a rolling ten-minute span. Production uses HMAC-hashed keys
   and the shared Supabase quota; local development uses a per-process fallback. This is
   not DDoS protection. Failed quota/storage checks fail closed.
3. The persisted status is `requested`. New consented, dated records receive a disabled
   acknowledgement event; a transition to `confirmed` records a disabled confirmation
   event. Unique reservation/type keys prevent duplicate event records. Events contain no
   phone number or message, and are deleted with the reservation. `not_configured` means
   **not sent by the website**; no worker or retry/delivery capability is implemented.
   These events do not describe a host's separate manual text. Legacy requests are never
   assumed to have an exact date or permission to text.
4. The host can manually run **Purge eligible**. Dated requests are eligible starting 30
   calendar days after the visit in Addis Ababa; old weekday-only requests become eligible
   after 30 days from creation. Cleanup is not scheduled by these changes and may occur
   later than the eligibility date. Backups and future provider data have separate policies.

Before activating automatic SMS, agree on the provider, sender ID, staff-alert destination,
message wording, consent/legal requirements, network coverage and costs. A separately approved
integration must create a real transactional outbox and independent worker with retry,
monitoring, expiry, authenticated delivery callbacks, and provider-side idempotency or
reconciliation for ambiguous timeouts. Never replay the current disabled events. See
`supabase/README.md` for the applied security fix, deployment order and detailed checklist.

## Environment

| Key | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Vercel | canonical URL, OG, JSON-LD, sitemap |
| `SUPABASE_URL` | Vercel | **server only** |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel | **server only**, never `NEXT_PUBLIC_` |
| `ADMIN_PASSWORD` | Vercel | shared password — replace the approved temporary password before accepting real guest data |
| `ADMIN_SESSION_SECRET` | Vercel | 32+ random characters recommended; rotating it signs everyone out |
| `RESERVATION_RATE_LIMIT_SECRET` | Vercel | optional separate 32+ random character HMAC secret; falls back to `ADMIN_SESSION_SECRET` |
| `RESERVATION_TRUST_PROXY` | non-Vercel only | set to `1` only when a trusted proxy strips and replaces client-supplied forwarding headers |

In local development without Supabase credentials, both the menu and bookings run against
atomic JSON files in `.data/` (auto-seeded with starter serves on first load). In
production without Supabase, the site falls back to the Black Rose on the menu and **refuses
to accept a booking** rather than silently dropping it.

## Accessibility & SEO

Skip link, visible focus rings, `aria-live` on the reservation result, real `<figure>` captions,
`prefers-reduced-motion` honoured in CSS *and* JS, a print stylesheet, and contrast on ink
checked to AA (the concept's two failing footer greys were lifted). Doors are at 5pm every
day; the hero and footer **never show a "Closed" badge**, because a closed state reads as the
house being inactive between shifts. The real nightly hours still live in `content/site.ts`
and are published as `BarOrPub` JSON-LD `openingHoursSpecification` (17:00 → 02:00 Tue–Sat,
17:00 → 00:30 Sun–Mon); keep the Google Business Profile hours (5pm, every day) in step with
them. No `aggregateRating` — the 4.4 is Google's, not first-party. `/admin` is `noindex` and
disallowed.

## Still unverified — do not treat as fact

- The **weekly programme** (Tue vinyl / Thu salon / Fri–Sat after eleven) is a proposal from
  review language, not a published schedule. Flagged on the page.
- **WhatsApp** and **Instagram** — no confirmed number or handle, so neither appears.
- `geo` coordinates are omitted from JSON-LD: the plus code is public, the lat/lng is unverified.
