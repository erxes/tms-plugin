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

A booking's customer is always a core customer: they buy. A passenger may be
traveller-only (`traveller_only`): a name and details on the booking's row, no
core customer found or made. In New booking the contact is passenger 1 unless unticked, and
the others are traveller-only unless unticked; a booking from an
accepted quotation makes every traveller one except the customer's own row. Without a
contact, the first passenger who is a customer books; a booking with none is
refused. Traveller-only passengers are listed, checked in, marked no-show,
moved and cancelled like any passenger, and the link job leaves them. A sales
channel can't mark one, but TMS does for it: from a channel, only the booker (or,
with no contact, the first passenger) and passengers with an email or phone of
their own become customers. A companion known only by name, or by name and
passport, or typed with the booker's email or phone, travels on the booking only,
so a website never makes a duplicate customer from a name. A
traveller-only passenger's name changes on the booking; a customer's in contacts.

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

## Record pages and panels

Saved tours open at `/tms/tours/<id>`. The row menu also opens the tour builder
directly. Creating a tour opens its builder. Both views keep the selected channel.

Bookings, departures, suppliers, resources and channels open in core's
side panel (`recordTypes` in `ui/src/config.tsx`). Each has a title, a "more"
menu, a Detail tab, its own tabs, a New form and a full page at
`/tms/<list>/<id>`. A menu action such as Cancel opens its form on the Detail
tab, and Save or Cancel goes back to the tab it came from. Deleting a draft
departure takes it out of the panel. Each record's events carry `entity_type` `tms.<record>` and a summary, so
core's Activity tab shows them. A booking's events also go to its customer's
timeline, and a supplier's events to its company's timeline.

For automations, each event names its record (`record`: "Tour booking") and each TMS id it
carries names its record type (`recordType`: `booking`). Core's builder lists those records
from `GET /api/automations/records/<type>` (`api/src/automations.ts`) with the member's
session token: the newest 500, under row-level security and the type's view permission. A
listing event's `externalProductId` is the channel's own product id, not a TMS record, so
it has no type, and core still warns about it.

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

Record lists use core's view bar, filter and display menu. Core keeps saved
views under `tms:<record>`. A list's `filter` is core's condition group as
JSON. `compileFilter` from `@erxes/plugin-sdk/filter` turns it into
parameterised SQL over the list's allow-list (`*_FILTER`); any other path or
operator is refused with `INVALID_FILTER`. Bookings filter by customer and
suppliers by company. A column header sorts by the keys in `*_SORTABLE`, kept
in the address. Lists page by cursor. Departures list upcoming first.

Only tables with bulk actions let members select rows. Tours, departures and bookings
use core's command bar to export the ticked rows to CSV, archive tours (one `tours.setStatus` each, since each
archives a core product), close or cancel departures (`departures.closeMany`,
`departures.cancelMany`) and cancel bookings (`bookings.cancelMany`). A bulk
change runs in one transaction, so it lands whole or not at all.

## Sidebar

Overview, then Products (tours, departures), Sales (enquiries,
quotations, bookings, waitlist, seat holds), Operations (departure operations, resources, suppliers) and Finance
and distribution (payments, channels, reports), each page shown to members who may see it
(`ui/src/lib/nav.ts`). The sidebar keeps `?channel=` across pages and Settings.
The channel filter follows enquiries to quotations and bookings to payments. Seat holds
and waitlist entries use their own channel, even when several channels sell the departure.
Departures offers Table and Calendar in the same display menu. Both use the selected channel,
search and saved filters. In Calendar, the filter bar shows the month and counts matching
starts in that month. The grid groups starts by local day and hour. Shift + scroll
moves between days with the hours pinned. A separate row shows departures without a time.
The date picker marks matching starts. The calendar marks a departure as past at
its return time in the operator's time zone, or after its last day if there is
no return time. The recorded status stays in the details.
Overview counts that channel's published tours, bookings, holds and enquiries. Departures,
calendar and operations include its listed departures and those with bookings or live holds.
A departure listing overrides the tour listing. Free seats must fit both shared capacity
and the channel allocation. Readiness and incidents concern the whole departure.
One channel shows its revenue and commission. Only All channels shows margin, since costs
belong to the departure. General settings apply to the organisation. Payments can override
the default per channel. Sales and deposits edits the selected channel's terms. All channels
edits the shared sales rules. Website and Website API require a selected channel.

Library add-ons, destinations, tour categories and promo codes can belong to one channel.
A null channel shares the record with every channel. A channel's lists and pickers show both.
The tour keeps its own copies of add-ons and its own place names. A booking can only use
a shared code or one for its channel, including when staff change the code later.

