import { contactQueries } from '@erxes/core-contract/client';
import { ContactLink } from 'erxes-ui';

export const ContactName = ({
  kind,
  id,
  name,
}: {
  kind: 'customer' | 'company';
  id: string | null;
  name: string;
}) =>
  id ? <ContactLink contentType={`core:${kind}`} contentId={id} contacts={contactQueries} /> : name;
