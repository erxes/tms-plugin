# Portal API

For a tour operator's website or mobile app, or a partner's system, that sells TMS tours. Money
is in the currency's smallest unit.

**Address:** `https://<plugin address>/portal/v1`. The document is
`/api/openapi/portal.json`, shown in core's Settings › Developer › API reference. Before
2026-11-23 the address was `/public/v1`, which still answers while sites move.

**Portal token:** a channel runs on a portal in erxes. Its apps and server call with a portal key:

1. In erxes, open Settings › API keys › Portal keys and make a key for the channel's portal
   (shown in Tours › Settings › Website API for the channel), of one of two kinds:
   - **Publishable** (`erxpk_…`) for a website or mobile app: it goes inside the app, where
     anyone can read it. A browser may trade it and call only from the portal's web
     addresses; a mobile app sends no `Origin`.
   - **Secret** (`erxp_…`) for your own server: keep it there, never in browser or app code.
     A browser holding a secret key's token gets 403 `ORIGIN_NOT_ALLOWED`.
2. Trade it for a 15-minute token: `POST <erxes address>/core/v1/portal-auth/token` with
   `{ "key": "<portal key>" }`. Ask again before it lapses.
3. Send the `accessToken` as `X-Portal-Token`. Browsers may call from any page (no cookies):
   the token decides.

- A token sees only its own organisation, and only the tours and departures listed for its
  channel. Another channel's holds and bookings answer 404.
- What the portal may do is set in Tours › Settings › Website API, per channel:
  `catalog:read`, `bookings:read`, `bookings:write`, `bookings:confirm`. Give a website
  only what it needs. A new channel may only `catalog:read`.
- Revoke the key in erxes and its tokens stop within 15 minutes. Switch the channel off and
  they stop at once.

**Limits:** per visitor in each organisation, 600 requests a minute. Of those, 60 may be
`POST /bookings/find`, and 120 may be other `POST` or `PATCH` calls, paying included. Look-ups
don't count toward the 120, so guessed look-ups never stop travellers paying. A publishable
key's caller is one visitor by address, at a quarter of each limit. A server with a secret key
is one visitor unless it names the visitor it calls for in `X-Visitor-Ip` (their IP address).
Past a limit, the answer is 429 `RATE_LIMITED`.

**Errors** of a known route carry `code` and `message`. 400: bad input. 401: no portal token,
a wrong or lapsed one, a portal no Tours channel runs, or a switched-off channel. 403
`ORIGIN_NOT_ALLOWED`: a browser without a publishable key's token from its own address. 403: the
channel's portal lacks a scope, or Tours is off or read-only for the organisation. 404: not on
sale to this channel, or no such route. 409: the seats or the state changed; `PRICE_ON_REQUEST`
when the tour's `pricingMode` is `on_request`, so it has no list price. 503: erxes did not
answer; try again shortly.

**Tours** say how they run (`scheduling`: `scheduled` or `on_request`), their `market` and their
`pricingMode` (`per_person`, `per_group`, `on_request`). A per-group quote has one `group` line.
`tourType` is deprecated: new tours leave it empty.

**Signed-in travellers:** send the traveller's customer token from core as
`Authorization: Bearer <token>` next to the portal token. A booking made with it is theirs and
shows under `/me` below. Without a token, erxes finds or adds the traveller from the
contact's email or phone. A portal token can't name a customer itself. A token that isn't
valid, or was signed in to another portal, answers 401 `Sign in again`.

**Core's agents** send only the customer token core minted for them, with no portal token. The
call then acts for the channel whose portal the traveller signed in to, under its scopes, and
stops when that channel is switched off. Its limits count per agent. A traveller's own token
always needs `X-Portal-Token` with it.

