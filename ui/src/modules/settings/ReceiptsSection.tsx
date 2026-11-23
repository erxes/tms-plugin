import { IconExternalLink } from '@tabler/icons-react';
import { buttonVariants, Form, ReceiptPrintSettings } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PLUGIN } from '~/orpc.ts';
import { SectionAnchor } from './SectionAnchor.tsx';

/** Core's eBarimt integration, which issues the bookings' receipts. */
const EBARIMT_PATH = '/settings/integrations/ebarimt';

/**
 * Settings › Receipts: how the bookings' eBarimt receipts print, with core's editor and a live
 * preview. Outside the settings form, as the editor saves on its own.
 */
export const ReceiptsSection = () => {
  const { t } = useTranslation('tms');

  return (
    <SectionAnchor id="receipts">
      <Form.Section
        title={t('Receipts')}
        description={t(
          'E-barimt in erxes issues a receipt for each paid booking payment. Set how it prints: the paper, the parts and your text.',
        )}
        action={
          <Link to={EBARIMT_PATH} className={buttonVariants({ variant: 'outline' })}>
            <IconExternalLink />
            {t('Set up e-barimt')}
          </Link>
        }
      >
        <ReceiptPrintSettings plugin={PLUGIN} />
      </Form.Section>
    </SectionAnchor>
  );
};