Quotations, like other rows that belong to a record, have a plain list
(`PlainListPage`): every organisation's rows by status and search, each opening
the record it belongs to (`quotations.listAll`, without superseded versions unless
asked; `waitlist.listAll`; `holds.listAll`, live holds unless asked, with the booking, waitlist
offer or channel keeping them; `payments.listAll`, each invoice with its paid and refunded amounts
and how its latest refund went). Records of their own use `ListPage`, with core's views and filters.

The overview's "Needs attention" counts what to act on now, each row opening the list behind
it: bookings with an overdue payment (`subject.overdue` filter), pending cancellation requests
(`subject.cancellationRequested`), quoted enquiries, and the next 30 days' departures sold out or
with 3 seats or fewer (`reports.attention`), blocked, short of a resource or behind on supplier
follow-ups (the operations dashboard's summary). A member who may not view bookings or
enquiries gets null for those figures and no row.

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

Every payment, online or recorded, publishes `tms.booking.payment_received` and every refund
`tms.booking.refunded`, each with its amount, so the booking's activity shows what came in and
went back; `tms.booking.paid` follows once it is paid in full.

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

The builder edits bilingual tour content through `tourContent.listTranslations`,
`tourContent.saveTranslation` and `tourContent.removeTranslation`. The last operation
removes only the selected language from the tour's editable builder content. Published
tour revisions and itinerary days retain their translations. The upstream
`translations.remove` contract still removes the tour and day rows for that language
from `tms_translations`. Deploy the updated builder together with this API. An older
RC2.8 builder calls the upstream route when removing a translation.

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
passengers who take a seat (`takes_seat`) of its confirmed, in-progress, completed and
no-show bookings plus its live holds. Every change that adds seats locks the departure row
(`SELECT … FOR UPDATE`), counts, and only then writes, so two bookings can't
both take the last seat. Two departures are locked in id order.
The database checks the same rule again at commit (`drizzle/0013_seat_rules.sql`): a
constraint trigger counts the departure's seats under its lock and refuses a hold,
passenger, confirmation or smaller capacity that would oversell it. CHECK constraints keep
seats, capacity and money from going negative.

- Whether a passenger takes a seat is fixed when they are added. An infant takes one while
  the organisation's `infants_take_seats` is on (the default); off, infants travel on a lap:
  counted as passengers, listed, checked in and priced by their fare, but no seat. Changing
  the setting changes no existing passenger, so no sold seat is freed or taken. Changing a
  passenger's type sets it again under today's setting. A booking keeps at least one passenger
  who takes a seat. `drizzle/0025_passenger_seats.sql` makes the commit-time check count the
  same; holds, confirmations, moves, reinstatements and channel allocations count seats, not
  passengers.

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
wait when only that channel's allocation is used up; its offer must fit both. The office picks
the channel when it adds someone: only a website's channel has a page where the traveller takes
the offer, so without one the message has no link and the office books it.

Every event that frees seats (`tms.booking.cancelled`, `.moved`, `.passenger_removed`,
`tms.hold.released`, `tms.departure.capacity_changed`, `.updated`) queues a
`waitlist.offer` job for its departure when someone waits, and the job also runs
every ten minutes to catch holds that lapsed on their own. Under the departure lock it
marks lapsed offers `expired`, then, with Settings › Waitlist's automatic offers on,
gives each waiting entry whose seats fit, in order, a hold for the offer window
(24 hours by default) and publishes `tms.waitlist.offered`, which tells the traveller
with a link to the portal. A booking that takes the hold turns the entry `converted`.
Staff can offer, book and remove from the departure's Waitlist tab with
`tms.booking.manage`. The Waitlist page (`waitlist.listAll`, `tms.booking.view`) lists every
departure's entries still in line, by status and searched by traveller, departure or tour; joining
keeps the traveller's name and contact in `tms_customers` for that search.

## Tours

A tour is scheduled (dated departures with seats) or runs on request (no departure needed). Its
market is inbound, outbound or domestic. Publishing needs a description, a market, a published
itinerary covering every day and the price its pricing mode needs; `tours.publishCheck` lists
them. A published tour keeps them: an edit or a price change that loses one is refused. It
can't be unpublished while a departure is open, closed or running, nor archived while any
departure is unfinished. A published itinerary never changes; database triggers refuse it
(`drizzle/0020_itinerary_published_guard.sql`). The free-text `tour_type` is retired: the link
job moves values naming a scheduling or market exactly and leaves the rest in the column.

Members with `tms.tour.manage` can save a complete day plan under Settings → Itinerary builder.
Templates created under All channels are shared. A channel also shows its own templates.
When `tours.create` receives an `itineraryTemplateId`, it checks the length and copies the days,
cover, notes and photo references into the tour's first editable itinerary. Changing or deleting
the template leaves existing tours intact. In Tour builder, members can also preview a template
and replace the days in the editor. Saving commits the copy with the usual revision checks.
The tour keeps its length and language. The usual itinerary publishing rules still apply.

## Tour content and pictures

A tour's own text is in its `content_language` (`mn` or `en`). New tours use the selected
template's language or default to the organisation's language. The content includes a name,
a short summary, a description,
highlights, included, excluded, important information, terms, an SEO title (70) and description
(160), and its places as an ordered `destinations` list. `destination` keeps them joined for lists,
filters and the v1 API; a client that sends only `destination` gets the list split from it, and
the link job splits it for tours from before the list.

Destinations and tour categories are also the organisation's own records (`tms_destinations`,
`tms_tour_categories`, under Tour settings), each with a picture, a description and an on/off
switch. Tours, published revisions, enquiries and the APIs keep the names themselves; a record
ties to tours by name, ignoring case. Saving a tour adds any name the lists lack. Renaming a
record renames it in every tour at once; a published tour's public words keep the old name until
it is published again. A record is deleted only while no tour uses it. The portal's destination
facets show a record's own picture (`/public/images/destinations/{org}/{destination}/{file}`) and
description, else the newest tour's cover.

