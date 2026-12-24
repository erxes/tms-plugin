import { RecordDetails } from '~/components/RecordDetails.tsx';
import { EnquiryEdit } from './EnquiryForm.tsx';
import { FormGroup } from '~/components/Forms.tsx';
import {
  IconBed,
  IconBuildingStore,
  IconBus,
  IconCalendar,
  IconCalendarRepeat,
  IconUserStar,
  IconCircleCheck,
  IconCoins,
  IconLanguage,
  IconMapPin,
  IconMessage,
  IconNotes,
  IconPlaneArrival,
  IconPlayerPlay,
  IconRestore,
  IconThumbDown,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ContactName } from '~/components/ContactName.tsx';
import {
  Editable,
  EditChoice,
  EditDay,
  EditTags,
  EditMember,
  EditNumber,
  EditText,
} from '~/components/EditFields.tsx';
import { type MenuItem, MoreMenu } from '~/components/MoreMenu.tsx';
import { Field, Loaded, MemberRow, PanelTitle, TabBody } from '~/components/Panel.tsx';
import { ReasonForm } from '~/components/ReasonForm.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { Quotations } from '@/quotations/Quotations.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Enquiry, Inputs } from '~/lib/api.ts';
import { money } from '~/lib/format.ts';
import { useEditItem } from '~/lib/editRecord.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { TOUR_MARKETS } from '~/lib/options.ts';
import { usePanelForm } from '~/lib/panelForm.ts';
import { ENQUIRY } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { enquiryTitle } from './EnquiriesPage.tsx';
import { EnquirySource } from './EnquirySource.tsx';

const useEnquiry = (id: string) => useQuery(orpc.enquiries.get.queryOptions({ input: { id } }));

export const EnquiryTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle query={useEnquiry(contentId)} title={enquiryTitle} />
);

const useEnquiryEdit = (enquiry: Enquiry) => {
  const scope = `${ENQUIRY}.${enquiry.id}`;

  const update = useMutation(
    orpc.enquiries.update.mutationOptions(useAfterChange([orpc.enquiries.key()])),
  );

  const save = (fields: Omit<Inputs['enquiries']['update'], 'id'>) =>
    update.mutate({ id: enquiry.id, ...fields });

  return { scope, save, at: (field: string) => `${scope}.${field}` };
};

type CountField = 'adults' | 'children' | 'infants' | 'durationDays';

const EnquiryFacts = ({ enquiry }: { enquiry: Enquiry }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { save, at } = useEnquiryEdit(enquiry);

  const count = (field: CountField, label: string) => (
    <EditNumber
      label={label}
      icon={field === 'durationDays' ? IconCalendar : IconUsers}
      scope={at(field)}
      value={enquiry[field]}
      onSave={(value) => save({ [field]: field === 'durationDays' ? value : (value ?? 0) })}
    />
  );

  return (
    <>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={enquiry.status} />
      </Field>
      <Field label="Customer" icon={IconUser}>
        <ContactName kind="customer" id={enquiry.customerId} name={enquiry.contactName} />
      </Field>
      {enquiry.companyId && (
        <Field label="Agency" icon={IconBuildingStore}>
          <ContactName kind="company" id={enquiry.companyId} name="" />
        </Field>
      )}
      <FormGroup title={t('Trip')}>
        <Editable editable={can('tms.enquiry.manage')}>
          <EditChoice
            label="Market"
            icon={IconPlaneArrival}
            scope={at('market')}
            value={enquiry.market}
            options={TOUR_MARKETS}
            onSave={(market) => save({ market })}
          />
          <EditTags
            label="Destinations"
            icon={IconMapPin}
            value={enquiry.destinations}
            onSave={(destinations) => save({ destinations })}
          />
          <EditDay
            label="From"
            icon={IconCalendar}
            scope={at('travelFrom')}
            value={enquiry.travelFrom}
            onSave={(travelFrom) => save({ travelFrom })}
          />
          <EditDay
            label="Until"
            icon={IconCalendar}
            scope={at('travelUntil')}
            value={enquiry.travelUntil}
            onSave={(travelUntil) => save({ travelUntil })}
          />
          <Field label="Flexible dates" icon={IconCalendarRepeat}>
            {enquiry.flexibleDates ? t('Yes') : t('No')}
          </Field>
          {count('durationDays', 'Days')}
          {count('adults', 'Adults')}
          {count('children', 'Children')}
          {count('infants', 'Infants')}
          <EditMember
            label="Assigned to"
            scope={at('assignedTo')}
            value={enquiry.assignedTo}
            onSave={(assignedTo) => save({ assignedTo })}
          />
        </Editable>
      </FormGroup>
      {!enquiry.channelId && <MemberRow label="Created by" memberId={enquiry.createdBy} />}
    </>
  );
};

