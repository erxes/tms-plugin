import { useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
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

export const LeaveGuard = ({ dirty }: { dirty: boolean }) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const { confirm } = useConfirm();

  useEffect(() => {
    if (!dirty) return undefined;

    const warn = (event: BeforeUnloadEvent) => event.preventDefault();

    const hold = (event: MouseEvent) => {
      const path = leavingLink(event);

      if (!path) return;

      event.preventDefault();
      event.stopPropagation();
      void confirm({
        message: t('Leave without saving?'),
        options: {
          description: t('Your changes on this page will be lost.'),
          okLabel: t('Leave'),
          cancelLabel: t('stay-here', 'Stay'),
          variants: { ok: 'destructive' },
        },
      }).then(() => navigate(path));
    };

    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', hold, true);

    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', hold, true);
    };
  }, [dirty, confirm, navigate, t]);

  return null;
};