| Group      | Route                                                                                        | Scope                                   | Purpose                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Site       | `GET /site`                                                                                  | `catalog:read`                          | The channel's name, time zone, today, deposit, and how it books online                  |
| Site       | `GET /site/website?preview=`                                                                 | `catalog:read`                          | The published website: name, languages, colours, pictures, words, contact, home page    |
| Tours      | `GET /tours?search=&destination=&category=&market=&month=&minDays=&maxDays=&available=&ids=` | `catalog:read`                          | Tours this channel sells, filtered, with `total`, `fromPrice` and `nextDeparture`       |
| Tours      | `GET /tours/facets`                                                                          | `catalog:read`                          | The filters' values, each with its number of tours                                      |
| Tours      | `GET /tours/{id}`                                                                            | `catalog:read`                          | A tour with its day-by-day itinerary                                                    |
| Departures | `GET /departures?tourId=&from=&to=&closed=&language=`                                        | `catalog:read`                          | Departures on sale, soonest first, with seats left, `state`, `fromPrice` and `tourName` |
| Departures | `GET /departures/{id}`, `GET /availability`                                                  | `catalog:read`                          | One departure; whether it has the seats asked for                                       |
| Quotes     | `POST /quotes`                                                                               | `catalog:read`                          | What a group would pay now; nothing is kept                                             |
| Holds      | `POST /capacity-holds`, `/release`                                                           | `bookings:write`                        | Keep seats for a while, or give them back                                               |
| Holds      | `GET /capacity-holds/{id}`                                                                   | `bookings:read`                         | Whether a hold still keeps its seats                                                    |
| Holds      | `POST /capacity-holds/{id}/confirm`                                                          | `bookings:write` and `bookings:confirm` | Book the held seats for the passengers given                                            |
| Bookings   | `POST /bookings`, `GET`, `PATCH`, `/confirm`, `/cancel`                                      | `bookings:*`                            | Book, read, confirm and cancel                                                          |
| Bookings   | `POST /bookings/find`                                                                        | `bookings:read`                         | A booking by its number and contact email                                               |
| Payments   | `POST /bookings/{id}/payments`                                                               | `bookings:write`                        | Pay the deposit or the rest online                                                      |
| Payments   | `GET /payments/gateways`                                                                     | `bookings:write`                        | The payment accounts to offer, in order                                                 |
| Payments   | `GET /payments/bank-transfer`                                                                | `bookings:write`                        | The bank account to transfer to, when offered                                           |
| Payments   | `POST /bookings/{id}/bank-transfer`                                                          | `bookings:write`                        | Pay by transfer: account, amount and reference                                          |
| Payments   | `POST /bookings/{id}/payments/refresh`                                                       | `bookings:read`                         | Ask erxes how the open invoices stand; the booking with its payments                    |

**Prices and dates in lists.** Each tour gives `fromPrice` (`amount`, `currency`, `per`:
`person` or `group`), the pricing rules' price for a group of the tour's minimum size at its
cheapest departure on sale (or today, with none), and null for a tour priced on request.
`nextDeparture` is the soonest departure with seats, else the soonest on sale. Filters and
search read the tour as published. `month` is YYYY-MM: tours with a departure on sale that month.
`closed=true` adds future departures whose sales closed, with `state: "closed"`, never bookable.

A tour's `images` contains its approved gallery, with the cover first. When the
tour has no picture of its own, the published revision uses the linked product's gallery. `GET /tours/{id}` also
gives `pictures`, each with its address, `role`, `alt` text and `caption` in the language asked
(empty `alt` for a decorative one). Each address is
`<plugin address>/public/images/{orgId}/{tourId}/{fileId}`, which an `<img src>` opens with no
key. Each request checks the current publication before redirecting to a short-lived
storage link. A storage link already issued expires on its normal schedule.

**Upgrading from #83.** The itinerary cover (`itineraryCoverUrl`) and each day's
`images` follow the published tour revision. `dayPictures` includes the builder's
captioned photographs, each with its day number, alt text and caption. Saving a draft or publishing the itinerary
alone keeps the previous public URLs. Publish the tour changes to switch the catalogue
and image route to the approved itinerary. Existing bookings keep their itinerary IDs.

Day details include the meeting point and local time, preparation, safety and accessibility, and
optional activities. Private notes and supplier IDs are omitted. Each itinerary published after
migration 0037 keeps its own language and saved day translations. New translations take effect
when the new itinerary and corresponding tour revision are published.

Both tour routes take an optional `language`, such as `zh`. When the organisation offers that
language (Settings › General › Translation languages), the tour's and each day's translated text
replaces the original field by field. A field left untranslated, a language not offered, or no
`language` gives the original text. A code that is not a language code answers 400.

