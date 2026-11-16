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

**Limits:** per key, 600 requests a minute, of which 120 may be `POST` or `PATCH`. Past it,
the answer is 429 `RATE_LIMITED`.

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

Seats left are the smaller of the departure's free seats and what the channel's allocation
still allows. A tour's `cancellationPolicy` lists its refund rules: the share refunded when a
booking is cancelled at least so many days before the start.

Create calls take an `idempotencyKey`. Repeating a call with the same key returns the first
result, so retries are safe.
