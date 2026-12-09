import { randomUUID } from 'node:crypto';
import type { FileInfo } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

interface FilesState {
  files: Map<string, FileInfo>;
  /** Core has not granted `files:read` yet: every read answers 403. */
  denied: boolean;
}

const states = new Map<string, FilesState>();

const stateOf = (orgId: string) => {
  let state = states.get(orgId);

  if (!state) {
    state = { files: new Map(), denied: false };
    states.set(orgId, state);
  }

  return state;
};

/** A file a member of `orgId` uploaded to core: a ready JPEG unless told otherwise. */
export const addFile = (orgId: string, fields: Partial<FileInfo> = {}) => {
  const id = fields.id ?? randomUUID();

  const file: FileInfo = {
    id,
    name: 'gobi.jpg',
    contentType: 'image/jpeg',
    size: 1024,
    status: 'ready',
    source: 'core',
    public: false,
    actorType: 'user',
    actorId: 'user-1',
    createdAt: new Date().toISOString(),
    url: `/core/v1/files/${id}/download`,
    publicUrl: null,
    ...fields,
  };

  stateOf(orgId).files.set(id, file);

  return file;
};

/** Core refuses this organisation's file reads, as before an owner approves the scope. */
export const denyFiles = (orgId: string, denied = true) => {
  stateOf(orgId).denied = denied;
};

export const filesOf = (orgId: string) => {
  const state = stateOf(orgId);

  return {
    list: async ({ ids }: { ids: string }) => {
      if (state.denied) throw new ORPCError('FORBIDDEN', { status: 403 });
      const wanted = new Set(ids.split(','));

      return {
        data: [...state.files.values()].filter(
          (file) => wanted.has(file.id) && file.status === 'ready',
        ),
      };
    },
    get: async ({ id }: { id: string }) => {
      if (state.denied) throw new ORPCError('FORBIDDEN', { status: 403 });

      const file = state.files.get(id);

      if (!file) throw new ORPCError('NOT_FOUND', { status: 404 });

      // A short-lived storage link, as core gives for a ready file.
      return { ...file, downloadUrl: file.status === 'ready' ? `https://files.test/${id}` : null };
    },
  };
};
