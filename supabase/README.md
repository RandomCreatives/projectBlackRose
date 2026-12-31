# Supabase — Black Rose

Project: **`blackrose`** · ref **`mhuhuudlbyyedbbkkmmp`** · region `eu-west-1` · org
`pntkotjechbfdwrfgbot`. The older `BIS Project` is a different database; do not use it.
Always check the actual migration history and privileges before operating on production.
Checking in a SQL file does **not** apply it.

## Reservation cleanup privilege fix

A read-only inspection of the Black Rose production database found that
`public.purge_old_reservations(integer)` was `SECURITY DEFINER` and executable by `anon`
and `authenticated`. This allowed anonymous callers to invoke destructive cleanup despite
reservation RLS. With owner approval, `migrations/0006_lock_down_reservation_cleanup.sql`
was applied to the Black Rose project as migration `20261207183423`.

The fix revokes public/anon/authenticated reservation table privileges and function
execution, grants the server's `service_role` access, and fixes the function search path.
It did **not** delete reservation data or alter retention. Read-only verification showed
public, anonymous and authenticated execution blocked; the service role retained execution
and table select/insert/update/delete, with RLS enabled. The later approved `0007` update
changed the cleanup default to 30 days; applying that update did not run cleanup. Do not
re-grant public execution as a workaround if the app fails; check its server-side service key.

For future checks, the following queries are read-only:

```sql
select has_function_privilege('anon', 'public.purge_old_reservations(integer)', 'execute') as anon_execute,
       has_function_privilege('authenticated', 'public.purge_old_reservations(integer)', 'execute') as authenticated_execute,
       has_function_privilege('service_role', 'public.purge_old_reservations(integer)', 'execute') as service_execute;
select has_table_privilege('anon', 'public.reservations', 'select') as anon_select,
       has_table_privilege('authenticated', 'public.reservations', 'insert') as authenticated_insert,
       has_table_privilege('service_role', 'public.reservations', 'select') as service_select;
```

The expected results after `0006` are `false, false, true` on each row. Verify any custom
roles and inherited grants as well. Do not expose the service-role key to the browser.

## Schema and staged rollout

The existing project contains the menu, reservations, gallery/social tables, and the public
`gallery-media` bucket. The story-copy and cleanup-security updates were applied earlier.
With explicit owner approval, the SQL from `0007`, `0008` and the revised `0009` was
applied together to the Black Rose project as migration
`20261230102901_booking_week_foundations_safe_cards`, preceded by
`rollouts/booking_week_preflight.sql`. The applied SQL matched the isolated, tested bundle.
The owner was advised that no tested backup was available. No production test booking,
SMS or cleanup was run. Read-only checks confirmed the new objects, relationship, RLS and
service-role permissions; live authenticated booking actions remain untested.

For a different environment, first check its actual schema, migration history and a usable
backup, and obtain approval for its rollout:

1. Confirm `0006_lock_down_reservation_cleanup.sql` is applied and the privileges above
   still hold. Apply it independently in any new environment before the app rollout.
2. Configure a strong server-side `ADMIN_SESSION_SECRET` and, preferably, a distinct
   `RESERVATION_RATE_LIMIT_SECRET`. Apply `0007_reservation_foundation.sql`, followed by
   `0008_reservation_notification_events.sql` and the appropriate Week migration.
3. Verify privileges and the new RPC/table/trigger in a safe environment. Deploy the app
   only after the needed migrations. An app deployed first fails closed: the quota RPC will
   be missing and the admin event relationship will not be available. Verify the PostgREST
   schema cache has refreshed after applying the foreign key. Use approved synthetic test
   data in staging; do not send test SMS or alter production records without approval.
4. Check the request form, reference, consent, admin manual-text link, status change, quota
   failures, and cleanup workflow. Test only with synthetic data and don't send test texts
   without approval. An old form left open is asked to refresh rather than inventing a
   visit date or the current consent wording. On service-worker upgrade, saved menu and
   other pages are preserved while the outdated saved `/visit` form is discarded; the
   offline contact page remains available.

`0007` adds nullable visit date and consent metadata, a shared quota ledger and updated
cleanup. `0008` adds **disabled event records only**. The old deployed site can continue
inserting weekday-only requests during a staged rollout; those rows have no recorded
SMS consent and generate no event. Neither migration schedules cleanup, queues a message,
selects a provider, or sends SMS. Never backfill consent or infer an old visit date. The
text shortcut is shown only for the current recorded consent and a suitable valid number;
it opens the host's own messaging app without a prefilled message or delivery tracking.
Legacy requests without recognised consent have no text shortcut; the host can call.

