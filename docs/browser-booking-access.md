# Browser booking access

Status: **fixed** (migration 0028). Before it, a channel's publishable key opened every booking and
hold on the channel by id, `/bookings/find` turned a number and an email into that id, and a guest
booking showed in the account of whoever owned its contact email.

## Callers

| Caller                   | How TMS knows it                                        | Reaches an existing booking or hold             |
| ------------------------ | ------------------------------------------------------- | ----------------------------------------------- |
| Company server           | Portal token of a **secret** key                        | Every one on its channel, as before             |
| Company server as guest  | A secret key's token and `X-Act-As: guest`              | As a guest: the one its `X-Booking-Key` opens   |
| Signed-in traveller      | Core's customer token, with either kind of portal token | The bookings they own online                    |
| Guest                    | Publishable key's token and `X-Booking-Key`             | The one hold and booking the key opens          |
| Anonymous browser or app | Publishable key's token alone                           | None: catalogue, quotes, new holds and bookings |

Core's agent (a customer token alone) is a signed-in traveller. Without proof, a booking or hold
answers **404**, so nothing confirms that it exists. An id, a booking number or an email is never
proof. `api/src/public/access.ts` holds these rules.

## What each caller may do

| Route                                                        | Server | Owner or guest                      | Anonymous |
| ------------------------------------------------------------ | ------ | ----------------------------------- | --------- |
| `GET /bookings/{id}`                                         | ✓      | ✓, passports and birth dates hidden | 404       |
| `POST /bookings/{id}/payments`, `/bank-transfer`, `/confirm` | ✓      | ✓                                   | 404       |
| `PATCH /bookings/{id}`, `POST /bookings/{id}/cancel`         | ✓      | 403: ask the company                | 404       |
| `POST /bookings/find`                                        | ✓      | 403                                 | 403       |
| `GET /capacity-holds/{id}`, `/release`, `/confirm`           | ✓      | with the hold's key                 | 404       |
| `POST /bookings` with a `holdId`                             | ✓      | with the hold's key                 | 404       |
| `POST /me/bookings/claim`                                    |        | signed in, with the key             |           |

A guest's key never reveals passports, birth dates or emergency contacts, even for their own
booking. A browser may still send them when booking. Cancelling stays with the company: the
signed-in owner asks it (`POST /me/bookings/{number}/cancellation`), and the office approves or
declines; a guest signs in and adds the booking to their account first.

## Guest keys

- **Made** from 32 random bytes (`tgk_…`), never from an id. The answer to a browser's
  `POST /capacity-holds`, `POST /bookings` or hold confirm carries it once, as `accessKey`. A hold's
  key also opens the booking the hold becomes.
- **Kept safely:** `tms_guest_keys` stores its SHA-256 to find it, and a copy sealed with
  AES-256-GCM under a key derived from `PLUGIN_SECRET` (HKDF). The sealed copy only answers a
  retried create. Logs redact `X-Booking-Key`, and audit rows name the booking, never the key.
- **Retries:** the same idempotency key answers the same booking and the same key, at once or
  later. The departure lock and a unique index allow one working key per hold and per booking.
  From a browser, an idempotency key needs at least 22 random characters, because it opens the
  retry.
- **Expiry:** a booking's key works until 30 days after its trip ends, checked each time it's
  used. A hold's key works while its row does.
- **Revocation:** a key stops when the booking is claimed, when a signed-in traveller confirms
  the hold, or when the office calls `bookings.revokeGuestKey`. A stopped key is never issued again.

## Online owners and claims

`tms_bookings.owner_customer_id` is who may see and pay a booking online. `customer_id` stays the
CRM customer, which core matches by email.

- Booking signed in (the traveller's token from the browser or the company's server) makes the
  traveller its owner.
- `/me` lists channel bookings the traveller owns, and office bookings whose CRM customer is the
  traveller, as before. A channel booking that only matches the account's email doesn't show.
- **Claim:** the traveller signs in through core, then `POST /me/bookings/claim` with the guest key
  in `X-Booking-Key`. TMS checks the key, the organisation and that the booking is on the channel
  of the portal they signed in to. The booking becomes theirs and the key stops. A booking someone
  else owns answers 409. Core's customer records don't change.

## Office recovery

Staff with `tms.booking.manage` can see guest access on the booking panel and revoke it after
confirmation. Opening **Recover online booking access** leaves the original key active. After
revocation, that browser can no longer use its guest key. Staff verify the traveller and the
original booking through their office procedure, select the verified customer with Core's
`contacts.view` permission, and confirm the customer has an account on the booking's portal.
Record the internal verification case reference without personal information.

Share the code privately. The traveller signs in to the verified account on the same website and
enters it under **My bookings → Recover a booking with an office code**. The code is single-use,
expires in 30 minutes, and is bound to that booking, customer and portal. Reissuing for the same
verified account stops the previous code. To correct an unused code for a different account, revoke
the previous code and verify the traveller again. Existing online ownership stays with its owner.

Core audits revocation, code issuance and recovery against the booking. A rejected redemption of a
well-formed office code is audited against the signed-in caller's channel, with no booking reference
or code. Recovery preserves travellers, money and the CRM customer.

## Compatibility

- **Company servers (secret key):** no change. They can still pass the traveller's token to book
  for them; the booking is then theirs online.
- **Browsers and apps (publishable key)** that read, pay or confirm by id now keep the
  `accessKey` and send it as `X-Booking-Key`, or sign the traveller in. `/bookings/find`, changing
  and cancelling now come from the company's server.
- **Idempotency keys** from a browser or app need at least 22 characters.
- **`/me`:** guest bookings no longer appear by email; travellers claim them. Office bookings
  appear as before.
- **Existing rows:** the integration adds the table and the column and leaves every booking without
  an online owner. Old channel bookings made signed in leave `/me` until claimed, and they have no
  guest key. Before upgrading, count its channel bookings that have portal travellers
  (read-only, with the owner's approval). If there are any, the office will need to hand those
  travellers a way back in.
