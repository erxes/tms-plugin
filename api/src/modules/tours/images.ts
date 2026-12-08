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

  await Promise.all(
    batches.map(async (batch) => {
      const { data } = await core
        .forOrg(orgId)
        .files.list({ ids: batch.join(',') })
        .catch(passFileError);

      const images = new Set(
        data.filter((file) => file.contentType.startsWith('image/')).map((file) => file.id),
      );

      if (batch.some((id) => !images.has(id))) {
        throw refuse('BAD_REQUEST', 'Choose an uploaded image from this organisation');
      }
    }),
  );
};
