import { cn } from 'erxes-ui';

/** A full-width bar split into parts, each as wide as its share of `total`. */
export const ShareBar = ({
  parts,
  total,
  className,
}: {
  parts: { key: string; value: number; fill: string }[];
  total: number;
  className?: string;
}) => (
  <span className={cn('flex h-2 w-full overflow-hidden rounded-full bg-muted', className)}>
    {total > 0 &&
      parts.map((part) => {
        const cssVariables: Record<`--${string}`, string> = {
          '--share': `${Math.min(part.value / total, 1) * 100}%`,
        };

        return part.value > 0 ? (
          <span
            key={part.key}
            className={cn('h-full w-(--share) shrink-0', part.fill)}
            style={cssVariables}
          />
        ) : null;
      })}
  </span>
);

/** Sold seats in the brand colour, held ones amber, the rest grey. */
export const SEAT_FILLS = {
  sold: 'bg-primary',
  held: 'bg-warning',
  free: 'bg-muted-foreground/30',
};
