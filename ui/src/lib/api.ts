import type { InferClientInputs, InferClientOutputs } from '@orpc/client';
import type { Client } from '@tms/api';

/** What each procedure returns and takes, typed from the API's router. */
export type Outputs = InferClientOutputs<Client>;

export type Inputs = InferClientInputs<Client>;

export type Tour = Outputs['tours']['get'];

export type Departure = Outputs['departures']['get'];

export type DepartureListed = Outputs['departures']['list']['items'][number];

export type BookingListed = Outputs['bookings']['list']['items'][number];

export type BookingDetail = Outputs['bookings']['get'];

export type Resource = Outputs['resources']['get'];

export type Supplier = Outputs['suppliers']['list']['items'][number];

export type Channel = Outputs['channels']['get'];

export type Listing = Outputs['listings']['list'][number];

export type Enquiry = Outputs['enquiries']['get'];

export type Quotation = Outputs['quotations']['get'];

/** MTO's pages the workspace frames: the registration and the members' pages. */
export type MtoPage = NonNullable<NonNullable<Inputs['mto']['formSession']>['page']>;
