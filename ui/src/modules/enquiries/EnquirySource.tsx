import { IconBuildingStore, IconMail, IconMapPin, IconPhone } from '@tabler/icons-react';
import { FormGroup } from '~/components/Forms.tsx';
import { useTranslation } from 'react-i18next';
import { Field, RecordLink } from '~/components/Panel.tsx';
import type { Enquiry } from '~/lib/api.ts';
import { CHANNEL, TOUR } from '~/lib/records.ts';

export const EnquirySource = ({ enquiry }: { enquiry: Enquiry }) => {
  const { t } = useTranslation('tms');
  const { channelId, channelName, tourId, tourName, contactEmail, contactPhone } = enquiry;

  if (!channelId && !tourId && !contactEmail && !contactPhone) return null;

  return (
    <FormGroup title={channelId ? t('Website enquiry') : t('Details')}>
      {channelId && channelName && (
        <Field label="Channel" icon={IconBuildingStore}>
          <RecordLink contentType={CHANNEL} contentId={channelId}>
            {channelName}
          </RecordLink>
        </Field>
      )}
      {tourId && tourName && (
        <Field label="Tour" icon={IconMapPin}>
          <RecordLink contentType={TOUR} contentId={tourId}>
            {tourName}
          </RecordLink>
        </Field>
      )}
      {contactEmail && (
        <Field label="Email" icon={IconMail}>
          {contactEmail}
        </Field>
      )}
      {contactPhone && (
        <Field label="Phone" icon={IconPhone}>
          {contactPhone}
        </Field>
      )}
    </FormGroup>
  );
};
