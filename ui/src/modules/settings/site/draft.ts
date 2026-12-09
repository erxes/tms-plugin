import type { Outputs } from '~/lib/api.ts';

/** A channel's website as members see it in TMS: the draft, and the version visitors see. */
export type SiteWebsite = Outputs['website']['get'];

/** What a member edits: the website's draft, saved by Save and shown by Publish. */
export type Draft = SiteWebsite['draft'];

/** The tours on sale on the channel and the places they go: what the home page can feature. */
export type Choices = Outputs['website']['choices'];

/** Up to this many tours on the home page, and destinations: as the API allows. */
export const MOST_TOURS = 6;
export const MOST_PLACES = 8;
