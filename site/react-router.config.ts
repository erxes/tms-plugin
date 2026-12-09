import type { Config } from '@react-router/dev/config';

// Pages render on the server: search engines and slow phones get the words without JavaScript.
export default {
  ssr: true,
} satisfies Config;
