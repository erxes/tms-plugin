import { UserRound } from 'lucide-react';
import type { ReactNode } from 'react';

/** The frame of the sign-in and sign-up pages: one narrow card, centred. */
export const AuthShell = ({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) => (
  <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-12 sm:px-6 sm:py-16">
    <div className="flex flex-col items-center gap-3 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
        <UserRound aria-hidden className="size-6" />
      </span>
      <h1 className="font-display text-3xl font-semibold">{title}</h1>
      <p className="text-muted">{text}</p>
    </div>
    <div className="flex flex-col gap-5 rounded-2xl border border-line bg-raised p-6">
      {children}
    </div>
  </div>
);
