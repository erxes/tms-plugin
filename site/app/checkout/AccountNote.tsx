import { UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router';

/**
 * Whose the booking will be: the signed-in traveller's account, or this browser's. Signing in
 * from here comes back to the checkout with everything kept: the seats held and the names typed.
 */
export const AccountNote = ({
  language,
  traveller,
}: {
  language: string;
  traveller: { name: string } | null;
}) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();

  return (
    <p className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl bg-sunken px-4 py-3 text-sm">
      <UserRound aria-hidden className="size-4 shrink-0 text-brand-ink" />
      {traveller ? (
        t('Signed in as {{name}}: this booking goes into your account.', { name: traveller.name })
      ) : (
        <>
          {t('Have an account?')}{' '}
          <Link
            to={`/${language}/sign-in?${new URLSearchParams({ next: pathname })}`}
            className="font-medium text-brand-ink underline underline-offset-4"
          >
            {t('Sign in to keep this booking in it')}
          </Link>
        </>
      )}
    </p>
  );
};
