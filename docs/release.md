# Upgrading tourism management

The API uses the journal dates in its own migration ledger. Preserve each installation's ledger, including its original hashes. Use the API migrator and deploy the API, staff UI and website as a matched set.

| Starting database             | Pending migrations | TMS ledger rows |
| ----------------------------- | ------------------ | --------------- |
| Empty plugin schema           | 0000 through 0042  | 43              |
| Upstream itinerary images     | 0030 through 0042  | 43              |
| Upstream translations         | 0031 through 0042  | 43              |
| Upstream through 0035         | 0036 through 0042  | 43              |
| Development through 0042      | None               | 43              |
| RC2.8 integration at its 0033 | 0030 through 0042  | 53              |

The last journal date in RC2.8 precedes upstream 0030. Migration 0031 supplies the missing schema on either history. The new 0033 booking migration has a later journal date and a different hash from RC2.8 migration 0033. Upstream image fields, organisation languages and translation rows survive. Historical tour revisions, itinerary versions, bookings and their references keep their IDs. A legacy installation can retain its retired API-key table.

1. Back up the installation and rehearse its upgrade on an isolated restore. Verify the historical hashes, row counts, relationships, RLS and grants.
2. Pause booking traffic and edits to linked product photos. Before upgrading, record each legacy published tour’s current Core product gallery, including image order and IDs. Keep the photo freeze while the gallery is captured into TMS. Run the migrations under the plugin role.
3. Run the existing TMS link job for each organisation. It captures the Core product gallery used by older published tours. Confirm every linked tour has a populated `legacy_product_image_ids` value. An empty array is valid. A failed Core read requires a successful retry before reopening.
4. Compare captured galleries with the pre-upgrade record. Verify existing public image URLs and a historical booking. Deploy the matching API, staff UI and website before reopening traffic.

Tour image edits from #83 now wait for tour revision publication. The catalogue keeps its previous cover, gallery and itinerary images while staff edit them. Previously issued storage links expire on their own schedule.

The upstream Translations tab continues to use `translations.remove` for its tour and day rows. Tour Builder uses `tourContent.removeTranslation` for its editable bilingual tour text. An older RC2.8 builder sends the same removal request as an upstream client. Keep old builder sessions out of the upgraded API.

## Booking retries

Save the original request, retry key and hold proof before sending a booking. Repeat the original request after an interrupted response. New bookings keep an internal fingerprint of their request so changes to travellers, hold, departure, account or sale terms receive HTTP 409. A replay of a confirmed hold returns the existing booking when its proof and terms match. Expired or released holds cannot confirm another sale.

Bookings made before this release have no original request fingerprint. An otherwise matching retry receives HTTP 409. Recover the existing booking with its established access or ask the office to verify it. Do not retry the sale with a new key. Keep the plugin signing secret stable while requests may still be retried. Rotating it invalidates comparisons against existing request fingerprints.

## Recovering legacy online access

For a channel booking without an online owner or usable guest key, staff with Manage bookings permission can select **Recover online booking access**. Follow the office’s identity-verification procedure. Verify the original booking and the traveller independently, and confirm the intended customer ID and account on that channel’s portal. Matching an email or phone alone is insufficient. Record an internal verification case reference without personal information.

Give the code privately to the verified traveller. It expires in 30 minutes and is redeemable once in **My bookings** while signed into that account on that portal. Until redemption, ownership stays unchanged. Issuing or redeeming a code is audited. The original booking, passengers and payments are retained. If the booking already has a verified owner, investigate through the office procedure. Recovery cannot reassign it. An existing guest key must be revoked deliberately before issuing a replacement recovery code.

## Cancellation refunds

Migration 0034 adds tenant-scoped refund attempts. A database at the reconciled 0033 applies 0034 and keeps its earlier hashes. This raises the standard ledger from 34 to 35 and the upgraded RC2.8 ledger from 44 to 45. The table tracks dispatch and reconciliation. Existing invoices and settled refund history stay in Core.

Use TMS Payments for TMS booking refunds. Staff need Manage bookings and Manage payments. For a cancelled booking, TMS limits each refund to the lower of the remaining policy amount and the Core invoice’s refundable balance. Clients should reuse the same request ID and terms after an interrupted response.

