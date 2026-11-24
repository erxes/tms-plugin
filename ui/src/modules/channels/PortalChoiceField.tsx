import { IconId, IconLetterCase, IconWorldWww } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Label, PanelFormRow, RadioGroup, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormTextarea, PickedInput, useError } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs } from '~/lib/api.ts';
import { orpc, PLUGIN } from '~/orpc.ts';

type Kind = 'new' | 'existing' | 'none';

/** What the member has picked so far; `name` null follows the channel's name. */
export interface PortalDraft {
  kind: Kind;
  portalId: string;
  name: string | null;
  origins: string;
}

export const NEW_PORTAL: PortalDraft = { kind: 'new', portalId: '', name: null, origins: '' };

type PortalChoice = Inputs['channels']['setPortal']['portal'];

/** The choice to send, or undefined for no portal yet. */
export const choiceOf = (draft: PortalDraft, channelName: string): PortalChoice | undefined => {
  if (draft.kind === 'existing') return { kind: 'existing', portalId: draft.portalId };

  if (draft.kind === 'none') return undefined;

  return {
    kind: 'new',
    name: draft.name ?? channelName,
    origins: draft.origins
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  };
};

/** The organisation's portals with their plugins, for members who manage channels. */
export const usePortals = () => {
  const { can } = useAccess();

  return useQuery({
    ...orpc.channels.portals.queryOptions({ input: {} }),
    enabled: can('tms.channel.manage'),
  });
};

/** A portal made in Settings › Portals with no channel on it yet, to pick from. */
const ExistingPortal = ({
  draft,
  currentId,
  onChange,
}: {
  draft: PortalDraft;
  currentId: string | null;
  onChange: (draft: PortalDraft) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const portals = usePortals();
  const error = useError('portalId');

  const free = (portals.data ?? []).filter(
    (portal) => portal.id !== currentId && !portal.plugins.includes(PLUGIN),
  );

  if (portals.isPending) {
    return <p className="text-xs text-muted-foreground">{t('Loading portals…')}</p>;
  }

  if (portals.error) return <ErrorText error={portals.error} />;

  if (!free.length) {
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'no-free-portal',
          'Each portal in Settings › Portals already has a sales channel. Make a new one here instead.',
        )}
      </p>
    );
  }

  return (
    <PanelFormRow label={t('Portal')} icon={IconId} htmlFor={id} required error={error}>
      <PickedInput name="portalId" value={draft.portalId} />
      <Select
        value={draft.portalId}
        onValueChange={(next) =>
          onChange({ ...draft, portalId: typeof next === 'string' ? next : '' })
        }
      >
        <Select.Trigger id={id} variant="bordered">
          <Select.Value placeholder={t('pick-portal', 'Pick a portal')}>
            {(current: unknown) => free.find((portal) => portal.id === current)?.name ?? ''}
          </Select.Value>
        </Select.Trigger>
        <Select.Content align="start">
          {free.map((portal) => (
            <Select.Item key={portal.id} value={portal.id} className="h-7">
              {portal.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </PanelFormRow>
  );
};

/** A new portal's name and web addresses: core's to edit afterwards, in Settings › Portals. */
const NewPortal = ({
  draft,
  channelName,
  onChange,
}: {
  draft: PortalDraft;
  channelName: string;
  onChange: (draft: PortalDraft) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconLetterCase}
        label={t('Portal name')}
        name="portalName"
        required
        maxLength={200}
        value={draft.name ?? channelName}
        onChange={(event) => onChange({ ...draft, name: event.target.value })}
      />
      <FormTextarea
        icon={IconWorldWww}
        label={t('Web addresses')}
        hint={t(
          'portal-origins-hint',
          'One per line, like https://tours.example.mn. Travellers sign in only there.',
        )}
        name="portalOrigins"
        rows={2}
        value={draft.origins}
        onChange={(event) => onChange({ ...draft, origins: event.target.value })}
      />
    </>
  );
};

/**
 * Where the channel's travellers sign in: a new portal, one made in Settings › Portals, or
 * (with `allowNone`) no portal yet. Inside a `SaveForm`, which checks the picked fields.
 */
export const PortalChoiceField = ({
  value,
  onChange,
  channelName,
  currentId = null,
  allowNone = false,
}: {
  value: PortalDraft;
  onChange: (draft: PortalDraft) => void;
  channelName: string;
  currentId?: string | null;
  allowNone?: boolean;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  const kinds: { kind: Kind; label: string }[] = [
    { kind: 'new', label: t('New portal') },
    { kind: 'existing', label: t('Existing portal') },
    ...(allowNone ? [{ kind: 'none' as const, label: t('No portal yet') }] : []),
  ];

  const pick = (kind: unknown) => {
    const next = kinds.find((option) => option.kind === kind);

    if (next) onChange({ ...value, kind: next.kind });
  };

  return (
    <>
      <PanelFormRow label={t('Portal')} icon={IconWorldWww}>
        <RadioGroup value={value.kind} aria-label={t('Portal')} onValueChange={pick}>
          {kinds.map((option) => (
            <div key={option.kind} className="flex items-center gap-2">
              <RadioGroup.Item id={`${id}-${option.kind}`} value={option.kind} />
              <Label htmlFor={`${id}-${option.kind}`} variant="plain">
                {option.label}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </PanelFormRow>
      {value.kind === 'new' && (
        <NewPortal draft={value} channelName={channelName} onChange={onChange} />
      )}
      {value.kind === 'existing' && (
        <ExistingPortal draft={value} currentId={currentId} onChange={onChange} />
      )}
      {value.kind === 'none' && (
        <p className="text-xs text-muted-foreground">
          {t(
            'no-portal-hint',
            "Travellers can't sign in and the website API has no portal keys until you pick one on the channel.",
          )}
        </p>
      )}
    </>
  );
};
