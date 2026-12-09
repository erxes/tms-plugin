# The public website (`site/`)

One server answers many travel companies' websites. Each company has its own domain, brand,
languages, catalogue and customers, and sets up its website itself in TMS › Settings › Website. It is not a marketplace: a company's site never shows another
company's tours.

## How a request is served

1. The browser asks for `https://tours.gobi.mn/mn/tours`.
2. `server/app.ts` looks up the `Host` header in the site list. A host no site names gets
   `421 Unknown site`. `X-Forwarded-Host` is ignored, so a forged header can't pick a company.
3. The page's loader calls TMS as that company: `server/tms.ts` trades the company's **secret**
   portal key at core for a 15-minute portal token, keeps it until a minute before it lapses, and
   sends it with `X-Visitor-Ip` (the visitor's address), so TMS limits each visitor, not the
   server.
4. The server gets the company's published website from TMS (`GET /site/website`): its name,
   languages, colours, pictures and words. It keeps it 20 seconds per site.
5. React Router renders the page on the server, in the address's language, with a
   Content-Security-Policy nonce. The browser gets the HTML, the scripts and `/brand.css`
   (the company's colours). It never gets a secret key or a portal token.

The token names the organisation, the core portal and the TMS channel, so TMS answers only
with what that channel sells. Customers and sessions belong to the portal, so each company's
customers are its own.

## The site list

`SITE_CONFIG` names a JSON file (`site/sites.example.json`); the server checks it on start
and refuses anything wrong:

- `origins`: where the site answers (`https://tours.gobi.mn`). No two sites share a host. Use the
  same addresses as the portal's web addresses in core (Tours › Channels › the channel).
- `coreUrl`, `tmsUrl`: core and TMS. `publishableKey`: the portal's `erxpk_…` key, for the
  browser in later stages.
- `secretKeyEnv`: the **name** of the environment variable holding the portal's secret key
  (`erxp_…`). The key itself never goes in the file.
- `trustedProxies`: the reverse proxies in front of the server (`loopback`, `10.0.0.0/8`).
  Only their `X-Forwarded-For` is read. Empty: the connection's address.

The list holds only what the server must know. A name, colours, languages or anything else the
company shows is refused there: the company sets it in TMS.

`SITE_COOKIE_SECRET` (at least 32 random characters) seals each visitor's checkout cookie. The
server refuses to start without it. Changing it forgets the bookings browsers keep.

`SITE_HOST` is the address the server listens on: `127.0.0.1` keeps it to this machine. Unset, it
listens on every address. `PORT` is its port (4100).

Make the keys in erxes: Settings › API keys › Portal keys, for the channel's portal. One
**secret** key for this server, one **publishable** key for the browser.

## The company's website (Stage 5)

A member who may manage channels sets up each channel's website in TMS › Settings › Website:

| Card              | What it sets                                                                   |
| ----------------- | ------------------------------------------------------------------------------ |
| Website           | Whether it is published; Preview, Publish and Discard                          |
| Brand             | Name, logo, browser tab icon, main and second colour                           |
| Home page         | Top picture, headline, introduction, up to 6 tours, 8 destinations, about text |
| Contact           | Email, phone, address, Facebook, Instagram, YouTube, TikTok, X                 |
| Languages, search | Languages offered, the default one, search title and description               |
| Footer, policies  | Footer text; terms, privacy and booking policy links                           |
| Web addresses     | The portal's addresses in core, and how a new one goes live                    |

- **Draft and published.** Save keeps a draft (`tms_websites.draft`); visitors see only the
  published copy. Publish needs `tms.channel.publish` as well. Discard sets the draft back to
  what visitors see.
- **Preview.** Preview makes a link for one hour (`tms_website_previews`, only its SHA-256 kept)
  and opens `<the portal's first address>/site-preview?token=…`. The site server checks it at TMS
  with its secret key (a publishable key is refused), keeps it in a sealed, httpOnly cookie for
  that site and leaves the address with the token at once. Preview pages are
  `private, no-store`, are never kept, and show a banner with **End preview**
  (`/site-preview/end`). A lapsed link falls back to what visitors see.
- **Checked values.** Text is plain text, shown as text; links are `https://` only; colours are
  `#rrggbb`, checked again by the site before they reach `/brand.css`; pictures are the
  organisation's own image files in core; featured tours must be on sale on the channel, and
  destinations ones its tours go to. Pictures show through
  `/public/images/website/{org}/{channel}/{file}`, a draft's only with a live preview token.
- **Nothing invented.** A field left empty shows nothing, or the website's own words: no contact,
  policy or claim the company didn't give. An empty language shows the default language's words.
  A website never published shows the channel's name and the default colours.
- **Caching.** The published website is kept 20 seconds per site, and 10 minutes more when TMS
  doesn't answer; a site TMS never answered answers `503`. `/brand.css?v=<version>` changes with
  each publish, so browsers fetch the new colours at once.

## Domains and proxies

An address typed in TMS or core never goes live by itself: the server answers only the hosts in
its own site list, which its operator writes. DNS and TLS stay with the operator.

- Point the domain at the proxy, add `https://<domain>` to the site's `origins` and to the
  portal's web addresses in core, then reload the server.
- The proxy must pass the visitor's `Host` unchanged and set `X-Forwarded-For`; list it in
  `trustedProxies`. TLS ends at the proxy (Caddy's on-demand TLS issues a certificate per
  domain).
- Core accepts plain `http://` web addresses only for `localhost` and `127.0.0.1`. That is why
  the two local companies below use those two hosts.

## Local setup

Start an isolated Core and TMS stack for browser tests.

```sh
cp site/sites.example.json .scratch/sites.json   # fill in each portal's publishable key
cat > .env.site <<'EOF'
SITE_CONFIG=../.scratch/sites.json
# openssl rand -base64 32
SITE_COOKIE_SECRET=…
GOBI_SECRET_KEY=erxp_…
STEPPE_SECRET_KEY=erxp_…
EOF
pnpm dev:site            # http://localhost:4100 and http://127.0.0.1:4100
```

| Command                         | What it does                                              |
| ------------------------------- | --------------------------------------------------------- |
| `pnpm dev:site`                 | Development server with hot reload (`site/server/dev.ts`) |
| `pnpm --filter @tms/site build` | Production build into `site/build`                        |
| `pnpm --filter @tms/site start` | Production server (`node build/server/index.js`)          |
| `vp run test`                   | Includes the site's HTTP tests against stand-ins          |
| `pnpm e2e:site`                 | Builds, seeds two organisations, books, pays, drives both |

`pnpm e2e:site` needs the isolated stack with the staff E2E owner already set up
(`pnpm e2e` once). It makes the second organisation with core's bootstrap script when it isn't
there: set `CORE_DIR` (the core checkout) and `E2E_DATA_URL` (the isolated test database).
It serves both companies at port 4180 and writes its seed and server log to
`site/e2e/test-results/site/`. Gobi takes payment through erxes's test gateway and a synthetic
bank account; each company publishes its website through TMS's API, and `branding.spec.ts`
rebrands Gobi in TMS's web once the other specs are done; each checkout test opens a date of its own and names its own visitor address, so
TMS's per-visitor limits see each test as one visitor. Steppe holds seats for a minute, to see
them expire.

## Pages (Stage 1)

| Address                       | What it shows                                                            |
| ----------------------------- | ------------------------------------------------------------------------ |
| `/mn`, `/en`                  | Hero with a tour search, featured tours, next departures, destinations   |
| `/{lang}/tours`               | The catalogue: search, filters in the address, 12 a page                 |
| `/{lang}/tours/{id}`          | A tour: pictures, facts, day by day, inclusions, dates, terms, its price |
| `/{lang}/destinations`        | Every destination with a picture from its newest tour                    |
| `/{lang}/contact`             | The company's contact, only when its website gives one                   |
| `/{lang}/account`             | Signed out: the bookings made in this browser, and signing in            |
| `/sitemap.xml`, `/robots.txt` | Every page in both languages; tours on sale only                         |

Prices, seats and dates come from TMS as they are (`fromPrice`, `nextDeparture`, departure
`state`); the site never computes or converts them. Dates and money are written out on the
server, in the page's language; a time is in the company's time zone and names it
([timezones.md](timezones.md)). Catalogue answers are kept for 20 seconds per site, so a crawl or
a busy page asks TMS once; booking always asks TMS directly.

The design system is in `site/app/ui` (buttons, form controls, badges, tabs, accordion, dialog and
drawer, gallery, breadcrumbs, states) with tokens in `site/app/app.css`. Inter and Lora carry
Mongolian Cyrillic (Ө, Ү). The visitor's theme (light, dark or their device's) is a cookie, so
pages render in it.

## Booking and paying (Stage 2)

| Address                      | What it does                                                         |
| ---------------------------- | -------------------------------------------------------------------- |
| `/{lang}/book/{departureId}` | Steps 1–4: date and travellers, their names, the contact, the review |
| `/{lang}/bookings/{number}`  | Steps 5–6: the confirmation and payment, in the browser that booked  |

A date on sale gets a **Book** button on its tour's page when `GET /site` says `booksOnline` and
the tour has list prices. A full or closed date, a tour priced on request, a channel that doesn't
book online, and a date TMS doesn't sell on this site say so and offer the tour or the contact.

TMS does the work; the site shows its answers:

1. **Hold.** The group is priced (`POST /quotes`), then its seats held (`POST /capacity-holds`).
   A group TMS can't price never takes seats. The page counts down to TMS's `expiresAt`; booking
   checks the hold again, so the countdown only informs. Expired seats go back on sale, and the
   visitor holds them again with one button.
2. **Travellers.** A name each, and only what the company needs (`travellerDetails`). Each is
   typed as the seats held: adults, children, infants.
3. **Contact.** The person booking, who may not travel. When they say they travel, they are
   traveller 1, so TMS knows them as one customer. Companions known only by name travel on the
   booking alone; only a companion with an email or phone of their own becomes a customer
   (`docs/architecture.md`).
4. **Review.** TMS prices it again. Booking prices it once more: if the total changed, nothing is
   booked until the visitor accepts the new one. Then the hold is confirmed as the booking.
5. **Confirmation.** The reference, trip, travellers by name, total, paid and left to pay. No
   passport, birth date or contact detail of a traveller shows.
6. **Payment.** Only what the company offers: its payment accounts (`GET /payments/gateways`)
   and its bank account (`GET /payments/bank-transfer`), the deposit or the rest. An online
   invoice shows its QR code, payment page and bank-app links; card pages send the payer back
   to `?returned=1`. The page asks TMS every 5 seconds while a payment is under way
   (`POST /bookings/{id}/payments/refresh`, which asks erxes). Only TMS's paid total marks it
   paid. With nothing offered, the page says the company will arrange payment.

**Keys.** The site server calls TMS as the visitor's guest (`X-Act-As: guest`), so TMS hands out
guest keys and asks for them, as from a browser. The keys, the hold, the retry keys and the names
typed so far ride in one cookie, `tms_checkout`: httpOnly, `SameSite=Lax`, `Secure` on https,
sealed with AES-256-GCM under a key made for each site (`server/vault.ts`). Pages, their data,
addresses and logs never carry a key. Passports, birth dates and emergency contacts stay in the
page until the booking is sent; a reload asks for them again. A changed cookie, or another site's,
opens nothing. The cookie keeps the five newest bookings for the account page.

**Once only.** Each checkout has idempotency keys for its hold and its booking, kept in the
cookie. A double press, a retry after a lost answer or a reload answers the same hold and the
same booking. Buttons wait for TMS's answer.

**Lost access.** A booking opens only in the browser that made it. Elsewhere, or once its key
stops, the page says the booking is safe and sends the visitor to the company with the
reference. Nothing looks a booking up by number and email. Stage 3's sign-in will let a traveller
add it to their account (`POST /me/bookings/claim`).

**Limits.**

- Signed-in checkout waits for Stage 3: every booking here is a guest's.
- The site asks for `holdMinutes`, never its own hold time.
- Payment status comes from erxes through TMS; a gateway erxes can't reach stays "in progress"
  until it answers.
- **Add-ons are not sold here.** The site sends none, so the quote, the booking and its schedule
  all leave them out. Nothing is charged that the visitor didn't see. Staff can add them to the
  booking later. TMS then plans the schedule again, and My Bookings shows the new total.
- **No waitlist sign-up here.** A full date says "Fully booked" and offers no seats.
- **Waitlist offers.** Staff put a traveller in line for the website's channel. When a seat frees
  up, TMS holds it for them, and core emails `/me/waitlist/{id}` at the site's first address.
  That path opens `/{lang}/account/waitlist/{id}` after sign-in.
  - The page reads the entry as the signed-in traveller (`GET /me/waitlist/{id}`, acting as their
    guest). Another traveller, or the same traveller on another website, gets "not found".
  - It says where the place stands: in line (no seat held), offered until a time, expired,
    booked, or closed.
  - An open offer asks one name per seat. It then confirms the held seats
    (`POST /capacity-holds/{id}/confirm`), so TMS's hold and capacity checks decide.
  - One retry key is sent per page shown: a second press, or a retry, books once.
  - An offer withdrawn or expired meanwhile books nothing, and the page says so.

Booking from the browser uses guest keys and signed-in owners
(`docs/browser-booking-access.md`). `docs/customer-portal.md` has the plan for the later stages.

## Accounts (Stage 3)

| Address                              | What it does                                                   |
| ------------------------------------ | -------------------------------------------------------------- |
| `/{lang}/sign-in`, `/{lang}/sign-up` | A code to the traveller's email or phone, then signed in or up |
| `/{lang}/account`                    | My bookings: upcoming, past, cancelled; guest bookings to add  |
| `/{lang}/account/bookings/{number}`  | One booking: the trip, travellers, days as booked, payment     |
| `/{lang}/account/profile`            | Name and birth date, as core keeps them; the sign-in addresses |
| `/{lang}/account/settings`           | Where they're signed in: sign a device out, or every one       |

**Signing in** is core's portal sign-in (`/portal/auth/*`): a 6-digit code by email or phone, or
by the traveller texting it on a portal that works that way. The site has no passwords or
sign-in of its own. Sign-up asks for a name, the address and the portal's own sign-up fields.
Social sign-in (Google, Apple, Facebook) is not on the site yet.
The pages offer only the methods core's `auth.methods` reports on for the portal: no email and
phone choice when one is off, and no sign-in form when both are. Core sends a sign-up code even
to an address that has an account (confirming it signs in), and a sign-in code only to one that
has; the notes after sending say exactly that, never whether the address has an account.

**Codes in the subject.** Core's default code email puts the code in its subject line. The
code then shows wherever subjects do: phone lock screens and notifications, inbox lists, and
logs of mail servers or filters that record subjects. Anyone who sees it can sign in as the
traveller within the code's 10 minutes. The site never logs or shows a code, and TMS does not
change core's email; a template without the code in the subject is core's change to make.

**The session** is core's tokens in a second sealed, httpOnly cookie, `tms_session`, per site.
Before each page the server renews the access token when it has under a minute left; one renewal
runs per refresh token in each server. Several servers need no sticky routing: core locks the
session, and a refresh token used again within 60 seconds gets the same new tokens; used again
later, it ends the session (`site/e2e/account.spec.ts` F, `docs/release.md`). A
session core ended (signed out everywhere, or lapsed) clears, and the next account page asks the
traveller to sign in again, back to the page they were on. Signing out ends it at core too. Pages
for a signed-in visitor are `Cache-Control: private, no-store` and `Vary: Cookie`.

**After signing in** the traveller returns to the page they came from: only a page of this site
in their language, never another host. Signing in mid-checkout keeps the seats held and the names
typed; what they book signed in is theirs (TMS sends no guest key) and opens in the account.

**Guest bookings** made in this browser show under My bookings until the traveller adds them
(`POST /me/bookings/claim` with the booking's key). An email that matches the account never adds
one. Once added, the key stops and leaves the browser. The
claim that adds it writes one core audit entry, `tms.booking.claimed`: the booking, the customer,
the portal and channel, with no key, token or traveller detail; a retry or a losing race writes
none. A key that no longer opens its booking
(expired, stopped, another site's) says so and leaves too.

**Core's code limit.** Core sends at most 10 sign-in codes a minute per address, and counts the
address it sees. The site names each visitor to core in `X-Forwarded-For`, which core believes
only from loopback and private networks. Run the site server where core sees it on one of those
(the same host or private network), or every visitor shares the server's 10 a minute.

## Managing a booking (Stage 4)

| Address                                           | What it does                                              |
| ------------------------------------------------- | --------------------------------------------------------- |
| `/{lang}/account/bookings/{number}`               | Money, payments, receipts, and what the traveller can ask |
| `/{lang}/account/bookings/{number}/cancel`        | The policy, today's refund estimate, and the request      |
| `/{lang}/account/bookings/{number}/travellers`    | Traveller details, until the cut-off                      |
| `/{lang}/account/bookings/{number}/receipts/{id}` | A receipt, sandboxed; `?download=1` saves it              |

- **Money** is TMS's: total, deposit required and still to pay (`depositDue`), paid, refunded,
  refund due, left to pay. The site adds nothing up. TMS keeps no payment deadline, so none shows.
- **Bank transfer** shows the company's account for the booking's channel, the amount with its
  currency and the reference, each with a copy button. Nothing is paid until the office records
  the transfer (or a gateway reports a payment): then the balance follows.
- **Payments** list each invoice as core keeps it: amount, how (online, transfer, cash) and when.
  **Receipts** are core's eBarimt receipts; one opens as a page of its own under a sandboxed
  Content-Security-Policy (no script, no cookies), never cached. A company with no eBarimt shows
  none.
- **Cancellation:** the traveller reads the policy and today's estimate, adds a reason if they like,
  and sends a request. The booking page shows it waiting, approved (cancelled, with the refund due)
  or declined (with the office's note). The office decides on the booking in TMS.
- **Traveller details:** their own and those of travellers on the booking only; another customer
  shows by name. Private fields are written, never shown back.

`pnpm e2e:site` gives Gobi an eBarimt config at a PosAPI stand-in (`site/e2e/posapi.ts`, port
4190), so core issues real receipts in the tests.

## Website enquiries

Enable **Receive tour enquiries** in the channel's **Website API** settings. This grants `enquiries:write` to the website server and leaves booking and payment scopes unchanged. The tour must be a published, listed product with dates or a price on request. Staff-only private trips stay outside the public catalogue.

The form asks for a name, an email or phone number, group size, and optional date and requirements. The request appears in **Enquiries** with its source channel, tour and submitted contact details. From **Quotations**, choose **New option** to start with the tour's published itinerary. The group size starts in Adults until staff confirm the breakdown. Submitting the form creates no booking, invoice or payment and sends no acknowledgement email.

The API uses a secret portal token. It limits intake to six requests per minute per visitor (IPv4 address or IPv6 /64) and 60 per minute across a portal, shared by its keys and API aliases. The counters are in memory per API instance. Retries with the same request ID and details acknowledge the existing enquiry.

Migration 0035 adds nullable intake fields, a tenant-scoped channel foreign key and a partial unique index to the existing enquiry table. Existing records keep their values. Apply it before starting the new API, then refresh the staff UI and website before enabling the scope. An older API can still use the migrated table, with website intake unavailable until the new API starts.
