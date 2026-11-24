import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import type { SectionId } from './sections.ts';
import type { Values } from './values.ts';

export const useDisabled = () => useFormContext<Values>().formState.disabled;

/** One settings page. The others stay mounted, hidden, so one Save sends what each changed. */
export const FormPage = ({ id, children }: { id: SectionId; children: ReactNode }) => (
  <div data-settings-section={id} hidden={useParams().section !== id}>
    {children}
  </div>
);