A refund reserves the booking before calling Core. **Check refund status** can close an interrupted reservation if dispatch never began. Once dispatch starts, a timeout or a lost worker leaves the attempt unconfirmed. The status check never sends a gateway refund.

- If Core has a matching completed refund, TMS reconciles it and updates the booking total.
- If Core has a matching failed refund, ask the provider to confirm final failure and that no money was returned. Use **Close failed attempt** with the provider confirmation reference. TMS audits the decision. A new refund requires a new request ID.
- If the provider confirms settlement but Core has no matching completed refund, have finance verify the original request can no longer move money and check the Core invoice history. Record the exact amount once through Core as paid back externally. Start the Core reason with the reconciliation reference shown in TMS, followed by a space and the provider confirmation reference. Run **Check refund status** again. Serialize this work with other staff and settle any invoice, currency or amount mismatch with finance.
- When Core has no record or the result is still unknown, leave the booking blocked and escalate with the invoice ID and reconciliation reference. Do not close a missing receipt as a failure. After support verifies the original request is over and the provider confirms no money moved, finance can coordinate one external refund and record it through the same procedure.

PayPal and WeChat Pay can accept refund requests before settlement. Use the provider's final result before recording these refunds as external. Core's current contract cannot distinguish acceptance from settlement for these providers. Refunds initiated directly in Core or at the provider are outside TMS's booking-wide limit.

## Rollback

Returning to older code can change gallery visibility, how draft translations are saved and how booking retries are checked. Keep gallery and itinerary edits, checkout and office recovery paused during a code rollback. Older code cannot redeem recovery codes. Unused codes still expire at their original deadline. Retain the additive columns and all existing owners, bookings and payments. During a code rollback, pause TMS booking refunds and preserve the refund attempt table. Older code does not enforce the cancellation limit or honor an active attempt. A database restore requires a separate decision that accounts for every write since the backup.

## Daily itinerary details and purchased photos

Migration 0037 adds optional guidance fields to itinerary days and a publication snapshot for
day translations. It changes no existing rows or grants. Apply it before starting the updated
API. Deploy the API, staff UI and website together.

The website serves historical photos through the booking's normal guest or signed-in access.
Keep the referenced files available in Core storage. Bookings without a pinned itinerary keep
their existing records and show no purchased programme. Day translations from the upstream
Translations tab must be set on a draft before publishing to take effect on that version.

## Accepted FIT quotations

Apply migration 0038 before starting the updated API. It adds the departure review timestamp.
The booking's existing tenant-scoped quotation link identifies the accepted revision.

From an accepted quotation, choose **Review departure plan**, check the dates, travellers,
services, and amounts, then confirm. Staff need to view tours, enquiries and bookings, issue
quotations, manage bookings, and manage departures. Cost visibility follows View costs.
Confirmation prepares a private trip with sales closed and keeps the booking pending until
staff confirm it. Quoted costs enter the departure in their original currencies and rates.
Actual costs are recorded separately.

For an existing FIT booking, staff can review its linked private departure. The handoff keeps
the original booking and itinerary. A departure already in use by other bookings, with a live
hold for someone else, or with its own costs requires manual review before the handoff.

## Supplier follow-ups

Migration 0041 adds the supplier commitment link, reason, date and concurrency fields to
departure tasks. It preserves existing tasks and commitments and keeps the existing task
RLS and grants. Apply it with the TMS migrator before starting the new API. The staff UI
uses the additive member API fields. The public website and portal contracts are unchanged.
The first hourly reminder pass reconciles active historical commitments.

For a local development upgrade, verify the database identity and ledger, back up the
database and restore-check the backup first. Apply only the pending TMS migration and confirm
the ledger advances from 41 to 42. Restart TMS API and Staff UI with the matching build.
Check the Operations Dashboard and task links in a test organisation. Leave the additive
columns in place if rolling back the code. Avoid editing linked follow-up tasks from the
older task UI until the newer code is restored.

## Supplier payables

Migration 0042 adds supplier payables and immutable payment records with forced tenant RLS.
Existing booking, supplier, commitment and cost rows need no backfill. The member contract
adds finance procedures and report fields. Apply 0042 to the intended development database
only after verifying its identity, migration ledger and a restorable backup. Run the TMS
migrator and verify the next ledger entry, then start the matching API and Staff UI. Older
application builds can run with the additive tables in place. Keep payable records for audit.
