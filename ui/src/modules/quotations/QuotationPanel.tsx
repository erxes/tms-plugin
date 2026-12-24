import { RecordDetails } from '~/components/RecordDetails.tsx';
import { IconMessageQuestion } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type TRecordSlotProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field, Loaded, PanelTitle, RecordLink, TabBody } from '~/components/Panel.tsx';
import { useForgetForm } from '~/lib/panelForm.ts';
import { ENQUIRY, QUOTATION } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { quotationName } from './QuotationPreview.tsx';
import { QuotationMenu } from './QuotationMenu.tsx';
import { QuotationView } from './QuotationView.tsx';

const useQuotation = (id: string) => useQuery(orpc.quotations.get.queryOptions({ input: { id } }));

export const QuotationTitle = ({ contentId }: TRecordSlotProps) => (
  <PanelTitle
    query={useQuotation(contentId)}
    title={quotationName}
    status={(quotation) => quotation.status}
  />
);

/** The quotation with its enquiry, to edit, send, answer or book as the enquiry's tab does. */
const QuotationBody = ({ enquiryId, contentId }: { enquiryId: string; contentId: string }) => {
  const { t } = useTranslation('tms');
  const quotation = useQuotation(contentId);
  const enquiry = useQuery(orpc.enquiries.get.queryOptions({ input: { id: enquiryId } }));

  return (
    <Loaded query={enquiry}>
      {(loaded) => (
        <TabBody>
          <RecordDetails title={t('Enquiry')}>
            <Field label="Enquiry" icon={IconMessageQuestion}>
              <RecordLink contentType={ENQUIRY} contentId={loaded.id}>
                {[`E-${loaded.number}`, loaded.contactName].filter(Boolean).join(' · ')}
              </RecordLink>
            </Field>
          </RecordDetails>
          {quotation.data && <QuotationView quotation={quotation.data} enquiry={loaded} />}
        </TabBody>
      )}
    </Loaded>
  );
};

export const QuotationDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useQuotation(contentId)}>
    {(quotation) => <QuotationBody enquiryId={quotation.enquiryId} contentId={contentId} />}
  </Loaded>
);

export const QuotationActions = ({ contentId }: TRecordSlotProps) => {
  const { open } = useOpenRecord();
  const quotation = useQuotation(contentId).data;

  useForgetForm(QUOTATION, contentId);

  return quotation ? (
    <QuotationMenu
      quotation={quotation}
      onSelect={(id) => open({ contentType: QUOTATION, contentId: id })}
    />
  ) : null;
};