The shared admin password, even with a shared login quota, is not a robust production
access-control system. Replace the temporary password with a strong one, limit admin
access, add durable edge/WAF protection and consider named accounts and MFA. Current
status changes record a time but are not attributable to a named staff member.

## Security changes and rollout

A read-only security review found RLS enabled on all ten public tables. Anonymous and
authenticated roles had broad table grants on `menu_categories` and `menu_items`,
including `TRUNCATE`; their only observed RLS policies permit SELECT of active categories
and available items, respectively. Consequently an available item in a hidden category
can still match the direct public database policy. The roles cannot log in directly and
no public write policy was found; the grants alone do **not** establish an exposed REST
TRUNCATE or mutation path. No production menu rows were inspected for this finding.
Other checked application tables deny anonymous table access; the three public-schema
security-definer functions were not executable by anon/authenticated. Check custom roles,
inherited/column grants, additional policies and integrations separately.

The migrations have separate production statuses:

- `0010_restrict_menu_access.sql` is **not applied**. It removes public/anon/authenticated
  menu grants and the two public-read policies, while retaining service-role CRUD. It does
  not change rows. This application uses only the server-side service role, but an external
  direct database client could stop working; identify and approve affected integrations first.
- `0011_admin_login_throttle.sql` creates a private sliding-window quota ledger and a
  service-role-only RPC. A global lock serializes checks across instances. Only keyed IP
  hashes (when a proxy is trusted) and attempt times are stored, not passwords or raw IPs.
  Eight attempts per IP and 40 total are allowed per rolling 15 minutes; a blocked IP does
  not use the global quota. The global quota applies without a trusted IP, but can be used
  to temporarily deny sign-in. Expired IP hashes are pruned on a later allowed attempt;
  no cleanup scheduler is created. The one-time migration refuses to overwrite existing
  objects of the same names.

On Black Rose production, `0011` was applied as `20261230142054_admin_login_throttle` after
explicit approval to proceed without a confirmed tested backup. The stored SQL SHA-256 was
`2ede478bf1e865a163449546bcf59e0a2106562ad05fd36eb6c74e7b3ca5dcfb`, matching the local
file. RLS and effective role permissions were checked, and a synthetic service-role quota
call succeeded in a rolled-back subtransaction. Database and REST health were healthy.
No production login was attempted; the deployed app and PostgREST integration still need
verification. A tested backup remains outstanding.

For other production changes, obtain explicit approval and a tested backup. In a separate
synthetic environment, verify the existing schema, role grants, PostgREST schema refresh,
app compatibility, and approved recovery plan. Apply and verify `0011` **before**
deploying the matching app; otherwise new sign-ins fail closed. The old app does not use
the new quota, and `0010` can be evaluated independently. Test admin login, same-origin
forms, both public pages and staff edits using synthetic data only. Do not submit production
bookings, send SMS, or change live guest records without specific approval. Rolling back
must keep the new quota RPC available for any app version that still requires it.

After a separately approved `0010` rollout, read-only checks should show no
anon/authenticated menu grants, service-role CRUD still present and RLS enabled. The new
quota RPC should be executable by the service role but not anon/authenticated. Check actual
roles and policy definitions, not just these examples:

```sql
select c.relname, c.relrowsecurity,
       has_table_privilege('anon', c.oid, 'select') as anon_read,
       has_table_privilege('anon', c.oid, 'truncate') as anon_truncate,
       has_table_privilege('authenticated', c.oid, 'select') as user_read,
       has_table_privilege('service_role', c.oid, 'select') as service_read
from pg_class c where c.oid in ('public.menu_categories'::regclass, 'public.menu_items'::regclass);
select to_regclass('public.admin_login_rate_limits'),
       to_regprocedure('public.consume_admin_login_quota(text)');
```

Do not treat the shared quota as MFA or DDoS protection. Protect all paths to the origin,
configure a trusted edge/WAF and proxy headers correctly, use strong secrets, and plan
named staff accounts with MFA and individual revocation. The basic CSP still permits
inline code; it is not a strict XSS policy. Hiding an uploaded image does not make its
previously public Storage URL private or erase cached copies. Social profiles, social
posts, and offline copies have separate visibility/lifetimes: hiding a profile does not
hide a post linking to it, and old offline pages may still show prior public content.

