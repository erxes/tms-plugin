import { useRecordPanel } from 'erxes-ui';
import { atom, useAtom, useSetAtom } from 'jotai';
import { useEffect } from 'react';

const panelFormAtom = atom<{ record: string; form: string; back: string } | null>(null);

const recordOf = (contentType: string, contentId: string) => `${contentType}/${contentId}`;

export const usePanelForm = (contentType: string, contentId: string) => {
  const [state, setState] = useAtom(panelFormAtom);
  const shown = useRecordPanel();
  // Inside another record, as a quotation in its enquiry's tab, the tabs are not this one's.
  const own = shown?.record.contentType === contentType && shown.record.contentId === contentId;
  const panel = own ? shown : null;
  const record = recordOf(contentType, contentId);
  const mine = state?.record === record ? state : null;

  return {
    form: mine?.form ?? null,
    open: (form: string) => {
      setState({ record, form, back: mine?.back ?? panel?.tab ?? '' });
      panel?.setTab('detail');
    },
    close: () => {
      setState(null);

      if (mine && panel && panel.tab !== mine.back) panel.setTab(mine.back);
    },
  };
};

/** Picks the form a record shows when it opens, from outside its panel: a list row's Edit. */
export const useFormOnOpen = () => {
  const setState = useSetAtom(panelFormAtom);

  return (contentType: string, contentId: string, form: string) =>
    setState({ record: recordOf(contentType, contentId), form, back: 'detail' });
};

/** How many panels show each record: core moves one to a new place when the screen narrows. */
const panels = new Map<string, number>();

/** Closing a record's panel forgets its form, so the record opens on its details next time. */
export const useForgetForm = (contentType: string, contentId: string) => {
  const setState = useSetAtom(panelFormAtom);

  useEffect(() => {
    const record = recordOf(contentType, contentId);
    const count = (by: number) => panels.set(record, (panels.get(record) ?? 0) + by);

    count(1);

    return () => {
      count(-1);

      // A panel that moves, or strict mode's second run, is back at once: it is open still.
      queueMicrotask(() => {
        if (panels.get(record)) return;

        panels.delete(record);
        setState((state) => (state?.record === record ? null : state));
      });
    };
  }, [contentType, contentId, setState]);
};
