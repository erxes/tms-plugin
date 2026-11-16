import { atom, useAtom } from 'jotai';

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
