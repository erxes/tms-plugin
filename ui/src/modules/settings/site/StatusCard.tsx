import { IconAlertTriangle, IconRestore, IconWorldUpload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Badge, Button, Form, useConfirm } from 'erxes-ui';
import { useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { dateTime } from '~/lib/format.ts';
import { notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { Draft, SiteWebsite } from './draft.ts';
import { Gaps } from './Gaps.tsx';
import { PreviewButton, PreviewLink, usePreview } from './preview.tsx';

/** Featured tours visitors no longer see: taken off sale since the website chose them. */
const OffSale = ({ tours }: { tours: SiteWebsite['offSale'] }) => {
  const { t } = useTranslation('tms');

  if (!tours.length) return null;

  return (
    <Alert>
      <IconAlertTriangle />
      <Alert.Title>{t('Featured tours no longer on sale')}</Alert.Title>
      <Alert.Description>
        {t(
          'Visitors don’t see {{names}}. Take them off Featured tours below, or put them on sale on this channel again.',
          { names: tours.map((tour) => tour.name || t('A removed tour')).join(', ') },
        )}
      </Alert.Description>
    </Alert>
  );
};

const State = ({ website }: { website: SiteWebsite }) => {
  const { t } = useTranslation('tms');

  if (!website.published) return <Badge variant="muted">{t('Not published')}</Badge>;

  return website.changed ? (
    <Badge variant="warning">{t('Changes not published')}</Badge>
  ) : (
    <Badge variant="success">{t('Published')}</Badge>
  );
};

/** Publish the saved draft, or discard it, each once the member confirms. */
const useSteps = (website: SiteWebsite, onChange: (saved: SiteWebsite) => void) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const { channelId } = website;
  const keys = [orpc.website.key()];

  const landed = (title: string) => (saved: SiteWebsite) => {
    onChange(saved);
    notifySuccess(title);
  };

  const publish = useMutation(
    orpc.website.publish.mutationOptions(
      useChangeEffects(keys, landed(t('Published. Visitors see it within a minute.'))),
    ),
  );

  const discard = useMutation(
    orpc.website.discard.mutationOptions(useChangeEffects(keys, landed(t('Changes discarded')))),
  );

  return {
    pending: publish.isPending || discard.isPending,
    publish: async () => {
      await confirm({
        message: t('Publish the website? Visitors see these changes within a minute.'),
        options: { okLabel: t('Publish') },
      });
      publish.mutate({ channelId });
    },
    discard: async () => {
      await confirm({
        message: website.published
          ? t('Discard the changes? The draft goes back to what visitors see.')
          : t('Discard the changes? The draft goes back to a blank website.'),
        options: { okLabel: t('Discard'), variants: { ok: 'destructive' } },
      });
      discard.mutate({ channelId });
    },
  };
};

/**
 * Card 1: what visitors see, and the three steps from a saved draft: Preview it on the website,
 * Publish it to visitors, or Discard it back to what they see.
 */
export const StatusCard = ({
  website,
  origins,
  onChange,
}: {
  website: SiteWebsite;
  origins: string[];
  onChange: (saved: SiteWebsite) => void;
}) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const { isDirty } = useFormState<Draft>();
  const preview = usePreview(website.channelId, origins);
  const steps = useSteps(website, onChange);

  // A website never saved is blank: there is nothing yet to publish or discard.
  const waiting = website.changed && Boolean(website.updatedAt);
  const busy = isDirty || steps.pending;
  const publishNow = () => void steps.publish();
  const discardNow = () => void steps.discard();

  return (
    <Form.Section title={t('Website')} action={<State website={website} />}>
      <p className="text-sm">
        {website.published && website.publishedAt
          ? t('Visitors see the version published {{when}}.', {
              when: dateTime(website.publishedAt),
            })
          : t('Not published yet: visitors see the channel’s name and the default colours.')}
        {waiting && ` ${t('Your saved changes show only in a preview until you publish them.')}`}
      </p>
      <OffSale tours={website.offSale} />
      <Gaps channelId={website.channelId} />
      {isDirty && (
        <p className="text-sm text-muted-foreground">
          {t('Save your changes first to preview or publish them.')}
        </p>
      )}
      {!origins.length && (
        <p className="text-sm text-muted-foreground">
          {t('Preview opens once the website has an address: see Web addresses below.')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <PreviewButton preview={preview} disabled={busy || readOnly} />
        {can('tms.channel.publish') && (
          <Button type="button" disabled={busy || !waiting || readOnly} onClick={publishNow}>
            <IconWorldUpload />
            {t('Publish')}
          </Button>
        )}
        {waiting && (
          <Button type="button" variant="ghost" disabled={busy || readOnly} onClick={discardNow}>
            <IconRestore />
            {t('Discard changes')}
          </Button>
        )}
      </div>
      <PreviewLink link={preview.link} />
      {!can('tms.channel.publish') && (
        <p className="text-sm text-muted-foreground">
          {t('A member who may list tours on channels publishes the website.')}
        </p>
      )}
    </Form.Section>
  );
};
