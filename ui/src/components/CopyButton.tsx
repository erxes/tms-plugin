import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { notifySuccess } from '~/lib/mutate.ts';

/** Copies `value` to the clipboard and says so. */
export const CopyButton = ({ value, variant }: { value: string; variant?: 'ghost' }) => {
  const { t } = useTranslation('tms');

  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(value),
    onSuccess: () => notifySuccess(t('Copied')),
    onError: () => {
      toast({
        variant: 'destructive',
        title: t('Could not copy. Select the text and copy it manually.'),
      });
    },
  });

  return (
    <Button
      size="sm"
      variant={variant}
      type="button"
      disabled={copy.isPending}
      onClick={() => copy.mutate()}
    >
      {t('Copy')}
    </Button>
  );
};
