# Upgrading tourism management

The API uses the journal dates in its own migration ledger. Preserve each installation's ledger, including its original hashes. Use the API migrator and deploy the API, staff UI and website as a matched set.

| Starting database               | Migrations applied by this release | Resulting ledger rows |
| ------------------------------- | ---------------------------------- | --------------------- |
| Empty plugin schema             | 0000 through 0032                  | 33                    |
| Upstream itinerary images (#83) | 0030 through 0032                  | 33                    |
| Upstream translations (#84)     | 0031 and 0032                      | 33                    |
| RC2.8 integration at its 0033   | Upstream 0030, then 0031 and 0032  | 43                    |

The last journal date in RC2.8 precedes upstream 0030. Migration 0031 supplies the missing schema on either history. Upstream image fields, organisation languages and translation rows survive. Historical tour revisions, itinerary versions, bookings and their references keep their IDs. A legacy installation can retain its retired API-key table.

1. Back up the installation and rehearse its upgrade on an isolated restore. Verify the historical hashes, row counts, relationships, RLS and grants.
2. Pause traffic and edits to linked product photos. Run the migrations under the plugin role.
3. Run the existing TMS link job for each organisation. It captures the Core product gallery used by older published tours. Confirm every linked tour has a populated `legacy_product_image_ids` value. An empty array is valid. A failed Core read requires a successful retry before reopening.
4. Verify existing public image URLs and a historical booking, then reopen with the matching clients.

Tour image edits from #83 now wait for tour revision publication. The catalogue keeps its previous cover, gallery and itinerary images while staff edit them. Previously issued storage links expire on their own schedule.

The upstream Translations tab continues to use `translations.remove` for its tour and day rows. Tour Builder uses `tourContent.removeTranslation` for its editable bilingual tour text. An older RC2.8 builder sends the same removal request as an upstream client. Keep old builder sessions out of the upgraded API.

Returning to older code can change gallery visibility and how draft translations are saved. Keep edits paused during a code rollback. A database restore requires a separate decision that accounts for every write since the backup.
