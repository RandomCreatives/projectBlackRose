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
and table select/insert/update/delete, with RLS enabled. The existing function still has a
45-day default until `0007` is separately approved and applied. Do not re-grant public
execution as a workaround if the app fails; check its server-side service key.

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
`gallery-media` bucket. The story-copy migration `0005_venue_story_copy.sql` was applied to
this project; always recheck the migration history before another rollout. `0006` is
applied to the current Black Rose project; `0007` and `0008` are **prepared locally, not
applied or deployed by this work**.

1. Confirm `0006_lock_down_reservation_cleanup.sql` is applied and the privileges above
   still hold. Apply it independently in any new environment before the app rollout.
2. Before deploying this branch, obtain approval for the application/schema rollout and
   back up the database. Configure a strong server-side `ADMIN_SESSION_SECRET` and,
   preferably, a distinct `RESERVATION_RATE_LIMIT_SECRET`. Then apply
   `0007_reservation_foundation.sql`, followed by
   `0008_reservation_notification_events.sql`.
3. Verify privileges and the new RPC/table/trigger in a safe environment. Deploy the app
   only after both migrations. An app deployed first fails closed: the quota RPC will be
   missing and the admin event relationship will not be available. Verify the PostgREST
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

The current shared admin password and per-instance login throttle are not a robust
production access-control system. Replace the approved temporary password with a strong
one before real guest data, limit admin access, add durable edge/WAF protection and
consider named accounts and MFA. Current status changes record a time but are not
attributable to a named staff member. None of those additional protections is implied by
these migrations.

## Week / Events rollout — separate approval required

`0009_week_events.sql` is **prepared locally, not applied to production by this work**.
It adds `week_events` and `week_card_settings`, enables RLS, removes public/anonymous/user
access, and grants the server's service role access. It creates seven on/off settings for
the existing Week page cards, initially on; re-running the seed does not turn an off card
back on. It does not modify booking records or send messages. The original cards contain
unverified sample details, so staff should review them before leaving them on.

1. Verify the actual project, migration history and a usable backup. Obtain explicit
   approval for the schema and AletCloud application rollout; checking in the file is not
   approval. Booking migrations `0007`/`0008` remain a separate issue and must not be
   applied merely because the events feature is being prepared.
2. Test `0009` and the new app against an isolated staging database with synthetic events.
   Once approved, apply the event migration before deploying the new app, following the
   project's migration process. The old app does not depend on the new tables. If the new
   app is deployed without them, `/week` shows an unavailable message and the event editor
   cannot save; it deliberately does not fall back to cards that might have been switched off.
3. Confirm the PostgREST schema cache is ready, check privileges/RLS and the seven switches,
   and test add/edit/show/hide/delete and the public page with approved synthetic data.
   Do not edit live events or existing records without permission. Local `week-events.json`
   is for development/isolated preview only: AletCloud runtime files may be lost on redeploy.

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
NEXT_PUBLIC_SITE_URL=https://<vercel-or-custom-domain>
```

The optional rate-limit secret falls back to `ADMIN_SESSION_SECRET` (minimum 16 characters
in code); use a distinct, randomly generated 32+ character value for production. On Vercel,
client-IP headers are trusted only when `VERCEL=1`. Outside Vercel they are ignored unless
`RESERVATION_TRUST_PROXY=1` is set **and** a trusted proxy strips and replaces incoming
forwarded headers. Without a trusted IP, only the per-phone limit applies. See Vercel's
[request-header documentation](https://vercel.com/docs/headers/request-headers).
Rotating `ADMIN_SESSION_SECRET` signs every admin session out immediately.
