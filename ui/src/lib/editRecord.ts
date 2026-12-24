import { IconPencil } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { MenuItem } from '~/components/MoreMenu.tsx';
import { type Action, useCanEdit } from './access.tsx';
import { useForgetForm, usePanelForm } from './panelForm.ts';
import {
  ADDON_LIBRARY,
  BOOKING,
  CHANNEL,
  DEPARTURE,
  DESTINATION,
  ENQUIRY,
  MTO_JOB,
  PRICE,
  PROMOTION,
  type RecordType,
  RESOURCE,
  SUPPLIER,
  TOUR,
  TOUR_ADDON,
  TOUR_CATEGORY,
} from './records.ts';

/** The panel form Edit opens. */
export const EDIT = 'edit';

/** The records with an edit form: who may change one, and in which statuses when not in all. */
const EDITABLE: Partial<
  Record<RecordType, { permission: Action; statuses?: ReadonlySet<string> }>
> = {
  [ADDON_LIBRARY]: { permission: 'tms.tour.manage' },
  [BOOKING]: {
    permission: 'tms.booking.manage',
    statuses: new Set(['pending', 'on_hold', 'confirmed']),
  },
  [CHANNEL]: { permission: 'tms.channel.manage' },
  [DEPARTURE]: {
    permission: 'tms.departure.manage',
    statuses: new Set(['draft', 'open', 'closed']),
  },
  [DESTINATION]: { permission: 'tms.tour.manage' },
  [ENQUIRY]: { permission: 'tms.enquiry.manage' },
  [MTO_JOB]: { permission: 'tms.mto.register' },
  [PRICE]: { permission: 'tms.price.manage' },
  [PROMOTION]: { permission: 'tms.price.manage' },
  [RESOURCE]: { permission: 'tms.resource.manage' },
  [SUPPLIER]: { permission: 'tms.supplier.manage' },
  [TOUR]: { permission: 'tms.tour.manage' },
  [TOUR_ADDON]: { permission: 'tms.tour.manage' },
  [TOUR_CATEGORY]: { permission: 'tms.tour.manage' },
};

export const statusEditable = (type: RecordType, status?: string) => {
  const statuses = EDITABLE[type]?.statuses;

  return !statuses || (status !== undefined && statuses.has(status));
};

export const useCanEditRecord = (type: RecordType, status?: string) =>
  useCanEdit(EDITABLE[type]?.permission) && statusEditable(type, status);

/** Edit, the first item of every editable record's "…" menu. */
export const useEditItem = (type: RecordType, id: string, status?: string): MenuItem => {
  const { t } = useTranslation('tms');
  const { open } = usePanelForm(type, id);
  const shown = useCanEditRecord(type, status);

  useForgetForm(type, id);

  return { label: t('Edit'), icon: IconPencil, shown, run: () => open(EDIT) };
};
