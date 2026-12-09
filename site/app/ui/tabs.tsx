import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from 'react';
import { useHydrated } from './hydrated.ts';

export interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * Tabs with the keyboard's arrows, Home and End. Before the page runs (no JavaScript, or still
 * loading) every panel shows under its heading, so nothing is out of reach.
 */
export const Tabs = ({ label, tabs }: { label: string; tabs: Tab[] }) => {
  const base = useId();
  const hydrated = useHydrated();
  const [active, setActive] = useState(tabs[0]?.id ?? '');
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  if (!hydrated) {
    return (
      <div className="flex flex-col gap-8">
        {tabs.map((tab) => (
          <section key={tab.id} aria-label={tab.label} className="flex flex-col gap-3">
            <h3 className="font-display text-lg font-semibold">{tab.label}</h3>
            {tab.content}
          </section>
        ))}
      </div>
    );
  }

  const move = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1;

    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;

    if (next === undefined) return;

    event.preventDefault();
    setActive(tabs[next]?.id ?? active);
    buttons.current[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label={label}
        className="flex flex-wrap gap-x-1 border-b border-line"
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${base}-${tab.id}-tab`}
            aria-selected={tab.id === active}
            aria-controls={`${base}-${tab.id}`}
            tabIndex={tab.id === active ? 0 : -1}
            onClick={() => setActive(tab.id)}
            onKeyDown={(event) => move(event, index)}
            className={`-mb-px shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
              tab.id === active
                ? 'border-brand-ink text-ink'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${base}-${tab.id}`}
          aria-labelledby={`${base}-${tab.id}-tab`}
          hidden={tab.id !== active}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
};