## Gallery VIP title rollout

With owner approval to proceed without a confirmed tested backup, the SQL in
`0012_gallery_vip_title.sql` was applied to Black Rose production as
`20261231095740_gallery_vip_title`. Its stored SHA-256 is
`30e882fd00f090b03556f67040c1406c50d4776f048e888db7c7fe1b2072aa77`, matching the local
file. Before the update, one visible photo at `/img/gallery/banquette-corner.jpg` had the
original title `The corner banquette`; afterward, that photo read `VIP` in the database,
the live homepage preview and gallery. Its visibility, tag, span and ordering were
unchanged. No tested backup is confirmed.

The migration changes only that exact photo/title pair, leaves staff-customized titles
alone, and aborts the transaction if multiple matching rows are found. Seed changes by
themselves do not update an existing database or local gallery file. For other environments,
obtain explicit approval and a tested backup, recheck the matching row and migration history,
and apply only this migration; `0010` remains a separate, unapproved change. Verify the
database and homepage/gallery after deploying. Previously saved offline pages can retain
older captions until they are refreshed online.

## Week / Events rollout

The revised `0009_week_events.sql` was included in the approved combined production
migration `20261230102901_booking_week_foundations_safe_cards`. It adds `week_events` and
`week_card_settings`, enables RLS, removes public/anonymous/user access, and grants the
server's service role access. On initial rollout only `weekly:fri-hh` (the verified
Friday Happy Hour card) was on; the six cards with unverified details were off. Staff may
review and change those switches. Re-running the seed preserves existing choices.
Read-only checks confirmed all seven settings and the live `/week` page showed Friday
Happy Hour. Authenticated live event editing has not been tested.

For another environment, verify the project, migration history and a usable backup, and
obtain explicit approval before changing its schema or deployment. Test `0009` and the app
with synthetic events first. If the app is deployed without the tables, `/week` shows an
unavailable message and the editor cannot save; it deliberately does not fall back to cards
that might have been switched off. Confirm PostgREST, privileges/RLS and all seven switches,
then test edits only with approved data. Local `week-events.json` is for development or
isolated preview only: AletCloud runtime files may be lost on redeploy.

Read-only checks after confirming the tables exist:

```sql
select to_regclass('public.week_events'), to_regclass('public.week_card_settings');
select c.relname, c.relrowsecurity,
       has_table_privilege('anon', c.oid, 'select') as anon_read,
       has_table_privilege('authenticated', c.oid, 'update') as user_write,
       has_table_privilege('service_role', c.oid, 'select') as service_read
from pg_class c where c.oid in ('public.week_events'::regclass, 'public.week_card_settings'::regclass);
select card_key, is_visible from public.week_card_settings order by card_key;
```

Expected: both tables exist, RLS is enabled, anonymous read and authenticated write are
false, service read is true, and all seven card keys are present. The service role needs
select/insert/update/delete on `week_events` but only select/update on `week_card_settings`;
verify those and any custom/inherited grants too. Repeat settings must not be reset. Events
are retained until staff delete them; there is no automatic cleanup job.

## Privacy and retention

- New requests store `visit_date` as a calendar date in `Africa/Addis_Ababa`, a normalized
  phone number, and the explicit contact-consent version/timestamp. The version and text
  are in `lib/reservation-consent.ts`; changing that wording requires a new version and an
  appropriately reviewed database trigger/migration. A valid number is not proof of
  ownership or that it can receive SMS. Notes should not contain health information.
- An older form could submit guest details in the URL if JavaScript was unavailable or
  had not yet loaded. This app version disables submission until ready and uses a POST
  fallback; a service-worker upgrade discards previously saved forms. Deployment determines
  when the changes take effect. They cannot remove information already captured in browser
  history, logs, caches or other copies. Review retention and access to those systems separately.
- Dated records become eligible for cleanup at the start of the Addis Ababa calendar day
  30 days after the visit date. Legacy records without a visit date use creation time plus
  30 days. Review active legacy requests before purging: their actual visit dates cannot
  be reconstructed from weekday/approximate time labels. The old public copy promised a
  different deletion timeline; this fallback cannot prove compliance with that promise.
