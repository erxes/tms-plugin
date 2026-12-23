import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, toast, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Loaded } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export const useGuestAccess = (id: string) =>
  useQuery(orpc.bookings.guestAccess.queryOptions({ input: { id } }));

type Access = NonNullable<ReturnType<typeof useGuestAccess>['data']>;

export const hasGuestKey = ({ state }: Access) => state === 'active' || state === 'expired';

export const GuestAccessState = ({ id, access }: { id: string; access: Access }) => {
  const { t } = useTranslation('tms');
  const { readOnly } = useAccess();
  const { confirm } = useConfirm();
  const { keyId } = access;

  const revoke = useMutation(
    orpc.bookings.revokeGuestKey.mutationOptions(
      useChangeEffects([orpc.bookings.guestAccess.key()], ({ revoked }: { revoked: boolean }) => {
        if (revoked) notifySuccess(t('Booking access revoked'));
        else {
          toast({
            variant: 'warning',
            title: t('Booking access changed. Review the current access before revoking.'),
          });
        }
      }),
    ),
  );

  const hasRecovery = access.state === 'recovery' || access.state === 'recovery_expired';
  const action = hasRecovery ? t('Revoke recovery code') : t('Revoke guest access');

  const states = {
    none: t('This booking has no guest key.'),
    active: t('Guest access is active on the original browser.'),
    expired: t('Guest access has expired. Revoke the old key before issuing a recovery code.'),
    revoked: t('Guest access was revoked. The original browser can no longer use it.'),
    recovery: t('An office recovery code is waiting to be used.'),
    recovery_expired: t('The office recovery code has expired.'),
    owned: t('This booking belongs to a verified online account.'),
  };

  return (
    <div className="flex flex-col items-start gap-2 text-sm">
      <output>{states[access.state]}</output>
      {access.state !== 'owned' && !access.portalId && (
        <p>{t('Office recovery requires an active portal on this booking’s channel.')}</p>
      )}
      {access.portalId && (access.state === 'none' || access.state === 'revoked') && (
        <p>{t('Office recovery can proceed after you verify the traveller and portal account.')}</p>
      )}
      {!readOnly && keyId && (
        <Button
          variant="outline"
          disabled={revoke.isPending}
          onClick={() =>
            void confirm({
              message: hasRecovery ? t('Revoke this recovery code?') : t('Revoke guest access?'),
              options: {
                description: hasRecovery
                  ? t('The traveller will no longer be able to use the current recovery code.')
                  : t(
                      'The original browser will lose guest access to this booking. You can then verify the traveller and issue a recovery code.',
                    ),
                okLabel: action,
                variants: { ok: 'destructive' },
              },
            }).then(() => revoke.mutate({ id, expectedKeyId: keyId }))
          }
        >
          {action}
        </Button>
      )}
    </div>
  );
};

export const BookingGuestAccess = ({ id }: { id: string }) => {
  const { t } = useTranslation('tms');
  const access = useGuestAccess(id);

  return (
    <PanelSection title={t('Guest access')}>
      <Loaded query={access}>{(data) => <GuestAccessState id={id} access={data} />}</Loaded>
    </PanelSection>
  );
};
