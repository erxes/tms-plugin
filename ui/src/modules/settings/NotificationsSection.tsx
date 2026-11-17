import { memberQueries, orpc as coreOrpc } from '@erxes/core-contract/client';
import { IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  Form,
  LookupPicker,
  Popover,
  Switch,
  useMemberOptions,
  useMembersById,
} from 'erxes-ui';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SectionAnchor, useDisabled } from './SectionAnchor.tsx';
import type { NoticeKey, NoticeRule, Values } from './values.ts';

interface Meta {
  label: string;
  hint: string;
  responsible?: string;
}

const META: Record<NoticeKey, Meta> = {
  'tms.booking.created': {
    label: 'New booking',
    hint: 'Made online, by a sales channel or by staff.',
    responsible: 'Who made the booking',
  },
  'tms.booking.confirmed': {
    label: 'Booking confirmed',
    hint: 'A booking is confirmed.',
    responsible: 'Who made the booking',
  },
  'tms.booking.cancelled': {
    label: 'Booking cancelled',
    hint: 'One booking is cancelled. A cancelled departure sends its own notice instead.',
    responsible: 'Who made the booking',
  },
  'tms.booking.paid': {
    label: 'Paid in full',
    hint: 'The last payment for a booking comes in.',
    responsible: 'Who made the booking',
  },
  'tms.booking.moved': {
    label: 'Booking moved',
    hint: 'A booking moves to another departure.',
    responsible: 'Who made the booking',
  },
  'tms.departure.almost_full': {
    label: 'Almost full',
    hint: 'Only a few seats are left unconfirmed: 10% or 2, whichever is more.',
  },
  'tms.departure.sold_out': { label: 'Sold out', hint: 'Every seat is confirmed.' },
  'tms.departure.rescheduled': {
    label: 'Rescheduled',
    hint: 'A departure gets new dates.',
    responsible: 'Its guides and drivers',
  },
  'tms.departure.cancelled': {
    label: 'Departure cancelled',
    hint: 'A departure is cancelled with all its bookings.',
    responsible: 'Its guides and drivers',
  },
  'tms.task.assigned': {
    label: 'Task given',
    hint: 'Someone is given a task on a departure.',
    responsible: 'The person given the task',
  },
  'tms.resource.assigned': {
    label: 'Put on a departure',
    hint: 'A guide, driver or staff member is put on a departure.',
    responsible: 'The person put on it',
  },
  'tms.cost.actual_recorded': {
    label: 'Cost to approve',
    hint: 'An actual cost is entered and waits for approval.',
  },
};

const GROUPS: { title: string; notices: NoticeKey[] }[] = [
  {
    title: 'Bookings',
    notices: [
      'tms.booking.created',
      'tms.booking.confirmed',
      'tms.booking.cancelled',
      'tms.booking.paid',
      'tms.booking.moved',
    ],
  },
  {
    title: 'Departures',
    notices: [
      'tms.departure.almost_full',
      'tms.departure.sold_out',
      'tms.departure.rescheduled',
      'tms.departure.cancelled',
    ],
  },
  {
    title: 'Operations',
    notices: ['tms.task.assigned', 'tms.resource.assigned', 'tms.cost.actual_recorded'],
  },
];

const useRoles = () => {
  const roles = useQuery(coreOrpc.roles.list.queryOptions());

  return roles.data?.data ?? [];
};

const useSummary = (rule: NoticeRule) => {
  const { t } = useTranslation('tms');
  const roles = useRoles();
  const members = useMembersById(rule.userIds, memberQueries);
  const meta = META[rule.notice];

  const parts = [
    ...rule.roles.map((key) => roles.find((role) => role.key === key)?.name ?? key),
    ...rule.userIds.map((id) => {
      const member = members.get(id);

      return member?.fullName || member?.email || t('a member');
    }),
    ...(rule.responsible && meta.responsible ? [t(meta.responsible).toLowerCase()] : []),
  ];

  return parts.length ? parts.join(', ') : t('No one');
};

const Recipients = ({
  rule,
  disabled,
  onChange,
}: {
  rule: NoticeRule;
  disabled: boolean;
  onChange: (next: NoticeRule) => void;
}) => {
  const { t } = useTranslation('tms');
  const roles = useRoles();
  const members = useMemberOptions(memberQueries, true, rule.userIds);
  const summary = useSummary(rule);
  const meta = META[rule.notice];

  return (
    <Popover>
      <Popover.Trigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="max-w-full justify-start sm:w-60"
          />
        }
      >
        <IconUsers />
        <span className="sr-only">
          {t('Who gets {{notice}}:', { notice: t(meta.label).toLowerCase() })}
        </span>
        <span className="truncate">{summary}</span>
      </Popover.Trigger>
      <Popover.Content align="end" className="w-80">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{t('Roles')}</p>
            {roles.map((role) => (
              <label key={role.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={rule.roles.includes(role.key)}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...rule,
                      roles: checked
                        ? roles
                            .map(({ key }) => key)
                            .filter((key) => key === role.key || rule.roles.includes(key))
                        : rule.roles.filter((key) => key !== role.key),
                    })
                  }
                />
                {role.name}
              </label>
            ))}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">{t('People')}</p>
            <LookupPicker
              lookup={members}
              value={rule.userIds}
              multiple
              placeholder={t('Add team members')}
              onValueChange={(userIds) => onChange({ ...rule, userIds })}
            />
          </div>
          {meta.responsible && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={rule.responsible}
                onCheckedChange={(checked) => onChange({ ...rule, responsible: checked })}
              />
              {t(meta.responsible)}
            </label>
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
};

const Row = ({
  rule,
  disabled,
  onChange,
}: {
  rule: NoticeRule;
  disabled: boolean;
  onChange: (next: NoticeRule) => void;
}) => {
  const { t } = useTranslation('tms');
  const meta = META[rule.notice];
  const id = useId();

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Switch
          id={id}
          checked={rule.on}
          disabled={disabled}
          onCheckedChange={(on) => onChange({ ...rule, on })}
          className="mt-0.5"
        />
        <div className="flex min-w-0 flex-col">
          <label htmlFor={id} className="text-sm font-medium">
            {t(meta.label)}
          </label>
          <span className="text-xs text-muted-foreground">{t(meta.hint)}</span>
        </div>
      </div>
      <div className="pl-12 sm:pl-0">
        <Recipients rule={rule} disabled={disabled || !rule.on} onChange={onChange} />
      </div>
    </li>
  );
};

export const NotificationsSection = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <SectionAnchor id="notifications">
      <Form.Section
        title={t('Notifications')}
        description={t(
          'Who on the team hears about what, in erxes. Each person can also get them by email in their own notification settings.',
        )}
      >
        <Form.Field
          control={control}
          name="notifications"
          render={({ field }) => {
            const change = (next: NoticeRule) =>
              field.onChange(
                field.value.map((rule) => (rule.notice === next.notice ? next : rule)),
              );

            return (
              <div className="flex flex-col gap-4">
                {GROUPS.map((group) => (
                  <div key={group.title} className="flex flex-col">
                    <p className="text-xs font-medium uppercase text-muted-foreground">
                      {t(group.title)}
                    </p>
                    <ul className="divide-y">
                      {group.notices.flatMap((notice) => {
                        const rule = field.value.find((row) => row.notice === notice);

                        return rule
                          ? [<Row key={notice} rule={rule} disabled={disabled} onChange={change} />]
                          : [];
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            );
          }}
        />
      </Form.Section>
    </SectionAnchor>
  );
};
