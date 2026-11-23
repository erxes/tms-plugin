# Website API

For a tour operator's website, or a partner's system, that sells TMS tours. Money is in the
currency's smallest unit.

**Address:** `https://<plugin address>/public/v1`. The document is
`/api/openapi/portal.json`, shown in core's Settings › Developer › API reference.

**Portal token:** each channel is a portal in erxes. Its server calls with a customer key:

1. In erxes, open Settings › API keys › Customer keys and make a key for the channel's portal
   (it has the channel's name). The key is shown once. Keep it on your server, never in
   browser or app code.
2. Trade it for a 15-minute token: `POST <erxes address>/core/v1/portal-auth/token` with
   `{ "key": "<customer key>" }`. Ask again before it lapses.
3. Send the `accessToken` as `X-Portal-Token`.

- A token sees only its own organisation, and only the tours and departures listed for its
  channel. Another channel's holds and bookings answer 404.
- What the portal may do is set on the channel, in Tours › Channels › the channel › Portal
  access: `catalog:read`, `bookings:read`, `bookings:write`, `bookings:confirm`. Give a website
  only what it needs. A new channel may only `catalog:read`.
- Revoke the key in erxes and its tokens stop within 15 minutes. Switch the channel off and
  they stop at once.

**Limits:** per customer key, 600 requests a minute. Of those, 60 may be `POST /bookings/find`,
and 120 may be other `POST` or `PATCH` calls, paying included. Look-ups don't count toward the
120, so guessed look-ups never stop travellers paying. Past a limit, the answer is 429
`RATE_LIMITED`.

**Errors** of a known route carry `code` and `message`. 400: bad input. 401: no portal token,
a wrong or lapsed one, a portal no Tours channel runs, or a switched-off channel. 403: the
channel's portal lacks a scope, or Tours is off or read-only for the organisation. 404: not on
sale to this channel, or no such route. 409: the seats or the state changed. 503: erxes did not
answer; try again shortly.

**Signed-in travellers:** send the traveller's customer token from core as
`Authorization: Bearer <token>` next to the portal token. A booking made with it is theirs and
shows in the customer API below. Without a token, erxes finds or adds the traveller from the
contact's email or phone. A portal token can't name a customer itself. A token that isn't
valid, or was signed in to another portal, answers 401 `Sign in again`.

**Core's agents** send only the traveller's customer token, with no portal token. The call then
acts for the channel whose portal the traveller signed in to, under its scopes, and stops when
that channel is switched off. Its limits count per traveller.

| Group      | Route                                                   | Scope                                   | Purpose                                            |
| ---------- | ------------------------------------------------------- | --------------------------------------- | -------------------------------------------------- |
| Tours      | `GET /tours?search=&cursor=&limit=`                     | `catalog:read`                          | Tours this channel sells, with refund rules        |
| Tours      | `GET /tours/{id}`                                       | `catalog:read`                          | A tour with its day-by-day itinerary               |
| Departures | `GET /departures?tourId=&from=&to=`                     | `catalog:read`                          | Departures on sale, soonest first, with seats left |
| Departures | `GET /departures/{id}`, `GET /availability`             | `catalog:read`                          | One departure; whether it has the seats asked for  |
| Quotes     | `POST /quotes`                                          | `catalog:read`                          | What a group would pay now; nothing is kept        |
| Holds      | `POST /capacity-holds`, `/release`                      | `bookings:write`                        | Keep seats for a while, or give them back          |
| Holds      | `GET /capacity-holds/{id}`                              | `bookings:read`                         | Whether a hold still keeps its seats               |
| Holds      | `POST /capacity-holds/{id}/confirm`                     | `bookings:write` and `bookings:confirm` | Book the held seats for the passengers given       |
| Bookings   | `POST /bookings`, `GET`, `PATCH`, `/confirm`, `/cancel` | `bookings:*`                            | Book, read, confirm and cancel                     |
| Bookings   | `POST /bookings/find`                                   | `bookings:read`                         | A booking by its number and contact email          |
| Payments   | `POST /bookings/{id}/payments`                          | `bookings:write`                        | Pay the deposit or the rest online                 |

Seats left are the smaller of the departure's free seats and what the channel's allocation
still allows. A tour's `cancellationPolicy` lists its refund rules: the share refunded when a
booking is cancelled at least so many days before the start.

Create calls take an `idempotencyKey`. Repeating a call with the same key returns the first
result, so retries are safe.

Answers never show the office's notes, who in the office made a record, suppliers or costs.
`notes` sent with a booking reach the office but are not read back.

## A typical booking

1. `POST /capacity-holds` with `departureId` and `seats`. The seats are kept for the
   organisation's hold time; a lapsed hold keeps none. Seats never oversell, even when many
   holds arrive at once: the extra ones answer 409.
2. `POST /capacity-holds/{id}/confirm` with the contact and `passengers`. Or skip the hold:
   `POST /bookings` holds and books in one call.
3. `POST /bookings/{id}/payments` with `part`: `deposit` or `balance` (the default). The
   answer has `qrImage`, `shortUrl` and bank app `links`, from the payment gateway set up in
   erxes, and `expiresAt`. A new invoice, from the website or the office, never takes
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
4. A traveller looks up a booking with `POST /bookings/find`, `number` (any case) and
   `email`. A wrong pair and a booking of another channel both answer 404. The answer shows
   passengers' names only, never their documents or birth dates. `POST /bookings/{id}/cancel`
   cancels it and answers with the refund its rules give.

A booking's `price` shows the channel's own commission. Show travellers `total`, not it. The
`/bookings/find` answer and the customer API leave the commission and the channel out.

# Traveller sign-in

Travellers sign in to one channel's portal. Each channel is a portal in erxes, with its own
traveller accounts: the same person on two channels has two accounts.

1. Open Tours › Channels, pick the channel and add its **web addresses**, such as
   `https://tours.example.mn` (or `http://localhost:3000` while developing). Browsers can sign
   in and call the customer API only from these.
2. Copy the channel's **portal id** from the same page.
3. Create an account: `GET <erxes address>/core/v1/customer-auth/fields?portal=<portal id>`
   lists the extra fields travellers may fill in. `POST /core/v1/customer-auth/sign-up` with
   `{ "portal", "kind": "email", "value": "bat@example.mn", "firstName", "lastName"?,
   "birthDate"?, "customFields"? }` emails a code; `POST /core/v1/customer-auth/sign-up/confirm`
   with `{ "portal", "kind", "value", "code" }` makes the account and signs in. An address
   that already has one gets a code too, and confirming it signs in.
4. Sign in: `POST /core/v1/customer-auth/code` with `{ "portal", "kind", "value" }` emails a
   code to an address with an account (any other gets none, with the same answer), then
   `POST /core/v1/customer-auth/sign-in` with the `code`. Both ways answer `accessToken`
   (15 minutes), `refreshToken` and `customer`; `POST /core/v1/customer-auth/refresh` with the
   `refreshToken` gives a new pair. Phone codes need an SMS provider in erxes.

Send the `accessToken` as `Authorization: Bearer <token>` to the customer API below, or to the
website API next to the portal token.

# Customer API

For a traveller signed in on a channel's website or app. The address is
`https://<plugin address>/customer`; the document is `/api/openapi/customer.json`, also in core's
API reference.

**Token:** the `accessToken` from sign-in, as `Authorization: Bearer <token>`. No portal token is
needed. Browsers may call it only from the channel's web addresses; another address answers 403. Apps and servers send no `Origin` and need none. A token for a portal no Tours channel runs
answers 401, and a switched-off channel 403.

A traveller sees only the bookings they made on the channel they signed in to. Another booking
answers 404. Answers hide the same office-only fields as the website API, and passengers'
documents and birth dates.

| Route                              | Purpose                                                            |
| ---------------------------------- | ------------------------------------------------------------------ |
| `GET /me`                          | Their name and contact, and the travel details TMS keeps           |
| `GET /bookings`                    | Their bookings, newest first, up to 200                            |
| `GET /bookings/{number}`           | One booking by its number (any case), with passengers and payments |
| `POST /bookings/{number}/payments` | Pay the `deposit` or the `balance`, as on the website API          |

**Limits:** per traveller, 600 requests a minute, 120 of them `POST`. Errors are as on the
website API; 401 means sign in again.
