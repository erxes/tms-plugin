import { randomUUID } from 'node:crypto';
import type { Company, Customer, Product } from '@erxes/core-contract';

let clock = Date.now();

export const now = () => {
  clock = Math.max(clock + 1, Date.now());

  return new Date(clock).toISOString();
};

export const later = () => {
  clock += 1000;

  return new Date(clock).toISOString();
};

const contact = () => ({
  code: null,
  description: null,
  ownerId: null,
  state: 'customer' as const,
  leadStageId: null,
  leadStageChangedAt: null,
  disqualifyReason: null,
  source: 'manual',
  sourceDetails: {},
  convertedAt: null,
  lastActivityAt: now(),
  tagIds: [],
  customFields: {},
  createdAt: now(),
  updatedAt: now(),
});

export const blankCustomer = (fields: Partial<Customer>): Customer => ({
  id: randomUUID(),
  firstName: null,
  middleName: null,
  lastName: null,
  avatarUrl: null,
  primaryEmail: null,
  emails: [],
  primaryPhone: null,
  phones: [],
  sex: null,
  birthDate: null,
  position: null,
  department: null,
  ...contact(),
  ...fields,
});

export const blankProduct = (fields: Partial<Product>): Product => ({
  id: randomUUID(),
  kind: 'service',
  status: 'active',
  name: '',
  code: null,
  barcode: null,
  categoryId: null,
  description: null,
  parentId: null,
  variantOptions: {},
  tagIds: [],
  unit: 'trip',
  price: 0,
  currency: 'MNT',
  imageIds: [],
  weightGrams: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  plugins: [],
  customFields: {},
  createdAt: now(),
  updatedAt: now(),
  archivedAt: null,
  parentId: null,
  variantOptions: {},
  tagIds: [],
  ...fields,
});

export const blankCompany = (fields: Partial<Company>): Company => ({
  id: randomUUID(),
  primaryName: '',
  names: [],
  avatarUrl: null,
  primaryEmail: null,
  emails: [],
  primaryPhone: null,
  phones: [],
  website: null,
  industry: null,
  size: null,
  businessType: null,
  ...contact(),
  ...fields,
});
