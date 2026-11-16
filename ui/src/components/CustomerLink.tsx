import { contactQueries } from '@erxes/core-contract/client';
import { ContactLink } from 'erxes-ui';

export const CustomerLink = ({ id, name }: { id: string | null; name: string }) =>
  id ? <ContactLink contentType="core:customer" contentId={id} contacts={contactQueries} /> : name;
