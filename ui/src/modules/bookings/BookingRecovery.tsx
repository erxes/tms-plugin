import {
  contactQueries,
  contactSearchQueries,
  orpc as coreOrpc,
} from '@erxes/core-contract/client';
import { IconFingerprint } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ContactRelationInput, PanelSection, usePermissionCheck } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput } from '~/components/Forms.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { BookingDetail } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { GuestAccessState, hasGuestKey, useGuestAccess } from './BookingGuestAccess.tsx';

const IssuedCode = ({
  code,
  expiresAt,
  onDone,
}: {
  code: string;
  expiresAt: Date;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-2">
      <p>
        {t(
          'Give this code privately to the verified traveller. Ask them to sign in to the account you verified and enter the code under My bookings on this channel’s website.',
        )}
      </p>
      <output className="break-all font-mono">{code}</output>
      <p>{t('Code expires {{time}}', { time: dateTime(expiresAt) })}</p>
      <Button variant="outline" className="self-start" onClick={onDone}>
        {t('Done')}
      </Button>
    </div>
  );
};

const useIssueCode = (id: string) => {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.bookings.issueRecovery.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: orpc.bookings.guestAccess.key({ input: { id } }),
        });
      },
    }),
  );
};

const IssueCode = ({
  id,
  portalId,
  onDone,
}: {
  id: string;
  portalId: string;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [customerId, setCustomerId] = useState<string>();
  const issue = useIssueCode(id);

  const accounts = useQuery(
    coreOrpc.customerAccounts.list.queryOptions({
      input: customerId ? { customerId } : skipToken,
    }),
  );

  const account = accounts.isSuccess
    ? accounts.data.data.find((row) => row.portalId === portalId)
    : undefined;

  if (issue.data) return <IssuedCode {...issue.data} onDone={onDone} />;

  return (
    <SaveForm
      save={(form) => {
        if (form.get('verified') !== 'on' || !account) return;
        issue.mutate({
          id,
          customerId: account.customerId,
          expectedPortalId: portalId,
          verificationReference: text(form, 'verificationReference'),
          verified: true,
        });
      }}
      pending={issue.isPending}
      error={issue.error}
      submit={t('Issue recovery code')}
      onCancel={onDone}
    >
      <p>
        {t(
          'Check the original booking and verify the traveller through your office procedure. Confirm the customer record for their account on this booking’s portal.',
        )}
      </p>
      <fieldset className="min-w-0">
        <legend className="text-sm font-medium">{t('Verified portal account')}</legend>
        <ContactRelationInput
          kind="customer"
          value={customerId ? [customerId] : []}
          contacts={contactQueries}
          contactSearch={contactSearchQueries}
          multiple={false}
          scope={`tms-recovery-${id}`}
          onValueChange={([selected]) => setCustomerId(selected)}
        />
        {customerId && (
          <output className="text-sm">
            {account
              ? t('Account on {{portal}}', { portal: account.portalName })
              : accounts.isError
                ? t('Could not check the selected customer’s portal account.')
                : accounts.isPending
                  ? t('Checking the selected customer’s portal account…')
                  : t('This customer has no account on the booking’s portal.')}
          </output>
        )}
      </fieldset>
      <FormInput
        name="verificationReference"
        icon={IconFingerprint}
        label={t('Verification case reference')}
        hint={t('Use an internal case reference without personal information.')}
        required
      />
      <label className="flex items-start gap-2 text-sm">
        <input key={customerId} type="checkbox" name="verified" required disabled={!account} />
        {t('I verified this traveller, booking and portal account.')}
      </label>
    </SaveForm>
  );
};

export const BookingRecovery = ({
  booking,
  onDone,
}: {
  booking: BookingDetail;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { hasActionPermission } = usePermissionCheck();
  const access = useGuestAccess(booking.id);
  const canViewContacts = hasActionPermission('contacts.view');

  return (
    <PanelSection title={t('Recover booking {{number}}', { number: booking.number })}>
      <Loaded query={access}>
        {(data) => (
          <>
            <GuestAccessState id={booking.id} access={data} />
            {data.portalId &&
            data.state !== 'owned' &&
            !hasGuestKey(data) &&
            !readOnly &&
            can('tms.booking.manage') &&
            canViewContacts ? (
              <IssueCode id={booking.id} portalId={data.portalId} onDone={onDone} />
            ) : (
              <>
                {!canViewContacts && (
                  <p>
                    {t(
                      'A staff member with permission to view contacts must verify the portal account.',
                    )}
                  </p>
                )}
                <Button variant="outline" onClick={onDone}>
                  {t('Back')}
                </Button>
              </>
            )}
          </>
        )}
      </Loaded>
    </PanelSection>
  );
};