- A translation (`tms_tour_translations`) holds the other language, field by field. A null field
  is not translated: readers get the tour's own text for it, and are told which (`fallback`). An
  empty field is saved as null. A tour's own text is never a translation, and its language changes
  only while no translation is in the new one, so nothing is replaced by accident.
- Pictures are files in core's file storage, by id: members upload them with erxes-ui's upload
  (core checks size and type), then TMS asks core (`files:read`) that the file is this
  organisation's, fully stored and an image before keeping it. A tour has a cover and a gallery in
  order (`tms_tour_media`); each day of an itinerary version has its own pictures in order
  (`tms_itinerary_day_media`, by day number, so saving a draft's days keeps them). Each picture has
  alt text and a caption in Mongolian and English, falling back to the tour's language like its
  text, and may be marked decoration. Publishing needs alt text in the tour's language on every
  picture that is not decoration, the tour's own and its latest published itinerary's.
- A published itinerary version's pictures never change (a trigger refuses it, as for its days);
  a new draft copies them. Taking a picture off says whether a tour, a day, a published
  revision or the tour's core product still shows the file; only when nothing does, the
  member's UI deletes it in core. When core can't say about the product, the file is kept.
- The tour's pictures are its own: a core product's photos become the tour's only when a member
  adds them (`media.importProductPhotos`), in the product's order, and stay the product's.
- Members see pictures through core's session-checked address (`/core/v1/files/<id>/download`).
  The portal API shows a tour's `images` and `pictures` (address, alt text and caption in the
  language asked) from its latest published revision only, never a draft's or a private trip's.
  A tour whose latest revision has no pictures (or that has none yet) shows its core product's
  photos as upstream did, without words; its own take over once published. Each address is upstream's `/public/images/{org}/{tour}/{file}`,
  which redirects to core's short-lived link for the file only while the tour is a published
  product and the file is in that revision, or, for a tour without, among its product's photos. TMS reuses a link for a minute, and the redirect may
  be cached for a minute, so a picture taken off or a tour taken off sale can still open for
  about a minute; a link already given out works until core's link expires (5 minutes by
  default).

## Tour revisions

The public reads a tour's latest published revision (`tms_tour_revisions`), never staff's
working copy. A revision keeps the public-facing content as it was published: the words, places,
category, difficulty, language, translations and pictures, and the itinerary version it shows.
A trigger refuses changing or deleting one, so every earlier version stays for reference.

- Staff edit the tour itself, its translations and pictures, and itinerary versions as before.
  Saving changes nothing public. `tours.revisionState` says which fields differ from the published
  revision; the builder previews the draft or any published version, in either language.
- Publishing the tour, or publishing its changes (`tours.publishChanges`, the publish right),
  checks what publishing needs and adds the next revision in the same transaction; the public
  reads it from then on. It is a `tms.tour.published` event with its version, and an audit entry.
