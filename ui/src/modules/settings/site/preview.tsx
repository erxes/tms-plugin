import { IconEye } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Select } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CopyButton } from '~/components/CopyButton.tsx';
import { useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/**
 * A preview link at one of the website's addresses: a tab opens at once (one opened after the
 * call would be blocked) and goes to the preview; the link stays on the page to copy.
 */
export const usePreview = (channelId: string, origins: string[]) => {
  const [at, setAt] = useState(origins[0] ?? null);
  const [link, setLink] = useState<string | null>(null);
  const preview = useMutation(orpc.website.preview.mutationOptions(useChangeEffects([])));
  const origin = at && origins.includes(at) ? at : (origins[0] ?? null);

  return {
    origin,
    origins,
    pick: setAt,
    link,
    pending: preview.isPending,
    open: () => {
      if (!origin) return;

      const tab = window.open('about:blank', '_blank');

      // The website can't reach back into TMS through the tab.
      if (tab) tab.opener = null;

      preview.mutate(
        { channelId },
        {
          onSuccess: ({ token }) => {
            const url = `${origin}/site-preview?token=${encodeURIComponent(token)}`;

            setLink(url);

            if (tab) tab.location.href = url;
            else window.open(url, '_blank', 'noopener');
          },
          onError: () => tab?.close(),
        },
      );
    },
  };
};

type Preview = ReturnType<typeof usePreview>;

/** Preview, and with more than one address, which one to preview at. */
export const PreviewButton = ({ preview, disabled }: { preview: Preview; disabled: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-wrap gap-2">
      {preview.origins.length > 1 && (
        <Select
          value={preview.origin ?? ''}
          onValueChange={(value) => {
            if (typeof value === 'string') preview.pick(value);
          }}
        >
          <Select.Trigger aria-label={t('Preview at')} className="w-auto">
            <Select.Value>{(value: unknown) => String(value)}</Select.Value>
          </Select.Trigger>
          <Select.Content align="start">
            {preview.origins.map((origin) => (
              <Select.Item key={origin} value={origin}>
                {origin}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={disabled || !preview.origin || preview.pending}
        onClick={preview.open}
      >
        <IconEye />
        {t('Preview')}
      </Button>
    </div>
  );
};

/** The last preview link, for another browser or device, and what to do if it doesn't open. */
export const PreviewLink = ({ link }: { link: string | null }) => {
  const { t } = useTranslation('tms');

  if (!link) return null;

  return (
    <div className="flex flex-col gap-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">
          {t('Preview link at {{address}}, for one hour:', { address: new URL(link).host })}
        </span>
        <CopyButton value={link} variant="ghost" />
      </div>
      <p className="text-muted-foreground">
        {t(
          'If the page says “Unknown site”, the website server doesn’t answer this address yet. Ask whoever runs it to add the address, or preview at another one.',
        )}
      </p>
    </div>
  );
};
