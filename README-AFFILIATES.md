# Affiliate programme

A referral partner shares a link, and earns a percentage of what the clients
they introduce actually pay. Built entirely on the stack this project already
uses — Next.js App Router, Drizzle, Postgres, Tailwind v4, zod, Paystack — with
**no new dependencies**.

---

## 1. Setup

### Apply the migration

```
npm run affiliates:check      # report only, changes nothing
npm run affiliates:migrate    # apply
```

The migration is **additive and idempotent**: it creates eight new tables and
adds eleven nullable columns to `payments`. There is no `DROP`, no column type
change, and no `DELETE` anywhere in it. The whole file runs in one transaction,
so a failure halfway through rolls back and leaves the database exactly as it
was. Running it twice is a no-op.

Then the automated-approval migration, which adds one hashed column and seeds
two settings:

```
npm run affiliates:check:approval      # report only, changes nothing
npm run affiliates:migrate:approval    # apply
```

Also additive and idempotent, also one transaction. It adds
`affiliates.signup_ip_hash`, two indexes, and the rows
`auto_approve_affiliates = true` / `auto_approve_hold_seconds = 0`.

### Set the cookie secret (production)

```
AFFILIATE_COOKIE_SECRET=<64 hex characters>
```

Generate one with:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**It works without this.** The signing key falls back to a value derived from
`DATABASE_URL`, which is already a server secret present in every environment —
so referral tracking is never silently broken by a forgotten variable. The
difference is that the derived key changes if the database connection string
changes, which invalidates referral cookies already in browsers. Attribution
rows survive; only the cookies pointing at them are lost. Set it once and
leave it.

### Point Paystack at the webhook

Paystack dashboard → Settings → API Keys & Webhooks:

```
https://www.altivance.com.ng/api/payments/webhook
```

This endpoint already existed. It now also handles `refund.processed` and
`charge.reversed`, which is how a refund unwinds the commission it earned.

### Check it

```
npm run affiliates:status
```

---

## 2. How attribution works

```
  visitor opens  https://www.altivance.com.ng/?ref=ALT1025
        │
        ▼
  src/proxy.ts                    Edge. Runs ONLY on requests carrying ?ref=
        │                         (the matcher's `has` condition), so ordinary
        │                         traffic never invokes it.
        ▼
  /api/affiliate/ref              Node. Validates the code, creates or
        │                         refreshes the attribution, records the click,
        │                         sets two cookies.
        ▼
  the clean URL                   ?ref= stripped, so nothing indexes a
                                  referral-tagged duplicate.
```

The hop exists because an HTTP-only cookie can only be set from a response we
control, and the Edge runtime — where proxies run — has neither `pg` nor
`node:crypto`. One Node handler does all four jobs in one request. It is also
the standard shape of an affiliate link everywhere, for the same reason.

`/r/ALT1025` does the same thing in a single request, with no proxy hop. It is
the faster of the two and the one to print on a flyer.

### Two cookies, deliberately

| Cookie | HttpOnly | Holds | Why |
|---|---|---|---|
| `altivance_ref` | **yes** | signed attribution token + expiry | The thing a fraudulent claim would need. Unreadable and unforgeable by the page. |
| `altivance_enq` | no | the enquiry reference, e.g. `ENQ-7K3QB9` | The WhatsApp button must read it to put it in the prefilled message. Proves nothing on its own — the server always resolves it against its own records. |

Both are `SameSite=Lax`, which is what lets them survive a visitor arriving
from WhatsApp or Instagram. `Strict` would withhold the cookie on exactly the
cross-site navigation the whole feature depends on.

### Last touch wins

If someone opens two affiliates' links, the most recent one gets the
attribution and the 30-day window restarts. Commission is never split.

### Three ways a payment finds its affiliate

1. **The cookie**, read at checkout and stamped onto the payment row. Strongest.
2. **The enquiry reference**, quoted by the client on WhatsApp and typed in by
   an admin recording the transfer. The affiliate is taken from our record of
   that reference, never from who typed it.