- Publishing a new itinerary version shows publicly only with the next revision.
- A tour published before revisions has none until its first change: the change first keeps what
  the public read as revision 1, and the link job does it for the rest, before it fills places.
  It locks the tour first, so a concurrent change, publish or job waits and then finds the
  revision; it inserts version 1 only if none exists, so running it again does nothing. Until
  then the public reads the tour's own fields, which are still what was published.
- What customers read never comes from staff's working copy: the catalogue reads the published
  revision; a booking's lists, traveller messages and invoices name the tour as the revision
  published when it was booked (the first revision for older bookings); departure messages use
  the latest published name. Invoices already made keep what they say.
- Unpublishing and archiving keep the revisions. Prices, departures, seats and other selling
  fields are not revised: they apply as they change. Bookings keep their own price and itinerary.

The tour builder (`/tms/tours/<id>/builder`) edits all of this in seven steps (basics, places,
content, pictures, itinerary with day pictures, pricing, preview and publishing). Each step saves
on its own, shows what publishing needs and what would make the page better, and warns before
unsaved changes are lost.

## Prices

A tour's pricing mode is separate from its scheduling. Per person, a rule prices one passenger
type. Per group, a rule (stored as an adult rule) prices the whole group, by the largest group
size reached. On request, the tour has no price list and quoting or booking it is refused with
`PRICE_ON_REQUEST` until enquiry quotes exist. The mode changes only while the tour has no
price rules.

A rule prices one passenger type for a tour, or for one departure. The
departure's own rule wins, then a seasonal (dated) one, then the highest
group minimum the group reaches. A passenger asking for a single room pays the
rule's supplement; the room asked for (`room_type`: single, twin, double, triple
or shared) replaced the old `single_room` flag, which is left unread in the table.
The quote is kept on the booking. Before confirmation, passenger changes price
the booking again; a confirmed booking keeps its price. A discount needs
`tms.booking.price_override`; agent commission is a percent of the total.

Promo codes (`tms_promotions`) take a percent, or an amount in one currency, off a booking after
its discount; commission, the schedule and the refund follow the lower total. A code may be
limited to dates, one tour, a minimum booking in its currency, a number of bookings and a number per
booker. Its uses are the bookings that carry it (`promotion_id`) and are not cancelled, so a
cancellation gives a use back and nothing counts them. Staff enter a code when booking or before
confirmation (`bookings.update`, with `tms.booking.manage` only); a website sends `promoCode` with
the order. The code is locked while a booking takes it, so two bookings can't take its last use.
The booking keeps the code's terms in its price (`price.promotion`) and prices them again with its
passengers; a confirmed booking or one from a quotation keeps its price. `tms.price.manage` makes and
changes codes; a used code keeps its code and kind.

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
first. Once the booking is cancelled, unpaid rows read `cancelled`. When the total changes (passengers, a discount, another departure) the
rows not yet paid are planned again from the terms; fully paid rows stay.
`tms.payment.manage` may edit a schedule whose amounts add up to the total,
due by the departure. "Deposit before confirming" asks for what falls due on
the day of booking.

Seats, prices and deposits are counted apart:

- Seats are the passengers who take one. An infant takes one only while `infants_take_seats` is on.
- A per-person tour prices each passenger by their fare, infants included. A per-group tour prices
  the group once, by its size.
- A deposit per passenger is the amount times every passenger on the booking. It counts infants,
  with or without a seat, and is never more than the total. A percent deposit is a share of the
  total.
- The website shows a quote's schedule (`POST /quotes`) before the customer books, and the
  booking asks the same rows. The office form makes the schedule when the booking is created,
  and the booking's Payments panel shows it.
- Payment links and invoices take their amounts from the schedule.

`depositRules.test.ts` and `depositQuote.test.ts` check these rules. An hourly `booking.cancel-overdue` job cancels bookings
unpaid that many days past a due date, when Settings turns it on.

Days are counted in the organisation's time zone (`tms_settings.timezone`,
`UTC` until set): refund tiers, channel cutoffs and the window a resource is
assigned for.

Activity summaries TMS writes (a tour created, a departure scheduled, a booking made) come from
fixed sentences (`api/src/sentences.ts`) with data in `{{slots}}`. The manifest translates each
sentence, and core reads a summary back against them, so it shows in Mongolian or English.
Entries written before keep their text.

## Enquiries and quotations

An enquiry is a request for a tailor-made, private or FIT trip. These rules are proposed and
were not in the earlier designs:

- Every enquiry has a core customer, picked or found by phone or email, as a booker is. An
  agency is an optional core company, found or added by its name.
