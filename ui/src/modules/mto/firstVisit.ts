import { useQuery } from '@tanstack/react-query';
import { storedFamily, useHostSession } from 'erxes-ui';
import { useAtom } from 'jotai';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { useAccess } from '~/lib/access.tsx';
import { orpc, PLUGIN } from '~/orpc.ts';
import { codeOf, MTO_REGISTRATION_PATH, mtoLanguage, useLocks } from './membership.ts';

/** Whether a member's first visit to Tours was handled, under `<orgId>:<userId>`. */
const firstVisitState = storedFamily({
  key: 'tms:mto-first-visit',
  schema: z.boolean(),
  initial: false,
});

const START = `/${PLUGIN}`;

/**
 * The first time a member who may fill the MTO registration opens Tours in a workspace connected
 * to MTO, at its start page, they land on the registration while it is not sent yet. It happens
 * once per organisation and member, and never from a deep link. `home` is the usual start page.
 */
export const useMtoFirstVisit = (home: string) => {
  const session = useHostSession();
  const { can } = useAccess();
  const { mtoConnected } = useLocks();
  const { i18n } = useTranslation('tms');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [openedAtStart] = useState(() => pathname.replace(/\/+$/, '') === START);
  const visitor = session ? `${session.organization.id}:${session.user.id}` : '';
  const [handled, setHandled] = useAtom(firstVisitState(visitor));
  const deciding = Boolean(visitor) && !handled && mtoConnected && can('tms.mto.register');

  const registration = useQuery({
    ...orpc.mto.registration.queryOptions({ input: { language: mtoLanguage(i18n.language) } }),
    enabled: deciding && openedAtStart,
    retry: false,
  });

  const notStarted = codeOf(registration.error) === 'NO_REGISTRATION';
  const unsent = notStarted || registration.data?.registration.status === 'draft';
  const known = !openedAtStart || notStarted || registration.data !== undefined;
  const stillAtStart = pathname.replace(/\/+$/, '') === START || pathname === home;

  useEffect(() => {
    if (!deciding || !known) return;

    setHandled(true);

    if (openedAtStart && stillAtStart && unsent) {
      void navigate(MTO_REGISTRATION_PATH, { replace: true });
    }
  }, [deciding, known, navigate, openedAtStart, setHandled, stillAtStart, unsent]);
};