3. **The email address**, matching an attribution that a contact form, booking
   or admin already tied to that address. This is what credits a referral when
   someone clicks on their phone and pays a fortnight later on a laptop.

---

## 3. How money works

### One commission per payment, enforced by the database

`affiliate_commissions.payment_id` is `UNIQUE`. That constraint — not an
application check — is what makes a repeated webhook delivery a no-op instead
of a second payout. Two concurrent deliveries can both pass an
`if (already exists)` check; only one can win the insert.

Instalments fall out of this for free. The published 50 / 30 / 20 terms are
three separate transactions, each verifying independently and earning its own
commission row. No deposit tracking, no reconciling a total.

### A commission can only come from a verified payment

`settlePayment()` is the only function that can move a payment to `success`,
and it always re-asks Paystack what happened. The commission hook hangs off
that one point. A browser arriving at `/pay/callback` *triggers* a
verification; the verification is what creates the commission. There is no path
from "a browser hit a URL" to "money is owed".

For offline payments there is no gateway, so a human stands in for it — and it
is deliberately a *different* human from the one who recorded it.

### The ledger is the balance

`affiliate_ledger` is append-only and there is no cached balance column
anywhere. `SUM(amount_subunit)` is both the current balance and a complete
explanation of how it got there.

| Event | Ledger |
|---|---|
| commission approved | **+** credit |
| commission reversed (after approval) | **−** debit |
| withdrawal **requested** | **−** debit |
| withdrawal rejected or cancelled | **+** credit back |
| withdrawal paid | *nothing* — already debited at request |

The non-obvious one is that a withdrawal is debited when it is **requested**.
That, plus a `SELECT … FOR UPDATE` on the affiliate row, is what makes it
impossible for two simultaneous requests to spend the same balance. A rejection
adds a second entry rather than deleting the first, so the attempt stays
visible.

### Commission states

```
  pending ──approve──▶ approved ──paid out──▶ paid
     │                    │                    │
     └──────── reverse ───┴────────────────────┘ ──▶ reversed
```

New commissions are `pending` by default. The manual approval step is the only
point at which a self-referral through a second email address, or a payment
about to be refunded, can be caught before the money is withdrawable. It can be
switched off (`auto_approve_commissions`), but it should not be.

---

## 4. Routes

### Public

| Route | What |
|---|---|
| `/affiliate-program` | The programme, the 10%, the rules, FAQs |
| `/affiliate-program/terms` | Full terms, accepted at registration |
| `/affiliate/register` | Application form |
| `/affiliate/login` | Sign in |
| `/r/[code]` | Short referral link |

### Affiliate (signed in, `noindex`)

`/affiliate/dashboard` · `/affiliate/referrals` · `/affiliate/commissions` ·
`/affiliate/withdrawals` · `/affiliate/bank`

### Admin

| Route | Who |
|---|---|
| `/admin/affiliates` | admin — review, suspend, rates |
| `/admin/affiliates/[id]` | admin — one affiliate in full |
| `/admin/affiliates/commissions` | admin — approve / reverse |
| `/admin/affiliates/withdrawals` | admin — approve / reject / record transfer |
| `/admin/affiliates/payments` | **consultant may record**, admin verifies |
| `/admin/affiliates/reports` | admin — performance, CSV export |
| `/admin/affiliates/settings` | admin — rate, minimum, window, health check |

### API

| Endpoint | Method | Auth |
|---|---|---|
| `/api/affiliate/ref` | GET | public (the landing hop) |
| `/api/affiliate/register` | POST | public, rate limited |
| `/api/affiliate/login` | POST | public, rate limited per IP *and* per email |
| `/api/affiliate/logout` | POST | session |
| `/api/affiliate/enquiry` | GET, POST | cookie only — carries no identity |
| `/api/affiliate/bank` | PUT | affiliate session |
| `/api/affiliate/withdrawals` | POST, DELETE | affiliate session |
| `/api/affiliate/auto-approve` | POST, GET | `AFFILIATE_CRON_SECRET` bearer, **or** staff + `manage-affiliates` |
| `/api/admin/affiliates/export` | GET | staff session + `manage-affiliates` |