- Numbers run `E-1`, `E-2`… per organisation; gaps are allowed. Statuses: new → in progress →
  quoted → accepted → booked, or lost (with a reason) and reopened. A member moves new, lost and
  reopened; quotations move the rest. Starting a first quotation moves a new enquiry on.
- A quotation is an option (1, 2, 3…) in versions. Each version keeps its own days, lines and
  terms. A draft changes; issuing freezes it, and database triggers refuse any later change
  (`drizzle/0026_enquiries_quotations.sql`). Revising an issued, declined or expired version
  makes the next version a draft; issuing that one marks the earlier one superseded. Accepting
  an option marks the enquiry's other issued options not selected. Declined means the customer
  said no, with a reason; not selected means they chose another option; expired means its date
  passed. Each is its own status and event, so reports tell them apart. An accepted quotation
  never changes.
- The tailor-made programme is the quotation's days, in the itinerary editor's shape. A first
  option starts from the enquiry's base tour's published itinerary, if it has one.
- Money is exact. A line's quantity (3 decimals) and rate (8 decimals) are decimal strings; the
  cost in the selling currency is quantity × unit cost × rate, moved between the currencies'
  smallest units, in integer arithmetic, rounded half up once per line. A line in another
  currency needs a rate typed in; none is looked up. A draft line may wait for its rate: it
  keeps its amount and currency, the price leaves it out, and issuing refuses until every line
  has one. Changing a draft's selling currency keeps every line as entered, keeps rates only for
  lines already in the new currency (rate 1) and asks for the rest. Issued versions keep their
  rates. The price is the cost plus the markup percent, rounded half up.
- The average per traveller is the total divided by every traveller (adults, children and
  infants), rounded half up, labelled an average and shown to compare options. The seats are
  the travellers who take one under the infant seat setting, and size the private departure.
- Issuing needs a programme covering days 1 to the last, a cost line, a price and a validity
  date from today. Accepting refuses a quotation past its date; the hourly link job marks such
  quotations expired.
