import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Form, Skeleton, toast, useConfirm } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Channel } from '~/lib/api.ts';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { ChannelPicker } from '@/settings/ChannelPicker.tsx';
import { NoChannels, useWebChannel } from '@/settings/website/channels.tsx';
import { BrandCard, ContactCard, FooterCard, HomeCard, LanguagesCard } from './cards.tsx';
import { DomainsCard } from './DomainsCard.tsx';
import type { Draft, SiteWebsite } from './draft.ts';
import { StatusCard } from './StatusCard.tsx';

/**
 * One channel's website: Save keeps the draft, which visitors never see; Preview shows it on the
 * website to the member alone; Publish makes it what visitors see.
 */
const WebsiteForm = ({
  website,
  channels,
  pick,
}: {
  website: SiteWebsite;
  channels: Channel[];
  pick: (channelId: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const { readOnly } = useAccess();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();
  const { channelId } = website;
  const form = useForm<Draft>({ defaultValues: website.draft, disabled: readOnly });
  const choices = useQuery(orpc.website.choices.queryOptions({ input: { channelId } }));
  const domains = useQuery(orpc.website.domains.queryOptions({ input: { channelId } }));

  // What the API answered is the website now: the form starts again from its draft.
  const landed = (saved: SiteWebsite) => {
    queryClient.setQueryData(orpc.website.get.queryKey({ input: { channelId } }), saved);
    form.reset(saved.draft);
  };

  const save = useMutation(
    orpc.website.save.mutationOptions(
      useAfterChange([orpc.website.key()], (saved: SiteWebsite) => {
        landed(saved);
        toast({ title: t('Website draft saved. Preview it, then publish.') });
      }),
    ),
  );

  // Another channel's website replaces this form: unsaved changes are asked about first.
  const switchTo = async (next: string) => {
    if (form.formState.isDirty) {
      await confirm({ message: t('Leave without saving?'), options: { okLabel: t('Leave') } });
    }

    pick(next);
  };

  return (
    <Form {...form}>
      <ChannelPicker
        channels={channels}
        value={channelId}
        onChange={(next) => void switchTo(next)}
      />
      <form
        className="flex min-w-0 flex-col gap-4"
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((draft) => save.mutate({ channelId, draft }))(event)
        }
      >
        <StatusCard website={website} origins={domains.data?.origins ?? []} onChange={landed} />
        <BrandCard />
        <HomeCard choices={choices.data} offSale={website.offSale} />
        <ContactCard />
        <LanguagesCard />
        <FooterCard />
        <DomainsCard domains={domains.data} channelId={channelId} />
        {!readOnly && <Form.SaveBar saving={save.isPending} saveLabel={t('Save draft')} />}
        <LeaveGuard dirty={form.formState.isDirty} />
      </form>
    </Form>
  );
};

/** Settings › Website, for one sales channel at a time (`?channel=<id>`). */
export const SiteSettings = () => {
  const choice = useWebChannel();
  const channelId = choice.state === 'ready' ? choice.channel.id : '';

  const website = useQuery({
    ...orpc.website.get.queryOptions({ input: { channelId } }),
    enabled: Boolean(channelId),
  });

  if (choice.state === 'failed') return <ErrorText error={choice.error} />;

  if (choice.state === 'none') return <NoChannels />;

  if (choice.state === 'loading') return <Skeleton className="h-64 w-full" />;

  if (website.data) {
    return (
      <WebsiteForm
        key={channelId}
        website={website.data}
        channels={choice.channels}
        pick={choice.pick}
      />
    );
  }

  return (
    <>
      <ChannelPicker channels={choice.channels} value={channelId} onChange={choice.pick} />
      {website.error ? <ErrorText error={website.error} /> : <Skeleton className="h-64 w-full" />}
    </>
  );
};