---

## 5. Permissions

| Capability | Admin | Consultant |
|---|:---:|:---:|
| Record an offline payment | ✓ | ✓ |
| **Verify** an offline payment | ✓ | — |
| Approve / suspend affiliates | ✓ | — |
| Approve / reverse commissions | ✓ | — |
| Approve payouts, record transfers | ✓ | — |
| Change commission rates | ✓ | — |
| Export reports | ✓ | — |

A consultant can record a payment because they are the person the client
messages; making them wait for an admin means it goes unrecorded. What they
cannot do is confirm it. **That split is the only control on the offline rail**
— there is no gateway to vouch for the money, so the person who hears about it
is not the person who vouches for it.

Every Server Action re-checks the capability itself. The page guard decides
what is *rendered*; the action guard decides what can be *done*.

---

## 6. Running the tests

The screen's rules need neither:

```
npm run affiliates:test:screen
```

30 assertions, about a second, no server and no database — `src/lib/affiliate/
screen.ts` imports nothing, so Node runs the TypeScript directly. That is the
reason those rules live in their own module away from the decision they feed.

The full path needs both:

```
npx next build && npx next start -p 3100     # terminal 1
npm run affiliates:test -- --yes --base http://localhost:3100
```

139 assertions covering registration and validation, authentication and
account enumeration, attribution and returning visitors, open-redirect
blocking, the WhatsApp beacon, payment attribution, commission calculation,
duplicate-webhook prevention, instalments, refund reversal, self-referral
blocking (email *and* phone), the withdrawal race, suspension, admin
authorisation, and that the existing pages still work.

It signs its own Paystack webhooks, so the signature check, the settlement path
and the commission engine are genuinely exercised.

**It refuses to run against a live Paystack key**, and every row it creates
carries a unique marker that the cleanup deletes. It never issues an unscoped
`DELETE`.

For UI work there is a fixture:

```
npm run affiliates:seed -- --yes        # an application to review, referrals,
                                        # commissions, an offline payment, a payout
npm run affiliates:seed -- --remove
```

---

## 7. Performance

The brief's hard requirement was that ordinary visitors pay nothing for this.

- **The proxy's matcher requires `?ref=`.** Next evaluates that in the routing
  manifest before invoking the function, so a normal request never starts an
  Edge function. Adding a proxy file does not, by itself, put anything in front
  of the site.
- **No affiliate code is in the public bundle.** The WhatsApp button gained one
  `document.cookie` read via `useSyncExternalStore` — no effect, no extra
  render, no request. For a visitor with no referral cookie it is a no-op.
- **The dashboard is server-rendered.** Its only client JavaScript is the
  copy-link button and the two forms.
- **Every list is paginated and index-covered.** The balance query is one
  statement rather than six round trips; so is the dashboard's count block.
- **Partial indexes on `payments`**, because only a fraction of payments are
  referred and only those rows are ever looked up that way.

---

## 8. Automated approval

`src/lib/affiliate/auto-approve.ts` (the decision) and
`src/lib/affiliate/screen.ts` (the rules).

### Why there is no cron job

The obvious shape for "approve within five minutes" is a scheduled sweep. Two
reasons it is the wrong shape here:

- **Vercel's Hobby plan allows one cron invocation per day**, on a daily
  schedule only. A five-minute sweep is not purchasable at this tier, so a
  design depending on one would silently never run in production.
- Even where one is available, it turns an instantly computable decision into
  a five-minute worst case. A sweep at 12:00 and 12:05 makes someone who
  registered at 12:00:01 wait the whole window for an answer already known.

So the decision is made **on the request path**, at the three moments where it
is free and timely:

| Trigger | Where | Covers |
|---|---|---|
| Registration | `POST /api/affiliate/register` | the main path — approval before the response is written |
| Sign-in | `POST /api/affiliate/login` | a hold that elapsed, or screening that threw earlier |
| The status screen | `src/app/affiliate/(dashboard)/layout.tsx` | an applicant watching their own page; it approves itself and the client component stops polling |

`POST /api/affiliate/auto-approve` sweeps the whole pending queue, as a
**backstop** for applications nobody came back for. It may be called daily,
every five minutes, or never without changing what any present applicant
waits.

The ceiling is therefore structural rather than aspirational:
`AUTO_APPROVE_MAX_HOLD_SECONDS` is 300, `getAffiliateSettings()` clamps the
stored hold to it, and nothing waits on a scheduler afterwards.

### What the screen checks

An application is **referred** — left `pending`, reasons written into
`admin_note` under an `<!-- automated-screen -->` fence — when any of these
holds. Everything else is approved.

| Check | Why |
|---|---|
| Phrases describing forbidden promotion | the applicant has told us in writing how they intend to breach clauses 2 and 3 |
| Disposable email domain | approval could not be delivered, and the account cannot be followed up |
| Fewer than 6 meaningful words in either free-text answer, or the same text in both | nothing to assess |
| A name that could not match a bank account | payouts are to a Nigerian account whose name must reconcile |
| A phone number already on another account | clause 1 — one person, one account |
| 3+ applications from one connection in 24h | the shape of a commission farm |

Phrase matching is bounded at **both** ends. A trailing `*` opts one entry into
suffix matching (`ghostwrit*`, `click farm*`); without it the match is whole
words. That is not incidental — a start-anchored prefix match reads
"exposition" as the campus slang "expo" and refers an honest application, which
is pinned by a test in `affiliate-screen-test.mjs`.

### Safety properties

- **A human decision is never reversed.** Every write requires
  `status = 'pending'`, so an admin who approved, rejected or suspended in the
  meantime always wins, and two concurrent calls produce one approval.
- **Recording a referral is idempotent.** The status screen re-screens on every
  render; an unchanged verdict writes no row and no log line, so one applicant
  pressing refresh cannot flood the activity feed. The comparison is on the
  reasons, not the timestamp.
- **An automatic approval is identifiable forever.** `reviewed_at` set with
  `reviewed_by` null is a pair no human approval can produce —
  `setAffiliateStatus()` always records the acting staff id. The affiliate
  detail screen says "Approved automatically" on that basis, with no extra
  column.
- **The reasons never reach the applicant.** They name the checks and their
  thresholds, which is a map for anyone probing the screen. The applicant is
  told a person will look; the reasons go to the admin queue.
- **Approving an application is not approving money.** A referral link earns
  nothing until a payment clears `auto_approve_commissions`, which is off by
  default. That asymmetry is why this one defaults to on.

### Switching it off

`/admin/affiliates/settings` → "Approve applications automatically". Off means
every application waits for a person, including clean ones — and the sign-up
page still tells applicants they are approved within minutes, so the settings
health panel flags it as a warning rather than a neutral choice.

The hold field on the same form (0–300 seconds) buys a window to intervene
before a link goes live. The applicant sees a countdown and their page
approves itself when it elapses.

---

## 9. Academic compliance

The programme is explicit, in the terms, on the registration form, on the
public page and on the affiliate's own dashboard, that affiliates may promote
research guidance, tutoring, proofreading, editing, formatting, statistical
support and methodology consultation — and may **not** present Altivance as
writing or completing work a student submits as their own.

Acceptance is a required, unticked checkbox and is timestamped on the affiliate
record, which is what makes clause 2 enforceable. Breaching it forfeits unpaid
commission.

Affiliates never see who they referred — only an enquiry reference, what it
paid in total and what they earned. People seeking help with their studies are
entitled to that.
