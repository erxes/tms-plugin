import { passCoreError } from '@erxes/plugin-sdk';
import { core } from '#/core.ts';
import { refuse } from '../shared.ts';

const passFileError = passCoreError('files');

/** Core lists up to 100 ready files of this organisation per call. */
export const checkImages = async (orgId: string, ids: string[]) => {
  const wanted = [...new Set(ids)];

  const batches = Array.from({ length: Math.ceil(wanted.length / 100) }, (_, i) =>
    wanted.slice(i * 100, (i + 1) * 100),
  );

  const verified = new Map<string, { name: string; contentType: string }>();
  await Promise.all(
    batches.map(async (batch) => {
      const { data } = await core
        .forOrg(orgId)
        .files.list({ ids: batch.join(',') })
        .catch(passFileError);

      for (const { id, name, contentType } of data) {
        if (contentType.startsWith('image/')) verified.set(id, { name, contentType });
      }

      if (batch.some((id) => !verified.has(id))) {
        throw refuse('BAD_REQUEST', 'Choose an uploaded image from this organisation');
      }
    }),
  );

  return verified;
};
