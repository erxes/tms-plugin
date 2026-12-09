# Customer portal: what exists and what to build

Status: **the website's browsing (Stage 1), guest booking and payment (Stage 2) and accounts
(Stage 3) are built** (`docs/site.md`): catalogue and tour pages, a six-step checkout, core's
code sign-in, My bookings with days and payment, profile, devices, and adding guest bookings.
Browser booking access is fixed (`docs/browser-booking-access.md`). TMS and core serve the APIs
below. `docs/public-api.md` is the full reference for the portal API.

## What exists

**Core** (`<erxes address>/core/v1`) signs customers in. Every call carries the portal's token
as `X-Portal-Token`; calls for a signed-in customer also send their token as
`Authorization: Bearer <accessToken>`.

| Route                                                     | What it does                                        |
| --------------------------------------------------------- | --------------------------------------------------- |
| `POST /portal-auth/token`                                 | A portal key (publishable or secret) → 15-min token |
| `GET /portal/auth/methods`, `GET /portal/auth/fields`     | How this portal signs in; its sign-up fields        |
| `POST /portal/auth/sign-up`, `/sign-up/confirm`           | Sign up with an email or phone, then its code       |
| `POST /portal/auth/code`, `/sign-in`                      | Get a code, sign in with it (no passwords)          |
| `POST /portal/auth/social`                                | Google, Apple or Facebook, when the portal has them |
| `POST /portal/auth/refresh`, `/sign-out`                  | New tokens; sign out                                |
| `GET`/`PATCH /portal/me`                                  | The customer's name and contact                     |
| `/portal/me/logins`, `/sessions`, `/sign-out-everywhere`  | Sign-in addresses and devices                       |
| `/portal/me/notifications` (and `/read`, `/unread-count`) | Messages core sent the customer                     |
| `POST /portal/contact`                                    | The website's contact form                          |

**TMS** (`<plugin address>/portal/v1`), with the channel's `X-Portal-Token`:

| Route                                                                 | Scope            | What it does                                    |
| --------------------------------------------------------------------- | ---------------- | ----------------------------------------------- |
| `GET /tours`, `GET /tours/{id}` (`?language=mn\|en`)                  | `catalog:read`   | Published words, pictures, day-by-day           |
| `GET /departures`, `/departures/{id}`, `/availability`                | `catalog:read`   | Dates on sale, seats left                       |
| `POST /quotes`                                                        | `catalog:read`   | The price now; `PRICE_ON_REQUEST` when none     |
| `POST /capacity-holds`, `/{id}/confirm`, `/{id}/release`              | `bookings:write` | Keep seats, then book them                      |
| `POST /bookings`, `GET`/`PATCH /bookings/{id}`, `/confirm`, `/cancel` | `bookings:*`     | Book and manage this channel's bookings         |
| `POST /bookings/find`                                                 | `bookings:read`  | A booking by number and contact email           |
| `GET /payments/gateways`, `POST /bookings/{id}/payments`              | `bookings:write` | Pay the deposit or the rest online              |
| `GET /payments/bank-transfer`, `POST /bookings/{id}/bank-transfer`    | `bookings:write` | The account, amount and reference to transfer   |
| `GET /me`                                                             | signed in        | Name, contact and travel details TMS keeps      |
| `GET /me/bookings`, `GET /me/bookings/{number}`                       | signed in        | Their bookings, with passengers, payments, days |
| `POST /me/bookings/{number}/payments`                                 | signed in        | Pay the deposit or the rest online              |

`/me` shows the customer's bookings made on that channel and those the office made for them (by
phone, or from an accepted quotation). Answers never show office notes, costs, suppliers or other
customers' data.

**How a website signs a customer in:** its server trades its portal key for a portal token. The
customer signs up or in with a code at core, and core returns the customer's `accessToken` and
`refreshToken`. The website sends both tokens to TMS's `/me` routes, and refreshes the customer's
token at core before it ends.

## What the API does not do yet

- No `/me` route for a bank transfer. A channel booking's owner or guest gets transfer details
  from `/bookings/{id}/bank-transfer`, but never for an office or FIT booking.
- No eBarimt receipts for customers: the office sees and emails them; the portal can't list or
  download them.
- No cancellation or refund request from `/me`. A customer sees `status`, `refundDue` and each
  payment's `refundedAmount`, and the channel's server can cancel its own channel's bookings.
- A customer can't change the travel details TMS keeps (passport, birth date) through `/me`;
  core's `PATCH /portal/me` changes only name and contact.
- Online payment needs a payment gateway connected in core (Settings › Integrations).

## Plan for a customer-facing site

One responsive web app per travel company, served from the company's own address, built on the
APIs above. Each step works with what exists, unless it says otherwise.

1. **Public booking website.** Tour list and search, tour page (pictures with alt text, day-by-day,
   price or "on request"), departure picker with seats, quote, hold, and booking for a guest or a
   signed-in customer, with both languages. Its server keeps the secret portal key; the browser
   uses a publishable key.
2. **Registration and sign-in.** Code by email or phone, social sign-in where the portal has it,
   sign-up fields from `/portal/auth/fields`, token refresh, sign-out and device list.
3. **My bookings.** List with status, dates, amount to pay and refund due.
4. **Booking detail and itinerary.** Passengers' names, the days as sold, payments and their status.
5. **Payments, receipts and refunds.** Online deposit or rest, with the gateway's QR code or link.
   Bank transfer for signed-in customers, receipts, and cancel or refund requests **need new TMS
   routes** (listed above) before the site can offer them.
6. **Profile and travellers.** Name and contact through core. Passport and other travel details
   **need a TMS route** to change them.
7. **Responsive UI.** Mobile first at 320 px and up, both languages, light and dark, an accessible
   name on every control, using erxes-ui's design tokens so it matches the staff screens.

Ship 1–4 first: they need no API change. Then add the TMS routes for 5–6, each with its own tests,
before their screens.
