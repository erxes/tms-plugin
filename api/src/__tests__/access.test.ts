import type { PluginMember } from '@erxes/plugin-sdk';
import { type AnyProcedure, call, isProcedure, resolveContractProcedures } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { manifest, PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { newOrg } from '#/test/helpers.ts';

const ALL = Object.values(PERMISSIONS);

const memberWith = (permissions: string[], canChange = true): PluginMember => ({
  userId: 'walker',
  orgId: newOrg(),
  role: 'member',
  permissions,
  can: (action) => permissions.includes(action),
  tier: 'pro',
  access: canChange ? 'full' : 'read_only',
  canChange: () => canChange,
  saas: false,
  bundles: [],
});

// Every procedure, found by walking the router, so a new one is covered the day it lands.
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

// Properties pick their permission from the record type, so they need a valid input to reach it.
const INPUTS: Record<string, unknown> = {
  'properties.get': { type: 'booking', id: 'b1' },
  'properties.save': { type: 'booking', id: 'b1', patch: {} },
};

const refused = async (path: string, procedure: AnyProcedure, member: PluginMember) =>
  call(procedure, INPUTS[path] ?? {}, { context: { member } }).then(
    () => false,
    (error: unknown) =>
      typeof error === 'object' && error !== null && 'code' in error && error.code === 'FORBIDDEN',
  );

/** The permissions a procedure needs: each one whose loss alone gets the member refused. */
const gatesOf = async (path: string, procedure: AnyProcedure) => {
  const gates: string[] = [];

  for (const permission of ALL) {
    if (await refused(path, procedure, memberWith(ALL.filter((held) => held !== permission)))) {
      gates.push(permission);
    }
  }

  return gates.toSorted();
};

const P = PERMISSIONS;
const read = (...needs: string[]) => ({ needs, changes: false });
const change = (...needs: string[]) => ({ needs, changes: true });

/** Each procedure's permission, and whether a read-only organisation is refused it. */
const EXPECTED: Record<string, { needs: string[]; changes: boolean }> = {
  'tours.list': read(P.view),
  'tours.get': read(P.view),
  'tours.images': read(P.view),
  'tours.create': change(P.tourManage),
  'tours.update': change(P.tourManage),
  'tours.duplicate': change(P.tourManage),
  'tours.setStatus': change(P.tourPublish),
  'tours.publishCheck': read(P.view),
  'itineraries.list': read(P.view),
  'itineraries.get': read(P.view),
  'itineraries.createDraft': change(P.tourManage),
  'itineraries.saveDays': change(P.tourManage),
  'itineraries.publish': change(P.tourPublish),
  'itineraries.removeDraft': change(P.tourManage),
  'tours.vocabulary': read(P.view),
  'tourContent.listTranslations': read(P.view),
  'tourContent.saveTranslation': change(P.tourManage),
  'tourContent.removeTranslation': change(P.tourManage),
  'media.list': read(P.view),
  'media.add': change(P.tourManage),
  'media.update': change(P.tourManage),
  'media.setCover': change(P.tourManage),
  'media.reorder': change(P.tourManage),
  'media.remove': change(P.tourManage),
  'media.replace': change(P.tourManage),
  'media.importProductPhotos': change(P.tourManage),
  'dayMedia.list': read(P.view),
  'dayMedia.add': change(P.tourManage),
  'dayMedia.update': change(P.tourManage),
  'dayMedia.reorder': change(P.tourManage),
  'dayMedia.remove': change(P.tourManage),
  'tours.publishChanges': change(P.tourPublish),
  'tours.revisions': read(P.view),
  'tours.revisionState': read(P.view),
  'tours.preview': read(P.view),
  'translations.list': read(P.view),
  'translations.save': change(P.tourManage),
  'translations.remove': change(P.tourManage),
  'departures.calendar': read(P.view),
  'departures.list': read(P.view),
  'departures.get': read(P.view),
  'departures.create': change(P.departureManage),
  'departures.update': change(P.departureManage),
  'departures.setCapacity': change(P.departureManage),
  'departures.remove': change(P.departureManage),
  'departures.open': change(P.departureManage),
  'departures.close': change(P.departureManage),
  'departures.start': change(P.operationManage),
  'departures.complete': change(P.operationManage),
  'departures.cancel': change(P.departureCancel),
  'departures.closeMany': change(P.departureManage),
  'departures.cancelMany': change(P.departureCancel),
  'prices.list': read(P.view),
  'prices.create': change(P.priceManage),
  'prices.update': change(P.priceManage),
  'prices.remove': change(P.priceManage),
  'prices.quote': read(P.view),
  'addons.list': read(P.view),
  'addons.create': change(P.tourManage),
  'addons.update': change(P.tourManage),
  'addons.remove': change(P.tourManage),
  'addons.summary': read(P.bookingView),
  'holds.create': change(P.bookingManage),
  'holds.get': read(P.bookingView),
  'holds.release': change(P.bookingManage),
  'bookings.list': read(P.bookingView),
  'bookings.get': read(P.bookingView),
  'bookings.update': change(P.bookingManage),
  'bookings.create': change(P.bookingManage),
  'bookings.confirm': change(P.bookingConfirm),
  'bookings.cancel': change(P.bookingCancel),
  'bookings.cancelMany': change(P.bookingCancel),
  'bookings.changeDeparture': change(P.bookingManage),
  'bookings.reinstate': change(P.bookingCancel),
  'bookings.guestAccess': read(P.bookingManage),
  'bookings.revokeGuestKey': change(P.bookingManage),
  'bookings.issueRecovery': change(P.bookingManage),
  'cancellationRequests.list': read(P.bookingView),
  'cancellationRequests.approve': change(P.bookingCancel),
  'cancellationRequests.decline': change(P.bookingCancel),
  'bookings.setSchedule': change(P.paymentManage),
  'passengers.add': change(P.bookingManage),
  'passengers.update': change(P.bookingManage),
  'passengers.remove': change(P.bookingManage),
  'bookingAddons.add': change(P.bookingManage),
  'bookingAddons.remove': change(P.bookingManage),
  'waitlist.list': read(P.bookingView),
  'waitlist.add': change(P.bookingManage),
  'waitlist.offer': change(P.bookingManage),
  'waitlist.remove': change(P.bookingManage),
  'waitlist.convert': change(P.bookingManage),
  'customers.travel': read(P.passengerPersonal),
  'customers.saveTravel': change(P.passengerPersonal),
  'payments.request': change(P.paymentManage),
  'payments.refund': change(P.paymentManage, P.bookingManage),
  'payments.refundQuote': read(P.paymentManage, P.bookingManage),
  'payments.checkRefund': change(P.paymentManage, P.bookingManage),
  'payments.confirmRefundFailure': change(P.paymentManage, P.bookingManage),
  'payments.refresh': change(P.bookingView),
  'payments.gateways': read(P.paymentManage),
  'payments.record': change(P.paymentRecord),
  'receipts.list': read(P.bookingView),
  'receipts.setBuyer': change(P.paymentManage),
  'receipts.print': read(P.bookingView),
  'receipts.email': change(P.paymentManage),
  'operations.readiness': read(P.view),
  'operations.dashboard': read(P.view),
  'operations.markReady': change(P.operationManage),
  'operations.manifest': read(P.bookingView),
  'operations.attendance': change(P.operationManage),
  'rooming.get': read(P.bookingView),
  'rooming.counts': read(P.view),
  'rooming.generate': change(P.operationManage),
  'rooming.addRoom': change(P.operationManage),
  'rooming.updateRoom': change(P.operationManage),
  'rooming.removeRoom': change(P.operationManage),
  'rooming.move': change(P.operationManage),
  'tasks.list': read(P.view),
  'tasks.create': change(P.operationManage),
  'tasks.addChecklist': change(P.operationManage),
  'tasks.update': change(P.operationManage),
  'tasks.remove': change(P.operationManage),
  'resources.list': read(P.view),
  'resources.get': read(P.view),
  'resources.create': change(P.resourceManage),
  'resources.update': change(P.resourceManage),
  'resourceUnavailability.list': read(P.view),
  'resourceUnavailability.conflicts': read(P.view),
  'resourceUnavailability.create': change(P.resourceManage, P.view),
  'resourceUnavailability.update': change(P.resourceManage, P.view),
  'assignments.list': read(P.view),
  'assignments.assign': change(P.resourceManage),
  'assignments.release': change(P.resourceManage),
  'assignments.candidates': read(P.view),
  'assignments.departureSummary': read(P.view),
  'assignments.week': read(P.view),
  'suppliers.list': read(P.view),
  'suppliers.get': read(P.view),
  'suppliers.create': change(P.supplierManage),
  'suppliers.update': change(P.supplierManage),
  'suppliers.setStatus': change(P.supplierApprove),
  'suppliers.addService': change(P.supplierManage),
  'suppliers.updateService': change(P.supplierManage),
  'supplierCommitments.list': read(P.view),
  'supplierCommitments.history': read(P.view),
  'supplierCommitments.create': change(P.operationManage, P.view),
  'supplierCommitments.update': change(P.operationManage, P.view),
  'costs.list': read(P.costView),
  'costs.addPlanned': change(P.costManage, P.costView),
  'costs.updatePlanned': change(P.costManage, P.costView),
  'costs.recordActual': change(P.costManage, P.costView),
  'costs.approve': change(P.costApprove, P.costView),
  'costs.remove': change(P.costManage, P.costView),
  'reports.profitability': read(P.costView),
  'reports.overview': read(P.view),
  'reports.channelSales': read(P.costView),
  'channels.list': read(P.view),
  'channels.get': read(P.view),
  'channels.create': change(P.channelManage),
  'channels.update': change(P.channelManage),
  'channels.portals': change(P.channelManage),
  'channels.setPortal': change(P.channelManage),
  'website.get': read(P.channelManage),
  'website.choices': read(P.channelManage),
  'website.domains': read(P.channelManage),
  'website.readiness': read(P.channelManage),
  'website.save': change(P.channelManage),
  'website.publish': change(P.channelManage, P.channelPublish),
  'website.discard': change(P.channelManage),
  'website.preview': change(P.channelManage),
  'listings.list': read(P.view),
  'listings.save': change(P.channelPublish),
  'listings.remove': change(P.channelPublish),
  'settings.get': read(P.view),
  'settings.update': change(P.settingsManage),
  'settings.payments': read(P.settingsManage),
  'settings.setPayments': change(P.settingsManage),
  'properties.get': read(P.bookingView),
  'properties.save': change(P.bookingManage),
  'enquiries.list': read(P.enquiryView),
  'enquiries.get': read(P.enquiryView),
  'enquiries.create': change(P.enquiryManage),
  'enquiries.update': change(P.enquiryManage),
  'enquiries.setStatus': change(P.enquiryManage),
  'quotations.list': read(P.enquiryView),
  'quotations.get': read(P.enquiryView),
  'quotations.create': change(P.quotationManage),
  'quotations.update': change(P.quotationManage),
  'quotations.removeDraft': change(P.quotationManage),
  'quotations.saveLines': change(P.quotationManage),
  'quotations.issue': change(P.quotationIssue),
  'quotations.revise': change(P.quotationManage),
  'quotations.accept': change(P.quotationIssue),
  'quotations.decline': change(P.quotationIssue),
  'quotations.convert': change(
    P.quotationIssue,
    P.enquiryView,
    P.view,
    P.bookingView,
    P.departureManage,
    P.bookingManage,
  ),
  'quotations.previewDeparturePlan': read(P.enquiryView, P.view, P.bookingView),
  'quotations.confirmExistingDeparturePlan': change(
    P.quotationIssue,
    P.enquiryView,
    P.view,
    P.bookingView,
    P.departureManage,
    P.bookingManage,
  ),
  'mto.get': read(P.settingsManage),
  'mto.connect': change(P.settingsManage),
  'mto.sync': change(P.settingsManage),
  'mto.remove': change(P.settingsManage),
  'mto.formSession': read(P.mtoRegister),
};

// Who is signed in and what they hold: any member may ask, so the UI can hide the rest.
const OPEN = new Set(['settings.me']);

describe('every procedure', () => {
  it('is found in the router', () => {
    expect(procedures.length).toBeGreaterThan(90);
  });

  it.each(procedures.filter(([path]) => !OPEN.has(path)))(
    '%s refuses a member with no permissions',
    async (path, procedure) => {
      expect(await refused(path, procedure, memberWith([]))).toBe(true);
    },
  );

  it.each(procedures)(
    '%s needs the permission and change right the table gives it',
    async (path, procedure) => {
      const gates = await gatesOf(path, procedure);
      const readOnly = await refused(path, procedure, memberWith(ALL, false));
      const expected = EXPECTED[path];

      expect({ path, gates, readOnly }).toEqual({
        path,
        gates: expected?.needs.toSorted() ?? [],
        readOnly: expected?.changes ?? false,
      });
    },
  );
});

// Core refuses the whole manifest when a set names a permission it doesn't declare.
describe('every permission set', () => {
  const declared = manifest.permissions.map(({ action }) => action);

  it.each(manifest.permissionSets)('$key names only declared permissions', (set) => {
    expect(declared).toEqual(expect.arrayContaining(set.permissions));
  });
});