- Costs and margin show to members who prepare quotations or see costs; others see the price.
- Booking an accepted quotation makes a private trip (a tour row with `kind` private: runs and
  priced on request, with the quotation's days frozen as its itinerary), a private departure on the
  chosen date with the quoted travellers' seats, sales closed and no cutoff, and a pending booking at
  the agreed price in the quotation's currency. Its one price line carries `labelKey`
  `agreed_price` and the version's `reference` (`E-10 · #1 · v2`): the UI words it in the
  member's language, and `label` keeps an English text for readers of the snapshot. All of it is one transaction. The booking keeps
  the quotation (`quotation_id`, one booking per quotation), and a repeat returns it. Passenger
  changes never reprice it. Staff review the schedule and party before confirming the plan. The
  existing booking points to the quote revision and its departure records when it was reviewed.
  Quoted amounts and rates become planned cost lines, and required checklist tasks identify the
  remaining work. Staff confirm the booking and sign off readiness separately.
- A private trip exists because departures and bookings need a tour (its currency, policy and
  itinerary). It is not a product: the tours list, overview counts, channel listings, the public
  API and the link job leave it out, so it gets no core product and is never sold. Copying it
  makes a draft product. Making departures and bookings work without a tour is the larger
  alternative and is not done.
- The enquiry's customer books. Whether they travel is asked, never assumed: by default they
  don't, and if they do the member picks their row. The quoted adults, children and infants never
  change. Every other traveller is traveller-only, named now or later on the booking. A customer
  passenger's name changes in contacts.
- Activity summaries of enquiries, quotations and the booking they make use the translated
  sentences described above.

### Private FIT identities

Generated private tours use a stable `FIT-…` reference derived from the tour ID. Their departure
codes use the enquiry number, quote option and version, and start date. Searches, staff lists,
operations summaries and profitability exports use the neutral title, including for older tours.
Private itinerary and quote-derived tour content require booking or enquiry access. The customer
and traveller identities remain in the existing protected records.

The read policy covers all private tours, including ambiguous imported titles. It does not rewrite
titles, quotes, booked itineraries, invoices or audit entries. Core's private tour and departure
activity is limited to the organisation owner because older entries can embed the original name.
The same access check covers Core's record-linked assistant work. Ordinary catalogue record
activity remains accessible with tour view. Core's cross-record member feed omits record types
that use per-record checks, including tours and departures.

Before any historical cleanup, review legacy titles and descriptions, manual codes, archived
exports and Core activity for the affected organisation. Apply any approved remediation through
the owning system. Keep booking references and audit history in place.

### Supplier follow-ups

The request, reconfirmation, partial quantity and required-service readiness rules determine
confirmation follow-ups. Their due date is the confirmation deadline where set, otherwise the
next organisation-local day, capped by the service or departure start. Requested, confirmed and
reconfirmation-required services with a cancellation deadline get a separate task. Follow-ups
become due soon two local calendar days before their date and overdue the day after it. Staff
can record a note, set a next date, assign an active team member and resolve the follow-up.
Resolution leaves the original supplier deadline and readiness checks in place.

Normal commitment changes and Core's hourly TMS reminder pass keep one departure task per
commitment and follow-up kind. A material change opens a fresh follow-up on the same task.
Cancelled or completed departures close their tasks, and cancelled commitments stop both
kinds. Task changes record the actor, state change, assignee and due date in Core's audit log.
The latest staff note stays on the task and is excluded from dashboards, role-restricted
reads and audit payloads.

Operations shows counts for the selected departures and links the signed-in staff member
to their five nearest assigned follow-ups across departures. The departure task list links
directly to the commitment. These reminders are in-app. Core's general notification endpoint
can also send email according to recipient settings, so supplier follow-ups use the task list
and Operations alerts without calling that endpoint.

### Supplier payables

A fully confirmed commitment with a positive agreed amount can have one active payable.
Finance drafts it with a due date, invoice reference and optional private supporting file.
The payable keeps the source commitment version, original amount and currency, and its rate
to the tour currency. Approval requires the source version reviewed in the draft. Cancel a
stale unpaid draft and create a new one after reviewing the current terms.

Cost viewers with supplier contract access can read payables. Cost managers can draft and
dispute them. Cost approvers approve, release disputes and cancel unpaid obligations. Staff
with payment-record permission can record bank or cash payments already made. Each payment
keeps its own rate and receipt reference. Payable and payment changes go to the Core audit log.
A dispute pauses payment recording and retains the outstanding balance.

A payable balance is the agreed original amount less recorded payments in that currency.
The departure report converts this balance at the saved payable rate. It rounds once to the
tour currency's minor unit. Individual payments use their own saved rates for their converted
display. This valuation leaves the planned and actual FX on operational cost lines in place.

Confirmed booking value, issued invoice value, gross cash received, refunds and net cash
received use separate fields. The CSV's existing Paid column is the net amount. Issued value includes pending, paid and refunded invoices
and excludes expired, failed and cancelled invoices. Profitability subtracts commission and
operational costs. Supplier obligations and settlements are displayed separately. The period
profitability report omits cancelled departures. The departure's own finance view includes
their outstanding balances.

This batch tracks a single obligation per commitment. Split invoicing, corrections of posted
supplier payments and accounting reconciliation require a separate workflow.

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
only that channel's bookings, and the office's for that customer (no channel: by phone, or from
an accepted quotation), so a FIT traveller follows and pays their trip there. Channels are never
deleted, so their portals stay.

A database that ran its own 0019–0025 (the line with tour content and enquiries before they
joined this repo) skipped `0019_portals`: the runner applies only migrations dated after the
newest one recorded. `0023_portals_catch_up` does that work there and nothing elsewhere. It keeps
`tms_api_keys`, which nothing reads: its keys were revoked, and dropping them is a separate
decision. `api/src/db/__tests__/migrations.test.ts` migrates a new database, one on 0022 and
one on that line, and requires the same schema and every row kept.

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
  made: another channel's, and the office's, are a 404. Its booking shows the
  passengers without the office's flags (`travellerOnly`, `takesSeat`) and the price
  lines without `labelKey` or `reference`, so the public documents are unchanged. Availability is the smaller of the seats
  left and the allocation left.
- An `idempotencyKey` is unique per channel. Confirming or cancelling twice
  returns the same booking.
- Events and audit rows of a channel's work have no actor; the payload names
  the channel.

## Travellers' requests

A signed-in traveller may ask, from their account, to cancel their booking
(`tms_cancellation_requests`). Asking cancels nothing and frees no seat: it keeps the reason and
the policy's refund estimate then. One request waits per booking; asking again answers it. The
office sees it on the booking and approves (the booking is cancelled exactly as Cancel booking
does, with that day's refund share, and no refund is paid by itself) or declines with a note the
traveller sees. A cancellation made any other way answers the waiting request. Both are on the
booking's timeline.

The traveller also keeps who travels up to date until the departure's booking cut-off or its first
day: their own travel details (TMS's profile of them) and those of travellers on the booking only.
A companion who is a customer of their own keeps theirs. Passports, birth dates and emergency
contacts are written, never read back (the page says whether they are on file), and the audit names
the fields changed, never their values.

## Operations

Confirmed is not ready. A departure is marked ready by operations once every
required checklist task is done and the vehicles assigned at the same time seat
the confirmed passengers throughout each assigned window. If vehicles cover
only part of the departure, staff get a warning to check whether the remaining
time needs transport. A departure with no vehicle, such as a trek, can still
be signed off. Missing guides and small groups also show warnings. Starting needs the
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

Cost lines are planned per departure from an approved supplier's service or
by hand. For a foreign cost, enter units of the tour currency per one unit of
the cost currency, with up to eight decimal places. The API checks both
currencies when supplied. Same-currency costs use a rate of 1.

After the departure starts, recording an actual fixes the plan and stores
the actual rate separately. Staff can update the actual until approval makes
the line final. The `exchangeRate` output remains the planned basis.
`recordActual` accepts its own rate in the existing `exchangeRate` input and
returns it as `actualExchangeRate`.

Postgres multiplies the stored quantity, minor-unit cost and rate using
decimal arithmetic. The first rounding is to the nearest tour-currency minor
unit on each line, with half a unit rounding up. Reports and CSV add those
same line amounts. Planned margin uses planned costs. Actual margin and cost
variance are shown once all cost lines have an actual amount. Forecast margin
uses each line's actual where recorded and its plan otherwise. The existing
`margin` API field and CSV `Margin` column represent that forecast. All margins
use revenue less commission and the corresponding cost. Variance is actual
less planned cost. Reports are operational. The ledger belongs to accounting.

Migration `0036_departure_cost_fx` leaves existing rates and amounts in place.
Legacy foreign costs and same-currency costs with a non-parity stored rate
carry a review warning. An old actual still displays at its stored shared
rate until someone records a supported actual rate, and its plan remains
fixed. Staff can confirm or correct a foreign rate on a line still in
planning. Old approved lines stay final. Upgrade the API and staff UI
together. Pause costing writes if rolling code back to an API that stores
both rates in one field.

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

Core shows a notification's text as TMS sent it and keeps no language for a
member or a customer, so every notice reads in the organisation's content
language (Settings › General; Mongolian until changed), with amounts and days in
that language's format. Booking numbers, codes, tour names and reasons stay as
written. A notice already sent keeps its words, and a retry after a language
change sends nothing again: the dedupe key never depends on the language.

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
MTO's website. The sidebar's last group, МТО, opens with Бүртгэл гишүүнчлэл
(Membership registration, `/tms/mto/registration`), which needs
`tms.mto.register` (group MTO, its own permission set; the manager set leaves
it out). TMS draws MTO's pages itself from MTO's members' calls (MTO's
`docs/network.md`, "Members' pages"), each sent by the API with the saved
code; no MTO page runs in Tours. `mto.registration({ language })` answers the
registration, its review (status, payment, rejection reason, end date, an open
online payment), the fee, MTO's bank account and the form in Mongolian or
English, as the UI's language. The page shows the status, the fee and the
account with what to write in the transfer, and, while the registration is a
draft or MTO sent it back, MTO's form as steps (one per tab). The form follows
MTO's own rules: `showWhen`/`hideWhen` (with `also`), Other answers, repeat
rows, places chosen from MTO's `locations`, required answers, an eight-digit
phone, an email and a website address, and up to three branch associations
when the company joins them. `mto.uploadFile` takes one file (a PDF or an
image, at most 5 MB) and sends MTO its bytes, the name URI-encoded in
`X-MTO-Filename`; the answer holds the key MTO gives back. Send to MTO checks the
answers, then lists every one, read only, to check before sending.
The first time a member with `tms.mto.register` opens Tours at its start page in a
workspace connected to MTO, the registration opens instead while it is not sent. The
browser keeps that it happened per organisation and member
(`tms:mto-first-visit:<orgId>:<userId>`); a deep link never redirects.
A company MTO connected by hand has no registration yet (`NO_REGISTRATION`):
the page offers Start registration, and `mto.startRegistration({ language })`
has MTO start it as a draft, of the membership type MTO gave the company, and
answers its page.
`mto.submitRegistration` sends the answers and branches, and
`mto.submitRenewal` the yearly renewal form while MTO says it is due. MTO's
refusals keep their codes: `NOT_CONNECTED` (also when TMS has no link),
`NO_REGISTRATION`, `INVALID_CODE`, `NOT_A_MEMBER` and `MTO_UNREACHABLE`;
`CONFLICT`, `NOT_FOUND` and `FORBIDDEN` stay, and MTO's `INVALID_*` and
`BAD_REQUEST` answer `BAD_REQUEST`, each with MTO's message. A member who may read the link
(`tms.settings.manage`) gets it from `mto.get` first, and the page asks MTO
nothing while there is none. One with only `tms.mto.register` learns it from
`NOT_CONNECTED`, a 404 the browser logs.

The group's second link, Job offers (`/tms/mto/jobs`), lists the company's
own job offers, which MTO keeps and shows on its website once published, where
MTO's members apply. Each offer is a record (`tms:mto_job`) that opens in
core's side panel or at `/tms/mto/jobs/<id>`: its fields, Publish or
Unpublish, Edit, Delete (after a confirm; MTO deletes its applications too) and
an Applications tab. All take the same permission: `mto.myJobs` (every offer
with its count of applications), `mto.createJob`, `mto.updateJob`,
`mto.removeJob` and `mto.jobApplications`, each MTO's `my-jobs` call. The
applications tab asks MTO afresh each time it opens, as MTO's file links are
signed and expire soon; they open in a new tab. Until `mto.membership` answers
`active: true` the page shows a notice with a link to the registration; MTO
answers `403 NOT_A_MEMBER` while the membership is not active. The group's links look like every other sidebar link: no lock, and
only the open page is highlighted.

`mto.membership` asks MTO's `membership` with the saved code. The API keeps
the answer per organisation for five minutes (`modules/mto/membership.ts`) and
asks again after a new or removed code. No link, or MTO answering that it no
longer knows the code, is not a member; while MTO does not answer, the last
answer stands, or not a member before one. The UI asks every five minutes.

The MTO membership opens only the МТО group's members-only pages. It never
locks the rest of TMS: what a SaaS organisation may use is set by its plan
(below), including the free workspaces MTO creates for its members.

## Plans

On SaaS, TMS's tier (`member.tier`) decides its features and how many sales
channels it holds (`modules/tiers.ts`). Free has Starter's features; an
organisation with no tier is on Starter. Self-hosted installations are never
limited.

- **Free:** Starter's features, but only 3 tours (made as products; a
  quotation's private trips do not count): one more answers `402 PLAN_LIMIT`.
- **Starter (and Free):** tours, itineraries, departures, seats, holds, the
  staff-managed waitlist, enquiries, quotations, bookings, passengers, the
  manifest and attendance, payments, refunds, receipts, promo codes, the
  overview and 1 active sales channel.
- **Plus:** adds departure readiness, rooming and tasks (`readiness`),
  resources and their assignments (`resources`), suppliers and their
  commitments (`suppliers`), tour add-ons and the add-on library (`addons`)
  and booking payment schedules (`schedules`); 3 active sales channels.
- **Pro:** adds planned and actual costs, supplier payables, profitability and
  channel sales reports (`costs`) and channel listings (`listings`); 10 active
  sales channels.

The base of every member procedure (`orpc.ts`) refuses a procedure of a feature
the plan lacks with `402 PLAN_REQUIRED` (`data.tier` names the tier that adds
it). The operations dashboard, the manifest, attendance and resource conflicts
stay open, since Starter's pages read them. The member's `can` refuses the
permissions that mean nothing without their feature (resource, supplier and
cost permissions, and `tms.channel.publish`), so `settings.me` leaves them out
and answers `outOfPlan`, each missing feature with its tier. A channel created
active, or switched on, past the plan's count of active channels is refused with
`402 PLAN_LIMIT`; inactive channels don't count. Both limits name the plan the
organisation is on and the one to buy (`data.current`, `data.tier`). The sidebar hides the pages of
a missing feature, and its pages and tabs show which plan adds it, with a link
to core's Settings › Plan.

## Out of scope

TMS doesn't use the PMS or sales plugins. Accommodation is a supplier
service, costed per departure, and itinerary days describe it as text. TMS
does no room inventory and no reservations. Bookings are TMS's own, with no
deals or pipelines. TMS pushes nothing to an OTA: a channel reads the catalog
and books through the public API, or follows the `tms.*` events.

## Not built yet

- Guide language and qualification checks, accounting export.
- Website add-ons. Show the tour's add-ons at checkout, let `POST /quotes` price them, and send
  them with the order. Then the review shows the same total the booking asks.
- Website waitlist sign-up. A full date lets a signed-in visitor wait (`POST /me/waitlist`), and
  the account lists their places in line. The offer page (`docs/site.md`) is built; only staff put
  travellers in line for now.
