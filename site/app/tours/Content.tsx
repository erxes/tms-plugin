import type { ReactNode } from 'react';

/** A part of the tour's page, with its heading and an anchor. */
export const Section = ({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) => (
  <section
    aria-labelledby={id}
    className="flex scroll-mt-24 flex-col gap-5 border-t border-line pt-10"
  >
    <h2 id={id} className="font-display text-2xl font-semibold sm:text-3xl">
      {title}
    </h2>
    {children}
  </section>
);

/** Words as the company wrote them: a blank line starts a new paragraph. */
export const Paragraphs = ({ text }: { text: string }) => (
  <div className="flex flex-col gap-4 leading-relaxed">
    {text
      .split(/\n{2,}/)
      .filter((part) => part.trim())
      .map((part) => (
        <p key={part} className="whitespace-pre-line">
          {part}
        </p>
      ))}
  </div>
);

export const List = ({ items, icon }: { items: string[]; icon: ReactNode }) => (
  <ul className="flex flex-col gap-2.5">
    {items.map((item) => (
      <li key={item} className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span>{item}</span>
      </li>
    ))}
  </ul>
);
