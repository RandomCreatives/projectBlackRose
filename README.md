# Black Rose Lounge — website + admin panel

Next.js 15 (App Router) · TypeScript · Supabase · self-hosted app deployment (AletCloud planned).

Concept **B** from the design phase, productionised. The static concept in
`/home/user/blackrose_concept_b.html` stays the design reference; this repo is the site.

```bash
cp .env.example .env.local
npm install
npm run dev        # http://localhost:3000 (persists menu + bookings in .data/ without Supabase)
npm run build && npm start
npm test           # application, reservation, security and isolated SQL/render checks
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
| `/admin/events` | the owners | add, edit, show, hide and delete events; switch existing Week page cards on or off |

The admin is a different room on purpose: daylight-legible, no glass, no animation, no
brand ornament. The site's decorative layers are scoped to a `.site` wrapper in the
`(site)` route group so none of it can leak into a work screen.

## Where things live

| Path | What |
| --- | --- |
| `content/site.ts` | Static venue details and the original Week page cards; newer events are managed in admin. |
| `content/blackrose-menu.json` | Official 6-chapter, 125-item Black Rose menu with sub-headings, Shot/Bottle & Full/Half columns, inline Friday Happy Hour prices, and bespoke chapter plates. |
| `components/DigitalMenuBook.tsx` | Interactive editorial flipbook menu (cover, 7 two-page chapter spreads including live-compiled Friday Happy Hour, 3D corner drag/swipe, live search). |
| `lib/hours.ts` | `venueStatus()` — open/closed in East Africa Time, past-midnight spill included. |
| `lib/menu.ts` | Menu read + `formatPrice` / `parsePrice` (minor units, no float money). |
| `lib/supabase.ts` | Server-only REST client. Service-role key never reaches the browser. |
| `lib/auth.ts` | Signed-cookie session (HMAC + expiry, constant-time compare). |
| `lib/store.ts` | Reservation read/write path: Supabase, or `.data/reservations.json` in local dev. |
| `lib/local-store.ts` | Atomic JSON persistence in `.data/` for local development (menu, bookings, gallery and events). |
| `lib/week-events.ts`, `lib/week-events-store.ts` | Event validation, Addis Ababa scheduling and server-only event storage. |
| `app/admin/events/` | Staff event forms, switches and independently authenticated mutations. |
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
the button for a serve you have run out of. Hidden categories and their items are not sent
to public pages. If all categories are hidden, or current visibility settings cannot be
read, the menu is unavailable instead of republishing an old seed. Local development
still starts with the sample menu. Hiding content cannot retract copies already seen,
cached offline, or shared. Prices are stored in **minor units** (`price_cents`) and
formatted at render, so no float maths ever touches money.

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

## Homepage story and seasonal artwork

The homepage's introduction and historical *Selamita* passage are in `content/site.ts`.
The 2007 passage is presented as an archive, not a description of current offerings. Check
its transcription against the original issue before publication. A homepage slider also
retains the previously published Google review with its original wording and attribution.
Guests can pause or navigate the slides; automatic rotation stops for reduced motion and
when the slider is out of view. Without JavaScript, both quotations remain visible.

Small decorative Christmas accents appear on the homepage from **25 November through
8 January**, inclusive, using the Addis Ababa calendar. They recur each year and include
both 25 December and Ethiopian Christmas on 7 January. `lib/seasonal.ts` controls this
window; there is no database change or admin switch. A previously saved offline homepage
may continue to show its older appearance until the visitor reconnects.

## Week / Events

Staff can add an event in **Week / Events**, enter a Gregorian date and optionally a start
time, end time and description. Dates and times are for Addis Ababa. An event can happen
once, repeat weekly on the first date's weekday, or repeat monthly on the same date. A
monthly event on the 29th, 30th or 31st skips months without that date. A repeating event
has one saved record, not one copy for every occurrence. Its optional last repeat date is
inclusive; without one, it repeats until a staff member turns it off or deletes it.

The switch determines whether an event is eligible to appear on `/week`. A one-time event
is hidden after its Addis Ababa date has passed. An event with an end time earlier than its
start time is treated as overnight and remains visible until that end time the next day.
A repeating event stops appearing after its final actual occurrence, even if the chosen
last repeat date falls later in the week or month. Ended events are kept under **Past
events** for staff to edit or delete; there is no automatic deletion or scheduler.

Each of the seven original Week page cards has its own switch; a topic can appear on more
than one card. Some original cards contain unverified sample details and are marked for
checking. To change their wording, switch the original card off and add a new event. These
switches affect **The Week page only**; menu and gallery content is managed separately.
If storage is unavailable, the Week page shows an unavailable message instead of falling
back to old cards that may have been switched off. The service worker does not save the
Week page for offline use, because a saved event might have ended or been turned off.

With owner approval, the revised Week schema was applied to the Black Rose production
database together with the booking foundations as migration
`20261230102901_booking_week_foundations_safe_cards`. Initially, only the verified Friday
Happy Hour card was on; the six cards needing confirmation were off. The public `/week` page
was checked after the update; authenticated live event edits have not been tested. See
`supabase/README.md` for rollout details. The local file store is for development or isolated
previews, not durable production storage; runtime files on some hosts disappear on redeploy.

## Reservation requests and manual replies

**No SMS provider, sender, notification worker, or staff alert is configured.** The
website gives guests an on-screen reference, but sends no SMS. Hosts must regularly check
`/admin/bookings`, verify availability, and reply themselves; status changes do not notify
anyone. No callback deadline or table hold is guaranteed. If a response is lost, the guest
should call before retrying because form submission itself is not idempotent. Online
requests require JavaScript; without it, guests should call. Submission stays disabled
until the handler is ready, and its native fallback is POST rather than a URL containing
guest details.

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

## Security hardening and rollout

A read-only inspection found that the production menu tables grant broad privileges to
`anon` and `authenticated`, and an available item in a hidden chapter can still satisfy
the direct public-read policy. No production menu rows were inspected for this finding.
`0010_restrict_menu_access.sql` removes those direct grants and policies but has **not**
been applied; confirm that no external integration depends on them before a separate rollout.

`0011_admin_login_throttle.sql` provides the shared login quota required by the app code.
It was applied to the Black Rose database as `20261230142054_admin_login_throttle` after
explicit approval to proceed without a confirmed tested backup. A tested backup remains
outstanding. In any other environment, **apply and verify `0011` before deploying this
app**: without its RPC, new admin sign-ins fail closed. See `supabase/README.md` for the
rollout and verification details. Neither migration changes guest or menu records. Existing
logged-in sessions expire normally; the password is still shared and there is no per-person
audit trail or individual session revocation.

The new login limit permits up to eight parsed attempts per trusted IP and 40 overall in a
rolling 15 minutes; a blocked IP does not consume the global allowance. The global quota
also applies when no trusted IP is available, and deliberately creates a temporary lockout
risk during distributed abuse. Supabase-backed deployments share the limit across app
instances and reject new sign-ins if the quota service fails. A CDN in front of Vercel can
cause many visitors to share one IP bucket; verify the deployed proxy chain before rollout.
File-store mode is only per-process and is unsuitable for distributed production. These controls are not a WAF,
DDoS protection or MFA: use a strong unique admin password, restrict admin access at a
trusted edge, protect the origin from direct bypass, and plan named accounts with MFA.

The reservation form's native fallback no longer places guest details in the URL; the
service-worker upgrade discards older saved booking forms once visitors update online.
This cannot erase browser history, logs or copies already made by an older version.
Login/logout accept same-origin POSTs only; sign-out is not a GET. Admin pages, admin API
and reservation responses are marked private and no-store. The baseline Content Security Policy restricts production
framing, form destinations and other resources, but permits inline scripts/styles for this Next.js
app and is **not** a nonce-based strict XSS defense. Test a stricter policy separately.
The existing production HSTS policy includes subdomains for two years; verify HTTPS on all
covered hosts before rollout and account for browsers that may already have cached it.
Gallery uploads are public media: hiding a gallery entry does not revoke an already known
public image URL or remove cached copies. Never upload private guest information there.
Visible social profiles also appear in structured data; hiding a profile removes that entry,
not separately managed posts that may link to the same address. Saved offline menu/gallery
pages can still show previously published content until their caches are replaced.

## Environment

| Key | Where | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Build environment | set production to `https://blackroselounge.et`; controls canonical URLs, Open Graph, JSON-LD, robots and sitemap; rebuild after changing it |
| `SUPABASE_URL` | Server environment | **server only** |
| `SUPABASE_SERVICE_ROLE_KEY` | Server environment | **server only**, never `NEXT_PUBLIC_` |
| `ADMIN_PASSWORD` | Server environment | shared password — replace the approved temporary password before accepting real guest data |
| `ADMIN_SESSION_SECRET` | Server environment | 32+ random characters recommended; rotating it signs everyone out |
| `RESERVATION_RATE_LIMIT_SECRET`, `ADMIN_RATE_LIMIT_SECRET` | Server environment | optional distinct 32+ random character HMAC secrets; each falls back to `ADMIN_SESSION_SECRET` |
| `RESERVATION_TRUST_PROXY`, `ADMIN_TRUST_PROXY` | non-Vercel only | set to `1` only when a trusted proxy strips/replaces forwarding headers **and** direct access around it is blocked |

