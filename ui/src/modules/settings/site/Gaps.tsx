import { IconAlertTriangle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Alert } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import type { Draft } from './draft.ts';

type Readiness = Outputs['website']['readiness'];

type TFunction = ReturnType<typeof useTranslation>['t'];

/** Tours named in a warning before the rest are counted. */
const NAMED = 3;

/** What the draft itself leaves out: a way to reach the company, and its booking policy. */
const draftGaps = (draft: Pick<Draft, 'email' | 'phone' | 'address' | 'legal'>, t: TFunction) => [
  ...(draft.email.trim() || draft.phone.trim() || draft.address.mn.trim() || draft.address.en.trim()
    ? []
    : [t('No email, phone or address: booking pages say the company hasn’t given one.')]),
  ...(draft.legal.booking.trim() || draft.legal.terms.trim()
    ? []
    : [t('No booking policy or terms page: checkout says none is published.')]),
];

const policyGap = (tours: Readiness['toursWithoutPolicy'], t: TFunction) => {
  if (!tours.length) return [];

  const names = tours.slice(0, NAMED).map((tour) => tour.name);
  const more = tours.length - names.length;

  return [
    t(
      'Sold with no cancellation policy: {{names}}. Set one on each tour, or a company default in Settings › Refunds.',
      {
        names: more
          ? `${names.join(', ')} ${t('and {{count}} more', { count: more })}`
          : names.join(', '),
      },
    ),
  ];
};

/** Sign-in as the channel's portal in core has it; nothing when the channel has no portal yet. */
const signInGaps = (ready: Readiness, t: TFunction) => {
  if (!ready.portalId) return [];

  if (!ready.portalAnswered)
    return [t('Core didn’t answer for the portal, so sign-in wasn’t checked.')];

  if (!ready.emailSignIn && !ready.phoneSignIn) {
    return [
      t(
        'The portal has no sign-in on: travellers can book as guests only. Turn on email or phone sign-in in core’s Settings › Portals.',
      ),
    ];
  }

  return [
    ...(ready.emailSignIn && !ready.mailConnection
      ? [
          t(
            'Email codes go through Organization email: check it is set up in core, or pick a Mail service connection for the portal.',
          ),
        ]
      : []),
    ...(ready.phoneSignIn && ready.phoneDelivery === 'none'
      ? [
          t(
            'Phone sign-in is on, but the portal neither texts codes nor takes a texted one: no phone code reaches anyone.',
          ),
        ]
      : []),
    ...(ready.phoneSignIn && ready.phoneDelivery === 'text' && !ready.smsConnection
      ? [
          t(
            'Phone codes are texted through the organisation’s oldest SMS connection: check one is connected.',
          ),
        ]
      : []),
  ];
};

/** What the channel lacks beyond the draft: a way to pay, cancellation policies and sign-in. */
const readinessGaps = (ready: Readiness | undefined, t: TFunction) =>
  ready
    ? [
        ...(ready.gateways || ready.bankTransfer
          ? []
          : [
              t(
                'No way to pay on the website: add a payment account or a bank account in Settings › Payments.',
              ),
            ]),
        ...policyGap(ready.toursWithoutPolicy, t),
        ...signInGaps(ready, t),
      ]
    : [];

/**
 * What travellers will miss on the channel's website, so the member can fill it in. It never
 * blocks publishing: the website says what is missing rather than inventing it.
 */
export const Gaps = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Draft>();

  const [email, phone, address, legal] = useWatch({
    control,
    name: ['email', 'phone', 'address', 'legal'],
  });

  const readiness = useQuery(orpc.website.readiness.queryOptions({ input: { channelId } }));

  const gaps = [
    ...draftGaps({ email, phone, address, legal }, t),
    ...readinessGaps(readiness.data, t),
  ];

  if (!gaps.length) return null;

  return (
    <Alert>
      <IconAlertTriangle />
      <Alert.Title>{t('Travellers will miss')}</Alert.Title>
      <Alert.Description>
        <ul className="list-disc ps-4">
          {gaps.map((gap) => (
            <li key={gap}>{gap}</li>
          ))}
        </ul>
      </Alert.Description>
    </Alert>
  );
};
