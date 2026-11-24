import { IconExternalLink } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** Core's pages where the payment accounts and the eBarimt configs are kept. */
export const INTEGRATIONS_PATH = '/settings/integrations';

export const EBARIMT_PATH = '/settings/integrations/ebarimt';

/** A link to one of core's settings pages, beside the part of the card it manages. */
export const CoreLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="inline-flex items-center gap-1 text-xs font-medium text-primary-text hover:underline"
  >
    {children}
    <IconExternalLink className="size-3.5" aria-hidden />
  </Link>
);
