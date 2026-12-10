import type { PluginMember } from '@erxes/plugin-sdk';
import { passCoreError } from '@erxes/plugin-sdk';
import { core, unlessGone } from '#/core.ts';
import { found, refuse } from '../shared.ts';

export const checkSupplierEvidence = async (member: PluginMember, id: string) => {
  const file = found(
    (await unlessGone(core.forOrg(member.orgId).files.get({ id }).catch(passCoreError('files')))) ??
      undefined,
    'No such confirmation file',
  );

  if (
    file.actorType !== 'user' ||
    file.actorId !== member.userId ||
    file.public ||
    file.status !== 'ready'
  )
    throw refuse('FORBIDDEN', 'Attach a private, ready file you uploaded to this organisation.');
};
