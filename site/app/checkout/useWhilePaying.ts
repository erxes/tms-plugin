import { useEffect } from 'react';
import { useRevalidator } from 'react-router';

/** How often the page asks TMS again while a payment is under way, and for how long. */
const EVERY_MS = 5000;
const AT_MOST = 120;

/** Asks TMS again every few seconds while the payment is under way; TMS says when it is paid. */
export const useWhilePaying = (paying: boolean) => {
  const { revalidate } = useRevalidator();

  useEffect(() => {
    if (!paying) return;

    let asked = 0;

    const timer = setInterval(() => {
      asked += 1;

      if (asked > AT_MOST) clearInterval(timer);
      else void revalidate();
    }, EVERY_MS);

    return () => clearInterval(timer);
  }, [paying, revalidate]);
};