In local development without Supabase credentials, the menu, bookings, gallery and events
use atomic JSON files in `.data/`; initially only the verified Friday Happy Hour card is on.
New local galleries seed the corner photo with the title `VIP`. An existing gallery is not
reseeded: change that photo's title in the gallery editor if needed, preserving staff edits.
Do not delete or reset the data directory to refresh one photo; it can also contain bookings.
Do not use production guest data in a development server. `.env*` files are Git-ignored
except the example; keep any custom local-data directory outside the repository. In
production, missing or unavailable storage makes the menu/gallery/events unavailable,
**refuses bookings**, and fails new admin sign-ins closed rather than republishing stale
content or silently losing changes.

## Accessibility & SEO

### Search and production URL

The preferred public origin is `https://blackroselounge.et`. Set
`NEXT_PUBLIC_SITE_URL=https://blackroselounge.et` in the **build environment** on the
production host and rebuild/redeploy after changing it. This explicit setting takes
precedence over Vercel-provided URLs and the code's default; a stale value such as the old
site's URL will continue to produce incorrect search metadata even after a code update.
The localhost setting in `.env.example` is for development only.

After deployment, check that `/robots.txt` points to
`https://blackroselounge.et/sitemap.xml`, the sitemap lists the `.et` public pages, and the
HTML canonical, Open Graph image and `BarOrPub` structured-data URLs use the `.et` origin.
The public pages should be indexable; `/admin` and `/api/` remain disallowed. Do not change
or redirect the separate old site without its owner's approval.

Add the `.et` URL to the Google Business Profile, then verify the site in Google Search
Console. Submit `https://blackroselounge.et/sitemap.xml` and use URL Inspection to request
indexing for the homepage after the corrected deployment. Search Console shows status;
submission and correct metadata do not guarantee indexing, ranking, or an immediate result.

### Accessibility and venue information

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

- The original **weekly programme** (Tue vinyl / Thu salon / Fri–Sat after eleven) is a
  proposal from review language, not a verified schedule. Staff should confirm it or turn
  the relevant cards off; older listings are flagged on the Week page.
- **WhatsApp** and **Instagram** — no confirmed number or handle, so neither appears.
- `geo` coordinates are omitted from JSON-LD: the plus code is public, the lat/lng is unverified.