const EnquiryNeeds = ({ enquiry }: { enquiry: Enquiry }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { save, at } = useEnquiryEdit(enquiry);

  const text = (
    field: 'accommodation' | 'transport' | 'specialRequests' | 'notes',
    label: string,
    icon: typeof IconBed,
  ) => (
    <EditText
      label={label}
      icon={icon}
      scope={at(field)}
      value={enquiry[field]}
      onSave={(value) => save({ [field]: value })}
    />
  );

  return (
    <FormGroup title={t('Requirements')}>
      {enquiry.budget !== null && enquiry.budgetCurrency && (
        <Field label="Budget" icon={IconCoins}>
          {money(enquiry.budget, enquiry.budgetCurrency)}
        </Field>
      )}
      <Editable editable={can('tms.enquiry.manage')}>
        {text('accommodation', 'Accommodation', IconBed)}
        {text('transport', 'Transport', IconBus)}
        <Field label="Guide needed" icon={IconUserStar}>
          {enquiry.guideNeeded ? t('Yes') : t('No')}
        </Field>
        <EditTags
          label="Guide languages"
          icon={IconLanguage}
          value={enquiry.guideLanguages}
          onSave={(guideLanguages) => save({ guideLanguages, guideNeeded: true })}
        />
        {text('specialRequests', 'Special requests', IconMessage)}
        {text('notes', 'Notes', IconNotes)}
      </Editable>
      {enquiry.status === 'lost' && (
        <Field label="Lost because" icon={IconMessage}>
          {enquiry.lostReason}
        </Field>
      )}
    </FormGroup>
  );
};

const LostForm = ({ enquiry, onDone }: { enquiry: Enquiry; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const lose = useMutation(
    orpc.enquiries.setStatus.mutationOptions(useAfterChange([orpc.enquiries.key()], onDone)),
  );

  return (
    <ReasonForm
      title={t('Mark {{name}} lost', { name: enquiryTitle(enquiry) })}
      submit={t('Mark lost')}
      mutation={lose}
      reasons={[t('Booked elsewhere'), t('Price too high'), t('No answer'), t('Trip cancelled')]}
      onSubmit={(reason) => lose.mutate({ id: enquiry.id, status: 'lost', reason })}
      onCancel={onDone}
    />
  );
};

const EnquiryBody = ({ enquiry }: { enquiry: Enquiry }) => {
  const { t } = useTranslation('tms');
  const { form, close } = usePanelForm(ENQUIRY, enquiry.id);

  if (form === 'lost') return <LostForm enquiry={enquiry} onDone={close} />;

  return (
    <RecordDetails
      key={enquiry.id}
      title={t('Customer')}
      record={{ type: ENQUIRY, id: enquiry.id }}
      renderEdit={(done) => <EnquiryEdit enquiry={enquiry} done={done} />}
    >
      <EnquiryFacts enquiry={enquiry} />
      <EnquirySource enquiry={enquiry} />
      <EnquiryNeeds enquiry={enquiry} />
    </RecordDetails>
  );
};

export const EnquiryDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useEnquiry(contentId)}>{(enquiry) => <EnquiryBody enquiry={enquiry} />}</Loaded>
);

const useEnquiryMenu = (enquiry: Enquiry): MenuItem[] => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const form = usePanelForm(ENQUIRY, enquiry.id);
  const manager = can('tms.enquiry.manage');

  const move = useMutation(
    orpc.enquiries.setStatus.mutationOptions(useAfterChange([orpc.enquiries.key()])),
  );

  const edit = useEditItem(ENQUIRY, enquiry.id);

  return [
    edit,
    {
      label: t('Start work'),
      icon: IconPlayerPlay,
      shown: manager && enquiry.status === 'new',
      run: () => move.mutate({ id: enquiry.id, status: 'in_progress' }),
    },
    {
      label: t('Reopen'),
      icon: IconRestore,
      shown: manager && enquiry.status === 'lost',
      run: () => move.mutate({ id: enquiry.id, status: 'in_progress' }),
    },
    {
      label: t('Mark lost'),
      icon: IconThumbDown,
      shown: manager && ['new', 'in_progress', 'quoted'].includes(enquiry.status),
      run: () => form.open('lost'),
      destructive: true,
    },
  ];
};

const Menu = ({ enquiry }: { enquiry: Enquiry }) => <MoreMenu items={useEnquiryMenu(enquiry)} />;

export const EnquiryActions = ({ contentId }: TRecordSlotProps) => {
  const enquiry = useEnquiry(contentId);

  return enquiry.data ? <Menu enquiry={enquiry.data} /> : null;
};

const tab =
  (Body: (props: { enquiry: Enquiry }) => ReactNode) =>
  ({ contentId }: TRecordSlotProps) => (
    <Loaded query={useEnquiry(contentId)}>
      {(enquiry) => (
        <TabBody>
          <Body enquiry={enquiry} />
        </TabBody>
      )}
    </Loaded>
  );

export const EnquiryQuotationsTab = tab(Quotations);
