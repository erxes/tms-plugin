import { Badge, type BadgeProps } from 'erxes-ui';
import { label } from '~/lib/format.ts';

type Variant = NonNullable<BadgeProps['variant']>;

const VARIANTS: Record<string, Variant> = {
  draft: 'muted',
  new: 'info',
  quoted: 'info',
  issued: 'info',
  accepted: 'success',
  booked: 'success',
  lost: 'destructive',
  declined: 'destructive',
  superseded: 'secondary',
  not_selected: 'secondary',
  pending: 'muted',
  planned: 'muted',
  requested: 'info',
  reconfirmation_required: 'warning',
  rejected: 'destructive',
  open: 'info',
  on_hold: 'warning',
  in_progress: 'info',
  recorded: 'info',
  blocked: 'warning',
  closed: 'secondary',
  published: 'success',
  confirmed: 'success',
  partly_confirmed: 'warning',
  completed: 'success',
  approved: 'success',
  paid: 'success',
  active: 'success',
  checked_in: 'success',
  cancelled: 'destructive',
  no_show: 'destructive',
  expired: 'destructive',
  revoked: 'destructive',
  failed: 'destructive',
  unconfirmed: 'warning',
  archived: 'muted',
  inactive: 'muted',
  refunded: 'secondary',
  waiting: 'muted',
  offered: 'warning',
  converted: 'success',
  removed: 'muted',
  live: 'success',
  lapsed: 'warning',
  released: 'secondary',
  upcoming: 'info',
  used_up: 'secondary',
  disabled: 'muted',
  connected: 'success',
  disconnected: 'destructive',
};

/** A status in its colour: green done, blue running, amber waiting, red stopped. */
/** A record switched on or off, as its status. */
export const activeState = ({ active }: { active: boolean }) => (active ? 'active' : 'inactive');

export const StatusBadge = ({ status }: { status: string }) => (
  <Badge variant={VARIANTS[status] ?? 'secondary'}>{label(status)}</Badge>
);
