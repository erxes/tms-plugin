import { useRecordPanel } from 'erxes-ui';
import { atom, useAtom } from 'jotai';

const panelFormAtom = atom<{ record: string; form: string; back: string } | null>(null);

export const usePanelForm = (contentType: string, contentId: string) => {
  const [state, setState] = useAtom(panelFormAtom);
  const panel = useRecordPanel();
  const record = `${contentType}/${contentId}`;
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
