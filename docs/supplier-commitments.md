# Supplier commitments

Open **Readiness** on the departure to plan a supplier service. Choose a directory supplier and optionally a catalogue service. Enter the requested quantity, dates, and any confirmation or cancellation deadline. The programme dates and service times use the organisation time zone. An untimed window includes the full last day.

Contact the supplier using your usual process, then record the request and the supplier's response. Partial confirmation leaves the balance outstanding. An edit to the service, dates, quantity or agreed price calls for reconfirmation and preserves the previous record in **Confirmation history**. Check whether the supplier still holds the previous service before making a new request. If an amended service has no newly entered price, record the new price when known.

Required commitments block readiness until the full quantity and dates are confirmed. If a required supplier refuses or cancels, arrange a replacement before explicitly marking the old commitment optional. A departure cancellation still needs staff to record the supplier outcome. A capacity warning compares overlapping confirmed quantities in the same catalogue service and unit. It uses the recorded capacity and includes commitments on cancelled departures until the supplier cancellation is recorded.

A new FIT handoff creates planned requirements for supplier lines and distinct supplier-tagged itinerary days. A day without a quoted quantity needs staff input. Existing FIT departures retain their original tasks and can add requirements manually.

Operators use the existing departure view and operations permissions. Staff need supplier contract and cost-view permissions to see or change the agreed amount in the original currency. The departure's **Costs** section is the accounting source for planned costs, actual costs, FX and profitability. Commitments carry neither a cost posting nor a payment. Confirmation history records the actor, time, changes and private Core file reference. Files follow Core's member access and retention.

## Local upgrade

Migration `0039_supplier_commitments` adds the commitments and history tables with tenant keys and forced RLS. It adds no rows to existing tables. From a database at TMS ledger 39, verify the exact local development target and restore-check a fresh backup. Stop the local TMS API and Staff UI, apply the migration with the usual TMS migration role, and verify TMS ledger 40 and the unchanged Core ledger. Fast-forward the local checkout to the reviewed feature commit, build the API and Staff UI, restart them with the existing configuration, and check all five health endpoints. Exercise mutations on an isolated copy. An application rollback can leave the additive tables intact. Preserve their records and review departures with supplier commitments before switching to older readiness logic.
