# TMS architecture

TMS sells and runs tours: tour products, their itineraries, dated departures
with seats, bookings and passengers, the guides, vehicles and suppliers a
departure needs, and what it cost. It follows the "erxes TMS — Architecture
Standard" (v2.0), moved onto the new core. This page records where it differs
and the rules the code enforces.

## What changed from the standard

| Standard                                      | Here, and why                                                                                                                                                                                                                                                                                               |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tenantId` on every record                    | `org_id` with forced row-level security. Queries carry no org filter; `pnpm check:rls` guards it.                                                                                                                                                                                                           |
| Customer/Contact from CRM                     | Every booker and passenger is a core customer: bookings and passengers store the core `customer_id`, and `tms_customers` keeps the traveller's profile. See Customers below.                                                                                                                                |
| User, staff, guides from Core/HR              | Members sign in through core; a guide or driver may be a core team member (`resources.user_id`). Permissions are core roles over the `tms.*` actions in the manifest. Its "Tours staff" set goes to members by default and "Tours manager" holds every action; owners and admins hold every action already. |
| Payment plugin                                | Core invoices (`payments:write`). TMS stores which invoice is for which booking (`tms_payments`); core's `core.payment.*` events keep the booking's paid and refunded totals current. Refunds go through core.                                                                                              |
| Versioned events with an outbox               | `core_publish_event()` in the same transaction as the change: core's event stream is the outbox. Its envelope gives id, type, org, time, actor and entity; booking events name the customer, so they reach the customer's timeline, automations and webhooks.                                               |
| Audit log                                     | `core_record_audit()` for cancellations, approvals, readiness and settings.                                                                                                                                                                                                                                 |
| REST `/tms/v1/...`                            | oRPC procedures at `/api/rpc/<group>/<name>`, typed end to end, with `api/openapi.json` as the contract. Members call them with a core session token. A channel's apps and server call `/portal/v1` with its portal token; `api/openapi.v1.json` is its contract.                                           |
| Decimal money                                 | Integers in the currency's smallest unit, as core does. A tour sells in one currency; cost lines keep their own currency and the exchange rate used.                                                                                                                                                        |
| Itinerary and ItineraryVersion                | One table, one row per version. A published version never changes; a departure keeps the version it runs.                                                                                                                                                                                                   |
| Departure status `Scheduled`, `Full`          | `draft` serves as scheduled; full is computed (`soldOut`), never stored.                                                                                                                                                                                                                                    |
| Booking status `Draft`, `Partially Confirmed` | Not used. A booking is `pending` (no seats kept) or `on_hold` (a hold keeps its seats) until confirmed.                                                                                                                                                                                                     |
| Hold expiry worker                            | None needed: a hold keeps seats only while `expires_at` is ahead, so a lapsed hold frees its seats the moment it lapses.                                                                                                                                                                                    |

## Customers

Core owns people. A booker or passenger comes from core by id, or through
`customers.findOrCreate` by phone or email, so the same phone links the
customer core already has. A traveller with only a name is matched by passport
number in TMS, or else created in core. Without a named booker, the first
passenger books. A passenger with the booker's name is the booker, so one
person is one customer.

`tms_customers` is TMS's profile of a core customer, keyed by `(org_id,
customer_id)`. It copies the name, phone and email for lists and search, and
holds what only TMS knows: passport, nationality, birth date, emergency contact
and diet, saved once and reused on the next trip. `core.customer.updated`
refreshes the copy; `core.customer.merged` moves bookings, passengers and the
passport to the kept customer. `core.customer.deleted` keeps the bookings and
passengers: they lose the customer, keep what TMS showed for them as typed
values, and the link job leaves them. Names, phones and emails are edited in core.

The hourly `core.link` job gives bookings and passengers typed before this
their core customer, a batch at a time. Until then they show the name as typed.
Their typed columns stay in the tables, unread once linked.

## In core's side panel

Bookings, departures, tours, suppliers, resources and channels open in core's
side panel (`recordTypes` in `ui/src/config.tsx`). Each has a title, a "more"
menu, a Detail tab, its own tabs, a New form and a full page at
`/tms/<list>/<id>`. A menu action such as Cancel opens its form on the Detail
tab, and Save or Cancel goes back to the tab it came from. Deleting a draft
departure takes it out of the panel. Each record's events carry `entity_type` `tms.<record>` and a summary, so
core's Activity tab shows them. A booking's events also go to its customer's
timeline, and a supplier's events to its company's timeline.

Each record type also has core's Fields tab. Owners add the fields in
core's Settings › Data model; TMS keeps each record's values in
`tms_properties` after core's `dataValues.check` accepts them.

On core's customers and companies, TMS adds a "Travel details" section for
members with `tms.passenger.personal`, a Bookings tab (as booker or passenger)
and a Supplier tab.

A record's Detail fields save as soon as you change one, like core's own
panels. A form stays only where fields must be saved together, such as a
departure's schedule. Settings is one page with a Save bar, linked from core's
settings sidebar under Tours. Core's home dashboard can show a "Next
departures" tile.

## Lists

The six lists use core's view bar, filter and display menu. Core keeps saved
views under `tms:<record>`. A list's `filter` is core's condition group as
JSON. `compileFilter` from `@erxes/plugin-sdk/filter` turns it into
parameterised SQL over the list's allow-list (`*_FILTER`); any other path or
operator is refused with `INVALID_FILTER`. Bookings filter by customer and
suppliers by company. A column header sorts by the keys in `*_SORTABLE`, kept
in the address. Lists page by cursor. Departures list upcoming first.

Tours, departures and bookings tick rows for core's command bar: export the
ticked rows to CSV, archive tours (one `tours.setStatus` each, since each
archives a core product), close or cancel departures (`departures.closeMany`,
`departures.cancelMany`) and cancel bookings (`bookings.cancelMany`). A bulk
change runs in one transaction, so it lands whole or not at all.

## Sidebar

Overview, then Sales (bookings, channels), Products (tours, departures,
calendar), Operations (resources, suppliers) and Reports, each page shown to
members who may see it (`ui/src/lib/nav.ts`). The channel switcher on top sets
`?channel=`, kept as you move between pages: a view filter, not a partition.
Tours list those published on the channel, bookings those sold through it and
the sales-by-channel report only that channel (`channelId` on `tours.list`,
`bookings.list` and `reports.channelSales`). Other pages ignore it.

## Team members

Who created a record, who a task is assigned to and who marked a departure
ready are core member ids, picked and shown with core's member picker. A
guide, driver or staff resource may link one member (`resources.user_id`,
one resource per member). A freelancer stays a named resource. A booking's
"Agent" is the outside agency person's name; the member who sold it is
`created_by`.

## Products

Each tour is one core product of kind `service` (`tms_tours.product_id`).
TMS creates it with the tour and writes name, code, description and currency
through to core before it saves. Archiving a tour archives the product.
`core.product.updated` copies a name, code or description changed in core,
unless the code is another tour's. An invoice for a booking has one line for
the tour's product. Prices stay in TMS. The `core.link` job gives older tours
a product.

Settings › Payments picks which of core's payment accounts (gateways) and which eBarimt config
the bookings use: the Tours default, and a sales channel's own, field by field (none: the Tours
default; none there: core's defaults). An invoice goes through the account the traveller or
member picked among them, else the first. TMS stores only core's ids and passes over ones core
no longer has.

The same page keeps the bank account travellers may transfer to (bank code from core's
`MONGOLIAN_BANKS`, account number, recipient), the Tours default and a channel's own. It is
offered only while switched on with every field filled. A booking paid by transfer stays unpaid:
the portal answers with the account, the amount and the booking number as the reference, and
cancels the booking's open online invoices. When the money arrives, a member with
`tms.payment.record` records it on the booking (`payments.record`): core keeps it as a paid
invoice (`method: transfer`), so the totals, the receipt and `tms.booking.paid` follow.

Core issues the eBarimt tax receipt for a paid invoice when the organisation
has eBarimt on for TMS, from that line and the invoice's `taxBuyer`. A payment
request names the buyer: a person by default, a person by their 8-digit
eBarimt number, or a company by its registration number; or asks for no
receipt (`taxReceipt: false`). A booking's customer
is always a person, so TMS sends no company unless the member types one.
`receipts.list` shows the booking's receipts and `receipts.setBuyer` changes
who a paid payment's receipt is for, returns it, or issues it again. Refunds through core return or replace
the receipt. `receipts.print` gets an issued receipt still in force as a page in
the organisation's print template, and `receipts.email` has core email it.

### Translations

A tour is written in one language. Settings › General lists the other languages it is
translated into (`tms_settings.languages`). `tms_translations` keeps one row per tour or
itinerary day and language, with the same text columns as the row it translates; an empty
column falls back to the original. The tour's Translations tab edits them (`translations.list`,
`save`, `remove`), and the portal's tour routes take `language`. A new draft or a duplicated
tour copies its days' translations with the days, and saving a draft keeps a day's id, so its
translations stay; a day removed from a draft takes its translations with it.

## Suppliers

Each supplier is a core company (`tms_suppliers.company_id`, one supplier per
company). TMS copies its name, phone and email and keeps its own terms,
rating, status and services. Names, phones and emails are edited in core.
`core.company.updated` refreshes the copy; `core.company.merged` moves the
suppliers to the kept company and folds them into the oldest.
`core.company.deleted` keeps the supplier with its own details and no company.
The `core.link` job gives older suppliers a company.

## Seats

Seats are never stored as counters. A departure's taken seats are the
passengers of its confirmed, in-progress, completed and no-show bookings plus
its live holds. Every change that adds seats locks the departure row
(`SELECT … FOR UPDATE`), counts, and only then writes, so two bookings can't
both take the last seat. Two departures are locked in id order.
The database checks the same rule again at commit (`drizzle/0013_seat_rules.sql`): a
constraint trigger counts the departure's seats under its lock and refuses a hold,
passenger, confirmation or smaller capacity that would oversell it. CHECK constraints keep
seats, capacity and money from going negative.

- A hold (`tms_holds`) keeps seats for a while. Only TMS makes, confirms and
  releases holds. Another plugin's cart can hold seats and then pass `holdId`
  when it books; the booking takes the hold over.
- Confirming a booking with a live hold converts the hold. Without one it is a
  new sale: the departure must still be open and before its cutoff.
- A retried request with the same `idempotencyKey` returns the first hold or
  booking.

### Waitlist

A full departure takes a waitlist (`tms_waitlist`): a customer, seats, an optional
channel and a note, in line by when they joined. Joining is refused while the seats
still fit, and on a departure off sale for another reason. An entry on a channel may
wait when only that channel's allocation is used up; its offer must fit both.

Every event that frees seats (`tms.booking.cancelled`, `.moved`, `.passenger_removed`,
`tms.hold.released`, `tms.departure.capacity_changed`, `.updated`) queues a
`waitlist.offer` job for its departure when someone waits, and the job also runs
every ten minutes to catch holds that lapsed on their own. Under the departure lock it
marks lapsed offers `expired`, then, with Settings › Waitlist's automatic offers on,
gives each waiting entry whose seats fit, in order, a hold for the offer window
(24 hours by default) and publishes `tms.waitlist.offered`, which tells the traveller
with a link to the portal. A booking that takes the hold turns the entry `converted`.
Staff can offer, book and remove from the departure's Waitlist tab with
`tms.booking.manage`.

## Prices

A rule prices one passenger type for a tour, or for one departure. The
departure's own rule wins, then a seasonal (dated) one, then the highest
group minimum the group reaches. A passenger asking for a single room pays the
rule's supplement; the room asked for (`room_type`: single, twin, double, triple
or shared) replaced the old `single_room` flag, which is left unread in the table.
The quote is kept on the booking. Before confirmation, passenger changes price
the booking again; a confirmed booking keeps its price. A discount needs
`tms.booking.price_override`; agent commission is a percent of the total.

Add-ons (`tms_addons`) are a tour's extras: an optional excursion on an
itinerary day, a transfer, a rental. Each is priced per passenger or per
booking in the tour's currency, with an optional most-per-booking. A booking's
add-ons (`tms_booking_addons`) keep the name and price sold at, and a
per-passenger one names its passenger. They are lines of the booking's price
(with `addonId`), priced again from those rows on every change, even after
confirmation, while the tour's own lines stay as they were quoted. So the total,
the agent's commission (a percent of the whole total, add-ons included), the
unpaid schedule and the refund all follow them. An add-on has no core product
of its own: invoice and receipt lines name it but carry the tour's product, so
eBarimt taxes it like the tour, and a part payment is split over the tour and
its add-ons in proportion. An add-on a booking took can only be switched off,
not removed. All channels sell all of a tour's add-ons. The manifest shows
each passenger's add-ons, with counts per departure; supplier cost for an
excursion is a departure cost line as before.

Cancelling works out the refund share from the booking's copy of the
cancellation policy: the first tier whose `daysBefore` the cancellation
reaches. The share is kept on the booking (`refund_percent`). When the
operator cancels a departure, or starts it with bookings still unconfirmed,
the share is 100.

Payment terms say what a booking pays when: a deposit (a percent of the
total, or an amount a passenger), how many installments, and the balance due
some days before the start. The channel's terms win, then the tour's, then
Settings. A new booking gets its schedule (`tms_payment_dues`): the deposit on
the day of booking, the installments evenly between, then the balance; booked
inside the balance window, all of it is due at once. Paid state is never
stored: the booking's paid amount, less refunds, covers the rows oldest due
first. When the total changes (passengers, a discount, another departure) the
rows not yet paid are planned again from the terms; fully paid rows stay.
`tms.payment.manage` may edit a schedule whose amounts add up to the total,
due by the departure. "Deposit before confirming" asks for what falls due on
the day of booking. An hourly `booking.cancel-overdue` job cancels bookings
unpaid that many days past a due date, when Settings turns it on.

Days are counted in the organisation's time zone (`tms_settings.timezone`,
`UTC` until set): refund tiers, channel cutoffs and the window a resource is
assigned for.

## Sales channels

A channel (`tms_channels`) is an agent, website or API partner that sells
tours. It sells only what is listed for it (`tms_channel_listings`): a tour,
or one departure, whose own listing replaces the tour's. A listing can set an
allocation (the most seats the channel may hold and sell on a departure), a
cutoff in days before the start, a commission and the channel's own product
id. An allocation is a cap, not a reserve: the office can still sell those
seats. A price rule may belong to one channel; it wins over the general rule.
A booking records its channel, and the channel's commission is on its price.

`tms.channel.manage` edits channels and what their portals may do;
`tms.channel.publish` decides what a channel sells. A switched-off channel
sells nothing and its portal's calls stop.

A channel runs on a portal in core (scope `portals:write`) only when a member
picks one, on the new channel or later in Settings › Website API: a portal made in
Settings › Portals that has no channel (`portals.attach`), or a new one with a
name and web addresses (`portals.save`). TMS keeps core's id in `portal_id`
and never makes, renames or re-addresses a portal on its own: the portal's name
and web addresses are edited in Settings › Portals. A portal takes one channel.
Travellers sign in to that portal, so a traveller account belongs to one
channel. The customer API maps the token's portal to its channel and shows
only that channel's bookings. Channels are never deleted, so their portals stay.

## Public API

`/portal/v1` is REST for a channel's web and mobile apps (publishable key) and
its server (secret key): tours, departures, availability, quotes, capacity holds
and bookings, and the signed-in traveller's own under `/me`. TMS issues no keys:
the channel gets a portal key for its portal in core (Settings › API keys ›
Portal keys), trades it at core for a 15-minute portal token and sends it as
`X-Portal-Token`; `verifyPortalRequest` gives its organisation and portal, checks
the traveller and the browser's address and names the visitor to limit, and the
portal's channel answers. `/public/v1` and `/customer` are the old addresses,
kept while sites move. `docs/public-api.md` is the guide for
callers; the manifest's `api.docs` lists the document (audience `portal`), so
core's API reference shows it.

- What a channel's portal may do is set in Settings › Website API (`portal_scopes`:
  `catalog:read`, `bookings:read`, `bookings:write`, `bookings:confirm`;
  `catalog:read` alone until changed), audited when changed. Revoking the key
  in core stops its tokens within 15 minutes; switching the channel off stops
  them at once.
- A channel sees its published listings, and only the holds and bookings it
  made: another channel's are a 404. Availability is the smaller of the seats
  left and the allocation left.
- An `idempotencyKey` is unique per channel. Confirming or cancelling twice
  returns the same booking.
- Events and audit rows of a channel's work have no actor; the payload names
  the channel.

## Operations

Confirmed is not ready. A departure is marked ready by operations once every
required checklist task is done and its vehicles together seat the confirmed
passengers (a departure with no vehicle, such as a trek, needs none); warnings
(no guide, under the minimum group) show but don't block. Starting needs the
sign-off and checks the blockers again, so a task or passenger added since
stops it; it cancels bookings still unconfirmed and moves confirmed ones to in
progress.
Check-in and no-show are per passenger and open once the departure has
started; a booking whose every passenger missed it is a no-show. Adding the
readiness checklist from Settings again adds only the tasks the departure lacks.

A resource can't be in two overlapping windows: assigning locks the resource
row and refuses an overlap with `RESOURCE_CONFLICT`, and the
`tms_assignments_no_overlap` exclusion constraint refuses any other write. Moving a departure's
start moves its assignments by the same days, and one that ran to its last day
follows a new last day; the move is refused when a guide or vehicle is busy
then. A cancelled departure keeps its assignments as history but frees the
resources (`freed_at`). A lapsed hold is marked released at the next change to
its departure; its booking goes back to `pending` and `tms.hold.released`
says so.

### Rooming

A departure's rooming list (`tms_rooms`, `tms_room_occupants`) says who sleeps
where. Passengers ask for a room type and may name a roommate from their own
booking. "Room the rest" rooms only the travellers in no room yet: roommates
together, a booking's own passengers by type, solo `shared` and odd `twin`
travellers paired across bookings in booking order, an odd one left as an
unplanned single (a solo joins one of those first). It never touches rooms
already on the list, so staff edits (moving people, renaming, adding or
removing rooms) survive; cancelled or removed passengers drop out of their
rooms when the list is next read or roomed. There is no gender on passengers,
so shared rooms don't match genders. When itinerary days name an
accommodation or a supplier, the list shows once per place with its nights;
the CSV and print carry the same rows, and documents follow the manifest's
`tms.passenger.personal`. Reading it needs the booking view; editing it,
`tms.operation.manage`. The departure panel counts rooms needed by type, from
the saved list or, before one, from the preferences.

## Costing

Cost lines are planned per departure, from an approved supplier's service or
by hand. Actuals are recorded once the departure has started, then approved,
after which the line is final. A departure's cost is each line's actual where
recorded and its plan otherwise; margin is revenue less commission and cost.
Reports are operational. The ledger belongs to accounting.

A supplier's contract, payment terms and service rates show and change only
with `tms.supplier.contract`; a resource's day rate only with
`tms.cost.view`.

## Notifications

Settings › Notifications lists what the team can hear about: new, confirmed,
cancelled, paid and moved bookings; departures almost full, sold out,
rescheduled or cancelled; tasks given, people put on a departure, costs to
approve. Each is on or off and goes to picked members, roles and, where it
fits, the person responsible (who made the booking, the departure's guides
and drivers, the assignee). A notice not saved there keeps its default.

The event queues a `notify` job in the same transaction. The job reads the
rule, finds active members through core and sends core's notification, keyed
so a retry sends once. A failed send retries the job and never undoes the
change. Core's own settings let each member also get them by email.

The booking's customer hears when it is confirmed, cancelled (also when its
departure is), paid in full or moved, a waiting traveller when seats are offered, and every customer still travelling
hears when a departure gets new dates. Each of these rows also says whether the
traveller is told and how: always their inbox, and email or SMS if picked. The
same job sends them through core's customer notifications, keyed per event.

Reminders run from an hourly `remind` job and go out between 9:00 and 20:00 in
the organisation's time zone. Each row sets how many days ahead it fires: before
each payment of a confirmed booking falls due, and once more when it is late
(the seller and the traveller); before the departure, for one about to start (its guides and drivers, and its
confirmed travellers), and a departure below its minimum (managers). Each fires once
per payment, booking or departure, kept in `tms_reminders_sent`, and again only if its
dates change.

## MTO

Tour operators and agents that belong to MTO, the Mongolian tourism
association, send it how many tourists they served. MTO staff make a
connection code for the member company; the member pastes it into Settings ›
Integrations › MTO (`tms.settings.manage`). The protocol is MTO's
`docs/network.md`; `api/src/modules/mto/protocol.ts` keeps a copy of its
schemas, so change the three copies (MTO, PMS, TMS) together.

The code is `mto1_<base64url JSON {u, o, c}>.<secret>`. Core's vault seals it
(the `secrets:write` scope, which the owner approves when the plugin updates);
`tms_mto_link` keeps its vault id, the member's name as MTO knows it, and the
last send. TMS calls `<u>/network/v1/...` with the whole code as the bearer
token: `connect` when the code is saved, `stats` at once and every hour
(`mto.push`, at :29) when the counts changed since the last send, `status`
when they did not, `disconnect` on Remove. `MTO_URLS` lists the MTO addresses
TMS may call (https, comma separated); unset, any outside production and none
in production. A code for any other address is refused with
`UNTRUSTED_NETWORK` before a call.

When MTO makes a member company's workspace on erxes.io, it links it itself:
`POST /api/mto-in/v1/provision {orgId, code, member: {name}}`, with no member
session. TMS refuses an unlisted MTO (`403 UNTRUSTED_MTO`, before a call), asks
MTO's `status` for the code and accepts only when its `expectedOrgId` is
`orgId` (`401 INVALID_CODE`, `403 WRONG_ORGANIZATION`), and refuses an
organisation linked with another code (`409 ALREADY_LINKED`; the same code
again is accepted). It then connects as pasting the code does, with
`connectedBy` `mto:provision`, and answers `202 {accepted: true}`. Until TMS is
installed and `secrets:write` granted it answers `409 NOT_READY`, and MTO
retries; `502 MTO_UNREACHABLE` when MTO does not answer.

Each send holds the last 13 months, this one included, in the organisation's
time zone, a month with no tourists as an empty list so MTO clears it. A
passenger counts once, in the month their departure starts, when their
booking is confirmed, in progress or completed, under the nationality the
passenger list shows. Two letters are taken as the country code
(`{ code: "MN", name: "MN" }`), other text as the name with no code, and no
nationality as `Unknown`. A refused or failed send is kept as the link's last
error and puts the tile in attention; the next run tries again.

The member company fills its MTO membership registration in TMS, never on
MTO's website. The sidebar's last item, MTO (`/tms/mto`), needs
`tms.mto.register` (group MTO, its own permission set; the manager set leaves
it out). `mto.formSession` sends `form-session` with the saved code and shows
the answered `url`, MTO's website form signed in as the company's applicant,
in a frame sandboxed without `allow-same-origin` (the lint rule refuses it
beside `allow-scripts`). The form page so runs in an opaque origin: it keeps
the token in memory, uses no cookies or storage, and its calls arrive with
`Origin: null`, so they need CORS that allows any origin. The address works for `expiresIn` seconds (two hours);
the page asks for a new one five minutes before that, or on Reload. Only an
https address, or http on localhost, is accepted. MTO's refusals keep their
codes: `NOT_CONNECTED` (also when TMS has no link), `NO_REGISTRATION`,
`WEBSITE_NOT_SET`, `INVALID_CODE`, and `MTO_UNREACHABLE`.

## Out of scope

TMS doesn't use the PMS or sales plugins. Accommodation is a supplier
service, costed per departure, and itinerary days describe it as text. TMS
does no room inventory and no reservations. Bookings are TMS's own, with no
deals or pipelines. TMS pushes nothing to an OTA: a channel reads the catalog
and books through the public API, or follows the `tms.*` events.

## Not built yet

- Guide language and qualification checks, accounting export.