- `/admin/bookings` provides **Purge eligible**, which calls
  `purge_old_reservations(30)`. No automatic scheduler is configured by this repository;
  the host must run it and verify the outcome, or separately approve and monitor a
  service-role-only scheduled job. The UI says records become eligible, not that deletion
  happens automatically. Individual records may also be deleted by the host.
- Notification event rows cascade on reservation deletion. Database backups, hosting
  access logs, and future SMS-provider copies can have different retention; review those
  separately and agree on a deletion/guest-data-request process with the owners.
- The quota ledger stores only HMAC hashes of normalized phones and, where available,
  client IPs. Entries older than 24 hours are pruned **opportunistically** on a later
  valid request or manual purge; no scheduler is implied. Rotating the HMAC secret resets
  effective quota keys. A fixed-window quota is not a rolling-window or DDoS guarantee.

## SMS provider and implementation checklist

Before a separately approved SMS launch:

- Verify live delivery to **both Ethio Telecom and Safaricom**, supported number types,
  sender-ID registration and lead time, throughput, message language/Unicode and segment
  limits, prices including taxes/carrier fees, and any applicable consent rules. Provider
  marketing claims alone are not delivery tests.
- Choose the staff-alert destination, approved guest wording, and operational owner. An
  acknowledgement must say **not yet confirmed**; a confirmation may be triggered only
  after a host approves availability. For now, the site sends no automatic SMS; the host
  may contact the guest manually from their own phone.
- Extend the transactional event foundation into a real private outbox and an independent
  worker. Never replay today's `not_configured` events. Decide a future cutover and expiry,
  re-check consent, visit date, and reservation status before sending, and handle changes,
  cancellation and repeated approvals deliberately. The current unique reservation/type
  key records at most one confirmation event per reservation, even if later re-confirmed.
- Use stable idempotency keys **at the provider** or reconcile ambiguous submissions before
  retrying. A database unique key alone cannot prevent duplicate SMS when a provider
  accepts a request but the response times out. If the provider cannot safely deduplicate
  or reconcile, flag an unknown outcome for manual review instead of blindly retrying.
- Record and expose queued, accepted, delivered, failed and unknown outcomes separately;
  provider acceptance is not delivery. Authenticate and deduplicate callbacks, prevent
  replay, monitor failures/queue age, limit recipient/IP abuse, and avoid sensitive
  contents in messages and logs. Implement credential rotation and least-privilege access.

## Environment

Server only — never prefix secrets with `NEXT_PUBLIC_`:

```text
SUPABASE_URL=https://mhuhuudlbyyedbbkkmmp.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<server-side service-role key>
ADMIN_PASSWORD=<strong owners' password>
ADMIN_SESSION_SECRET=<32+ random characters>
RESERVATION_RATE_LIMIT_SECRET=<separate 32+ random characters; optional>
ADMIN_RATE_LIMIT_SECRET=<separate 32+ random characters; optional>
NEXT_PUBLIC_SITE_URL=https://<vercel-or-custom-domain>
```

The optional rate-limit secrets fall back to `ADMIN_SESSION_SECRET` (minimum 16 characters
in code); use distinct, randomly generated 32+ character values for production. On Vercel,
client-IP headers are trusted only when `VERCEL=1`. Outside Vercel they are ignored unless
the relevant `RESERVATION_TRUST_PROXY=1` or `ADMIN_TRUST_PROXY=1` is set **and** a trusted
proxy strips/replaces incoming forwarding headers, with no direct route around the proxy.
Without a trusted IP, the reservation per-phone and admin global quotas still apply. The
proxy must also replace `x-forwarded-host` for same-origin checks. This app prefers
`x-vercel-forwarded-for` on Vercel, which identifies the client connecting directly to
Vercel. If another CDN or proxy sits in front, many visitors may share that proxy IP and
hit the same per-IP login and reservation limits, even when Enterprise Trusted Proxy is
configured. Verify the actual routing and client-IP behavior before rollout; do not assume
those limits identify individual guests. See Vercel's
[request-header documentation](https://vercel.com/docs/headers/request-headers) and
[reverse-proxy guidance](https://vercel.com/kb/guide/how-to-build-a-honeypot-with-vercel-web-application-firewall).
Rotating `ADMIN_SESSION_SECRET` signs every admin session out immediately; rotating a
rate-limit secret resets effective per-identifier keys. Never share these values in chat.
