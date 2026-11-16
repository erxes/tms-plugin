import { AlertDialog } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

const leavingLink = (event: MouseEvent) => {
  if (event.defaultPrevented || event.button !== 0) return null;

  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;

  if (!(event.target instanceof Element)) return null;

  const link = event.target.closest('a[href]');

  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self')) return null;

  const url = new URL(link.href, window.location.href);

  if (url.origin !== window.location.origin) return null;

  const path = `${url.pathname}${url.search}${url.hash}`;

  return url.pathname === window.location.pathname ? null : path;
};

/**
 * While `dirty`, asks before the page closes or a link leads away, so unsaved
 * changes aren't lost by accident.
 */
export const LeaveGuard = ({ dirty }: { dirty: boolean }) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return undefined;

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();

    const hold = (event: MouseEvent) => {
      const path = leavingLink(event);

      if (!path) return;

      event.preventDefault();
      event.stopPropagation();
      setLeaving(path);
    };

    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', hold, true);

    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', hold, true);
    };
  }, [dirty]);

  return (
    <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
      <AlertDialog.Content>
        <AlertDialog.Header>
          <AlertDialog.Title>{t('Leave without saving?')}</AlertDialog.Title>
          <AlertDialog.Description>
            {t('Your changes on this page will be lost.')}
          </AlertDialog.Description>
        </AlertDialog.Header>
        <AlertDialog.Footer>
          <AlertDialog.Cancel>{t('Stay')}</AlertDialog.Cancel>
          <AlertDialog.Action
            variant="destructive"
            onClick={() => {
              if (leaving) void navigate(leaving);
            }}
          >
            {t('Leave')}
          </AlertDialog.Action>
        </AlertDialog.Footer>
      </AlertDialog.Content>
    </AlertDialog>
  );
};
