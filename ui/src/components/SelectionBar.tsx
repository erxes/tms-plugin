import { type Icon, IconDownload } from '@tabler/icons-react';
import { Button, CommandBar, RecordTable, Separator } from 'erxes-ui';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { type Cell, downloadCsv } from '~/lib/csv.ts';

export interface BulkAction<T> {
  /** English source text. */
  label: string;
  icon: Icon;
  /** Runs on the ticked rows; calls `done` once it lands, which clears the ticks. */
  run: (rows: T[], done: () => void) => void;
  destructive?: boolean;
}

/** The ticked rows as a CSV file: its name, the English column titles and one line per row. */
export interface BulkCsv<T> {
  name: string;
  header: string[];
  line: (row: T) => Cell[];
}

/** Actions on the ticked rows of a list, at the bottom of the screen, as on core's lists. */
export const SelectionBar = <T extends { id: string }>({
  rows,
  csv,
  actions = [],
}: {
  rows: T[];
  csv?: BulkCsv<T>;
  actions?: BulkAction<T>[];
}) => {
  const { t } = useTranslation('tms');
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const selected = rows.filter((row) => selection[row.id]);
  const clear = () => table.resetRowSelection(true);

  return (
    <CommandBar open={selected.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={clear}>
          {t('{{total}} selected', { total: selected.length })}
        </CommandBar.Value>
        {csv && (
          <>
            <Separator.Inline />
            <Button
              variant="secondary"
              onClick={() =>
                downloadCsv(
                  csv.name,
                  csv.header.map((title) => t(title)),
                  selected.map(csv.line),
                )
              }
            >
              <IconDownload />
              {t('Export CSV')}
            </Button>
          </>
        )}
        {actions.map(({ label, icon: ActionIcon, run, destructive }) => (
          <Fragment key={label}>
            <Separator.Inline />
            <Button
              variant={destructive ? 'destructive' : 'secondary'}
              onClick={() => run(selected, clear)}
            >
              <ActionIcon />
              {t(label)}
            </Button>
          </Fragment>
        ))}
      </CommandBar.Bar>
    </CommandBar>
  );
};
