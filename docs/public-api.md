# Website API

For a tour operator's website, or a partner's system, that sells TMS tours. Money is in the
currency's smallest unit.

**Address:** `https://<plugin address>/public/v1`. The document is
`/api/openapi/website.json`, shown in core's Settings › Developer › API reference.

**Key:** a website is a sales channel. Open Tours › Channels, pick the channel, and add a key
under API keys. The key is shown once. Send it as `x-api-key`. Keep it on your server, never in
browser or app code.

- A key sees only its own organisation, and only the tours and departures listed for its
  channel. Another channel's holds and bookings answer 404.
- A key has scopes: `catalog:read`, `bookings:read`, `bookings:write`, `bookings:confirm`.
  Give a website only what it needs.
- Revoke a key, or switch its channel off, and it stops at once. A key may also expire.

**Limits:** per key, 600 requests a minute. Of those, 60 may be `POST /bookings/find`, and
120 may be other `POST` or `PATCH` calls, paying included. Look-ups don't count toward the
120, so guessed look-ups never stop travellers paying. Past a limit, the answer is 429
`RATE_LIMITED`.

**Errors** of a known route carry `code` and `message`. 400: bad input. 401: no key, a
wrong, revoked or expired key, or a switched-off channel. 403: the key lacks a scope, or Tours
is off or read-only for the organisation. 404: not on sale to this channel, or no such route.
409: the seats or the state changed. 503: erxes did not answer; try again shortly.

The document also lists a customer token. TMS ignores it until the customer API is in.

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
   or the booking is cancelled. The office can't take back an open website invoice; it
   lapses on its own. A discount given while an invoice is open doesn't shrink that invoice.
4. A traveller looks up a booking with `POST /bookings/find`, `number` (any case) and
   `email`. A wrong pair and a booking of another channel both answer 404. The answer shows
   passengers' names only, never their documents or birth dates. `POST /bookings/{id}/cancel`
   cancels it and answers with the refund its rules give.

A booking's `price` shows the channel's own commission. Show travellers `total`, not it.
