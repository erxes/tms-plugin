import { useQueryState } from 'nuqs';

/** The URL search param the sidebar's channel switcher sets; kept as the member moves between pages. */
export const CHANNEL_PARAM = 'channel';

/**
 * The sales channel TMS is viewed through, or null for all of them. A view filter only: lists that
 * know channels (tours, bookings, sales by channel) narrow to it, the other pages ignore it.
 */
export const useChannel = () => useQueryState(CHANNEL_PARAM);