Seats left are the smaller of the departure's free seats and what the channel's allocation
still allows. A full departure says `waitlistOpen` (see [Waitlist](#waitlist)). A tour's `cancellationPolicy` lists its refund rules: the share refunded when a
booking is cancelled at least so many days before the start.

Create calls take an `idempotencyKey`. Repeating a call with the same key returns the first
result, so retries are safe. From a browser or app it needs at least 22 random characters.

**Browsers and apps** (a publishable key) reach an existing hold or booking only with proof it is
theirs: the traveller's token for a booking they own, or its guest key in `X-Booking-Key`. The
answer to their `POST /capacity-holds`, `POST /bookings` or hold confirm carries the guest key
once, as `accessKey`; a hold's key also opens its booking. Keep it with the booking: it works
until 30 days after the trip. With proof they may read (passengers' documents and birth dates
hidden), pay, get transfer details and confirm. `PATCH`, `/cancel` and `/bookings/find` are the
company's server's. Without proof, the answer is 404. `docs/browser-booking-access.md` has the
model.

**A server acting as its visitor.** A company's server that books for a visitor sends
`X-Act-As: guest` with its secret key's token. TMS then treats the call as that visitor's browser:
it hands out guest keys, asks for them, and hides passports, as above. The site in `site/` books
this way, so a fault on the site can't open another visitor's booking. Any other value answers 400.

`GET /site/website` answers what the company published in TMS › Settings › Website, each word
filled in every language it offers. `preview` (a member's one-hour preview link) answers the draft
instead, to a secret key only. `ids` on `GET /tours` (up to 12, comma-separated) lists those
tours, for the featured tours on a home page.

`GET /site` also says how the channel books online: `booksOnline` (its portal may read, make and
confirm bookings), `infantsTakeSeats`, `travellerDetails` (what the company needs of each
traveller before the trip: `lastName`, `contact`, `birthDate`, `nationality`, `documentNumber`,
`emergencyContact`) and `holdMinutes`.

Answers never show the office's notes, who in the office made a record, suppliers or costs.
`notes` sent with a booking reach the office but are not read back.

## A typical booking

1. `POST /capacity-holds` with `departureId` and `seats`. The seats are kept for the
   organisation's hold time; a lapsed hold keeps none. Seats never oversell, even when many
   holds arrive at once: the extra ones answer 409.
2. `POST /capacity-holds/{id}/confirm` with the contact and `passengers`. Or skip the hold:
   `POST /bookings` holds and books in one call. A phone is empty or 6 to 15 digits (`+`, spaces,
   dots, dashes and brackets are fine) and a birth date is no later than today; else 400.
   A travel document changed later on `/me` has to last until the trip starts.
3. `POST /bookings/{id}/payments` with `part`: `deposit` or `balance` (the default), and
   `gatewayId`: one of `GET /payments/gateways`, the channel's payment accounts (Settings ›
   Payments), else its first. Picking another account cancels the open invoices on the others.
   The answer has `qrImage`, `shortUrl` and bank app `links`, and `expiresAt`. `returnUrl` is
   where card pages send the payer back; it must be on one of the portal's web addresses (400
   otherwise). Opening a link marks nothing paid: `POST /bookings/{id}/payments/refresh` asks
   erxes how each open invoice stands and answers the booking with its paid total. A new invoice, from the website or the office, never takes
   the open invoices past what is left to pay. Asking again for the same part returns its open invoice.
   With the deposit's invoice open, `balance` asks only for the rest; when the open invoices
   already cover what is due, the answer is the newest of them. An open invoice comes back
   as it is, even near `expiresAt`: show the time, and ask again once it lapses. Each call
   first checks erxes for invoices paid or lapsed since. One payment call per booking runs at
   a time; another at the same moment answers 409 with `busy: true`, so try again in a
   second (up to a minute if a call broke off midway). 409 also when nothing is left to pay
   or the booking is cancelled. Cancelling a booking, or its departure, cancels its open
   invoices in erxes right after, so they can't be paid; one paid just before still
   counts. Otherwise the office can't take back an open website invoice; it lapses on its
   own. A discount given while an invoice is open doesn't shrink that invoice.
   Or by bank transfer, when `GET /payments/bank-transfer` answers `offered: true` (Settings ›
   Payments › Bank transfer): `POST /bookings/{id}/bank-transfer` with `part` answers with the
   bank (`bankCode`, `bankName`, `bankNameMn`), `accountNumber`, `recipient`, the `amount` and
   the `reference` (the booking number) to write in the transfer note. It cancels the open
   online invoices; the booking stays unpaid until the office records the transfer. 400 when
   the channel offers no bank transfer.
   The booking's answer, from `POST /bookings` and the `/me` booking routes, carries its
   `schedule`: flat rows of `id`, `kind` (`deposit`, `installment`, `balance`), `label`,
   `dueDate`, `amount`, `currency`, `paidAmount` and `status` (`paid`, `due`, `overdue`, `cancelled`),
   oldest due first. Payments cover the rows in that order. `deposit` asks for what falls
   due on the day of booking: the deposit row, or all of it when booked inside the balance
   window. The office may change the schedule and plans it again when the total changes.
4. The company's server looks a booking up for a traveller with `POST /bookings/find`, `number`
   (any case) and `email`. A wrong pair and a booking of another channel both answer 404; a
   browser's call answers 403. The answer shows passengers' names only, never their documents or
   birth dates. The server's `POST /bookings/{id}/cancel` cancels it and answers with the refund
   its rules give.

**Add-ons.** `GET /tours/{id}` lists the tour's add-ons on sale in `addons`: `id`, `name`,
`description`, `unit` (`per_passenger` or `per_booking`), `price` in the tour's currency,
`maxQuantity` (`null`: no limit) and `dayNumber` (the itinerary day of an optional excursion,
or `null`). `POST /bookings` and `POST /capacity-holds/{id}/confirm` take them as flat rows in
`addons`: `addonId`, `quantity` (default 1) and, for a `per_passenger` add-on,
`passengerIndex`: the passenger's place in `passengers`, from 0. A `per_booking` add-on takes
no `passengerIndex`. An add-on off sale, of another tour, or past its `maxQuantity` answers 409. They are priced at booking time and add to `price.lines` (each with its `addonId`) and
the total; the booking's answer, `/bookings/find` and the `/me` booking routes list them in
`addons` with the `name` and `unitPrice` sold at, the `passengerId` and the `dayNumber`.
`POST /quotes` prices the tour alone.

**Rooms.** Each passenger of `POST /bookings` and `POST /capacity-holds/{id}/confirm` may
carry `roomType`: `single`, `twin` (the default), `double`, `triple` or `shared` (a bed in a
room with another traveller of the same sex is not promised: the office pairs solo
travellers). `single` adds the price rule's single supplement to `price.lines`; any other
value answers 400.

A booking's `price` shows the channel's own commission. Show travellers `total`, not it. The
`/bookings/find` answer and the `/me` routes leave the commission and the channel out.

# Traveller sign-in

Travellers sign in to one channel's portal. Each channel is a portal in erxes, with its own
traveller accounts: the same person on two channels has two accounts.

1. Open Tours › Channels, pick the channel and add its **web addresses**, such as
   `https://tours.example.mn` (or `http://localhost:3000` while developing). Browsers can sign
   in only from these, and a publishable key's tokens only come from them.
2. Every call below sends the channel's portal token as `X-Portal-Token`, the same token
   the portal API takes; it names the portal, so no call names it. A browser makes them only
   with a publishable key's token traded from that same web address.
3. Create an account: `GET <erxes address>/core/v1/portal/auth/fields` lists the extra
   fields travellers may fill in. `POST /core/v1/portal/auth/sign-up` with
   `{ "kind": "email", "value": "bat@example.mn", "firstName", "lastName"?, "birthDate"?,
   "values"? }` emails a code; `POST /core/v1/portal/auth/sign-up/confirm` with
   `{ "kind", "value", "code" }` makes the account and signs in. An address that already has
   one gets a code too, and confirming it signs in.
4. Sign in: `POST /core/v1/portal/auth/code` with `{ "kind", "value" }` emails a code to an
   address with an account (any other gets none, with the same answer), then
   `POST /core/v1/portal/auth/sign-in` with the `code`. Both ways answer `accessToken`
   (15 minutes), `refreshToken` and `customer`; `POST /core/v1/portal/auth/refresh` with the
   `refreshToken` gives a new pair. Phone codes need an SMS provider in erxes.

Send the `accessToken` as `Authorization: Bearer <token>` next to the portal token.

# The traveller's own: `/me`

For a traveller signed in on a channel's website or app, in the portal API at
`https://<plugin address>/portal/v1/me`.

**Tokens:** the `accessToken` from sign-in, as `Authorization: Bearer <token>`, with the
channel's `X-Portal-Token`; without the traveller's token `/me` answers 401. Before 2026-11-23
these routes were `/customer/me`, `/customer/bookings` … with the traveller's token alone; that
address still answers while apps move (a browser there only from the channel's web addresses,
a switched-off channel 403).

A traveller sees the bookings they own on the channel they signed in to (booked signed in, or
claimed), and the ones the office made for them (by phone, or from an accepted quotation). A guest
booking that only has their email doesn't show until they claim it. Another channel's booking, or another
traveller's, answers 404. Answers hide the same office-only fields as the website API, and
passengers' documents and birth dates. One booking also gives `endDate` and its `itinerary`: the
days of the version it was sold with. Its `dayPictures` list contains file IDs, day numbers,
alt text and captions in display order. `itineraryFallback` and `itineraryLanguage`
describe when and in which language fallback content appears. Older bookings without a recorded
itinerary ID return an empty programme.

For a channel booking, `GET /bookings/{id}/itinerary` returns the same programme under
`bookings:read` and the booking's usual proof requirements. Retrieve photos through:

- `GET /bookings/{id}/itinerary-images/{fileId}` with the same channel and booking proof.
- `GET /me/bookings/{number}/itinerary-images/{fileId}` with the traveller's signed-in proof.

The file must belong to the purchased revision. Responses stream the image as
`private, no-store`. Requests for an inaccessible booking or file return 404.

| Route                                            | Purpose                                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `GET /me`                                        | Their name and contact, and the travel details TMS keeps                             |
| `GET /me/bookings`                               | Their bookings, newest first, up to 200                                              |
| `GET /me/bookings/{number}`                      | One booking by its number (any case): passengers, payments, schedule, days           |
| `POST /me/bookings/{number}/payments`            | Pay the `deposit` or the `balance`, as above                                         |
| `POST /me/bookings/{number}/bank-transfer`       | Pay the `deposit` or the `balance` by transfer: account, amount, reference           |
| `POST /me/bookings/{number}/payments/refresh`    | Ask erxes how its open invoices stand; the booking with its payments                 |
| `GET /me/bookings/{number}/payments`             | Each payment: amount, status, method and when core saw it paid                       |
| `GET /me/bookings/{number}/receipts`             | The eBarimt receipts core issued for the booking                                     |
| `GET /me/bookings/{number}/receipts/{id}`        | A receipt as an HTML page in the company's print template                            |
| `GET`, `POST /me/bookings/{number}/cancellation` | The policy and today's refund estimate; ask the office to cancel (one request waits) |
| `GET /me/bookings/{number}/travellers`           | Who travels; private details only say they're on file                                |
| `PATCH /me/bookings/{number}/travellers/{id}`    | Change their own or a booking-only traveller's details, before the cut-off           |
| `POST /me/bookings/claim`                        | Make a guest booking theirs, with its key in `X-Booking-Key`; the key stops          |
| `POST /me/waitlist`                              | Wait for seats on a full departure: `departureId`, `seats`, `note`, key              |
| `GET /me/waitlist`, `/{id}`                      | Their waitlist entries on this channel, with place in line and any offer             |
| `DELETE /me/waitlist/{id}`                       | Leave the line; an open offer's seats go back on sale                                |

## Waitlist

A departure on sale that cannot sell the seats asked for shows `waitlistOpen: true`
(`GET /departures/{id}` when it is sold out, `GET /availability` when the seats asked for don't
fit). A signed-in traveller then joins with `POST /me/waitlist`; a departure that still has the
seats answers 409, so book instead. A closed, cancelled or past-cutoff departure takes no
waitlist. The entry is on the caller's channel: when that channel's allocation, not the
departure, is used up, the traveller can still wait, and only seats the channel may sell are
offered to them. The `idempotencyKey` works as on bookings.

Entries wait in the order they joined (`position` 1 is next). When seats free up (a booking is
cancelled, moved or loses a passenger, a hold lapses or the capacity grows), the first entries
whose seats fit get an offer: the seats are held for them for the organisation's offer window
(24 hours unless changed), the entry turns `offered` with `holdId` and `offerExpiresAt`, and
the traveller is notified with a link to `/me/waitlist/{id}`. They book it with
`POST /capacity-holds/{holdId}/confirm` and their passengers, using their token; the entry
turns `converted` with `bookingId`. An offer nobody books lapses (`expired`) and the seats go to
the next in line. When the organisation turns automatic offers off, its staff make them.

**Limits** and errors are as on the rest of the portal API; 401 means sign in again. At the old
`/customer` address the limits count per traveller.
