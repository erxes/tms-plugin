import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import type { Values } from './values.ts';

export const useDisabled = () => useFormContext<Values>().formState.disabled;

/** A settings card the side menu can scroll to. */
export const SectionAnchor = ({ id, children }: { id: string; children: ReactNode }) => (
  <div id={id} data-settings-section className="scroll-mt-16 lg:scroll-mt-6">
    {children}
  </div>
);
