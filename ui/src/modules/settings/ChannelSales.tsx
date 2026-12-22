import { useMutation } from '@tanstack/react-query';
import { Form, Skeleton, Switch } from 'erxes-ui';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useChannelOptions } from '@/channels/useChannel.ts';
import { LeaveGuard } from '~/components/LeaveGuard.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { draftOf, TermsFields, termsOf, termsProblem } from '~/components/PaymentTerms.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Channel } from '~/lib/api.ts';
import { notifyInvalid, notifySuccess, useChangeEffects } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useChannelDirty } from './SettingsLayout.tsx';
import { currencyOf, type Settings } from './values.ts';

const values = (channel: Channel, settings: Settings) => ({
  own: Boolean(channel.paymentTerms),
  terms: draftOf(
    channel.paymentTerms ?? settings.paymentTerms,
    currencyOf(settings.defaultCurrency),
  ),
});

const useChannelTerms = (channel: Channel, settings: Settings) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const editable = can('tms.channel.manage') && !readOnly;
  const currency = currencyOf(settings.defaultCurrency);
  const form = useForm({ defaultValues: values(channel, settings), disabled: !editable });
  const own = useWatch({ control: form.control, name: 'own' });

  useChannelDirty(form.formState.isDirty);

  const update = useMutation(
    orpc.channels.update.mutationOptions(
      useChangeEffects([orpc.channels.key()], (saved: Channel) => {
        form.reset(values(saved, settings));
        notifySuccess(t('Settings saved'));
      }),
    ),
  );

  const submit = form.handleSubmit(
    (data) =>
      update.mutate({
        id: channel.id,
        paymentTerms: data.own ? termsOf(data.terms, currency) : null,
      }),
    notifyInvalid,
  );

  return { form, own, submit, editable, currency, saving: update.isPending };
};

const ChannelTerms = ({ channel, settings }: { channel: Channel; settings: Settings }) => {
  const { t } = useTranslation('tms');
  const { form, own, submit, editable, currency, saving } = useChannelTerms(channel, settings);

  return (
    <Form {...form}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void submit(event)}>
        <Form.Section
          title={channel.name}
          description={t(
            'Channel terms take priority over tour terms. Choose All channels to edit the shared sales settings.',
          )}
        >
          <div className="flex flex-col gap-4">
            <Form.Field
              control={form.control}
              name="own"
              render={({ field }) => (
                <Form.Item className="flex items-center justify-between">
                  <Form.Label>{t('Use own settings')}</Form.Label>
                  <Form.Control>
                    <Switch
                      checked={field.value}
                      disabled={field.disabled}
                      onCheckedChange={field.onChange}
                    />
                  </Form.Control>
                </Form.Item>
              )}
            />
            <Form.Field
              control={form.control}
              name="terms"
              rules={{ validate: (draft) => !own || (termsProblem(draft, currency, t) ?? true) }}
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>{t('Payment terms')}</Form.Label>
                  <fieldset disabled={!own || !editable} className="contents">
                    <TermsFields
                      draft={own ? field.value : draftOf(settings.paymentTerms, currency)}
                      currency={currency}
                      inputRef={field.ref}
                      onChange={field.onChange}
                    />
                  </fieldset>
                  {!own && (
                    <Form.Description>
                      {t('Shared terms apply unless the tour has its own.')}
                    </Form.Description>
                  )}
                  <Form.Message />
                </Form.Item>
              )}
            />
          </div>
        </Form.Section>
        {editable && <Form.SaveBar saving={saving} saveLabel={t('Save settings')} />}
        <LeaveGuard dirty={form.formState.isDirty} />
      </form>
    </Form>
  );
};

export const ChannelSales = ({ settings }: { settings: Settings }) => {
  const { channel, error } = useChannelOptions();

  if (error) return <ErrorText error={error} />;

  return channel ? (
    <ChannelTerms key={channel.id} channel={channel} settings={settings} />
  ) : (
    <Skeleton className="h-64 w-full" />
  );
};
