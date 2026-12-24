import {
  IconCalendarCheck,
  IconCircleCheck,
  IconEye,
  IconPencil,
  IconRefresh,
  IconSend,
  IconTicket,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Quotation } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { BOOKING, QUOTATION } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

/** What can happen to the quotation now, as the member may do it. */
const useQuotationItems = (quotation: Quotation, onSelect: (id: string) => void): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const panel = usePanelForm(QUOTATION, quotation.id);
  const after = useAfterChange([orpc.quotations.key(), orpc.enquiries.key()]);
  const issue = useMutation(orpc.quotations.issue.mutationOptions(after));
  const accept = useMutation(orpc.quotations.accept.mutationOptions(after));

  const revise = useMutation(
    orpc.quotations.revise.mutationOptions(
      useAfterChange([orpc.quotations.key()], (draft: { id: string }) => onSelect(draft.id)),
    ),
  );

  const { id, status, bookingId } = quotation;
  const issuer = can('tms.quotation.issue');
  const manager = can('tms.quotation.manage');
  const preview = panel.form === 'preview';

  const planner =
    issuer &&
    can('tms.departure.manage') &&
    can('tms.booking.manage') &&
    can('tms.booking.view') &&
    can('tms.tour.view');

  return [
    {
      label: preview ? t('Edit') : t('Customer view'),
      icon: preview ? IconPencil : IconEye,
      shown: status === 'draft' && manager,
      run: () => (preview ? panel.close() : panel.open('preview')),
    },
    {
      label: t('Issue'),
      icon: IconSend,
      primary: true,
      shown: status === 'draft' && issuer,
      run: () => issue.mutate({ id }),
    },
    {
      label: t('Accept'),
      icon: IconCircleCheck,
      primary: true,
      shown: status === 'issued' && issuer,
      run: () => accept.mutate({ id }),
    },
    {
      label: t('Review departure plan'),
      icon: IconCalendarCheck,
      primary: true,
      shown: status === 'accepted' && planner,
      run: () => panel.open('book'),
    },
    {
      label: t('Open booking'),
      icon: IconTicket,
      primary: true,
      shown: bookingId !== null,
      run: () => bookingId && open({ contentType: BOOKING, contentId: bookingId }),
    },
    {
      label: t('Revise'),
      icon: IconRefresh,
      shown: ['issued', 'declined', 'expired'].includes(status) && manager,
      run: () => revise.mutate({ id }),
    },
    {
      label: t('Decline'),
      icon: IconX,
      shown: status === 'issued' && issuer,
      run: () => panel.open('decline'),
      destructive: true,
    },
  ];
};

export const QuotationMenu = ({
  quotation,
  onSelect,
}: {
  quotation: Quotation;
  onSelect: (id: string) => void;
}) => <MoreMenu items={useQuotationItems(quotation, onSelect)} />;
