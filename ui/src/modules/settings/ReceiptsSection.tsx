import { Form, ReceiptPrintSettings } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';
import { FormPage } from './FormPage.tsx';

/**
 * Settings › Receipts: how the bookings' eBarimt receipts print, with core's editor and a live
 * preview. Outside the settings form, as the editor saves on its own.
 */
export const ReceiptsSection = () => {
  const { t } = useTranslation('tms');

  return (
    <FormPage id="receipts">
      <Form.Section
        title={t('Receipts')}
        description={t(
          'E-barimt in erxes issues a receipt for each paid booking payment. Set how it prints: the paper, the parts and your text.',
        )}
      >
        <ReceiptPrintSettings plugin={PLUGIN} />
      </Form.Section>
    </FormPage>
  );
};
