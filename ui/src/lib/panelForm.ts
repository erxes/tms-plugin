import { atom, useAtom } from 'jotai';

/**
 * The form a record's Detail tab shows instead of its fields: cancel a booking, move it.
 * The header's menu opens one; its Cancel or Save closes it.
 */
const panelFormAtom = atom<{ record: string; form: string } | null>(null);

export const usePanelForm = (contentType: string, contentId: string) => {
  const [state, setState] = useAtom(panelFormAtom);
  const record = `${contentType}/${contentId}`;

  return {
    form: state?.record === record ? state.form : null,
    open: (form: string) => setState({ record, form }),
    close: () => setState(null),
  };
};
