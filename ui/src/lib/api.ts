import type { InferClientInputs, InferClientOutputs } from '@orpc/client';
import type { Client } from '@tms/api';

/** What each procedure returns and takes, typed from the API's router. */
export type Outputs = InferClientOutputs<Client>;

export type Inputs = InferClientInputs<Client>;

export type Tour = Outputs['tours']['get'];

export type Departure = Outputs['departures']['get'];

export type BookingListed = Outputs['bookings']['list']['items'][number];

export type BookingDetail = Outputs['bookings']['get'];

export type Resource = Outputs['resources']['list'][number];

export type Supplier = Outputs['suppliers']['list'][number];

export type Channel = Outputs['channels']['list'][number];

export type Listing = Outputs['listings']['list'][number];

export type ApiKey = Outputs['apiKeys']['list'][number];
