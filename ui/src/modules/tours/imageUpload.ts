import type { UploadTarget } from '@erxes/core-contract';
import { orpc as core } from '@erxes/core-contract/client';

/** Storage accepts the file bytes at the signed PUT address and headers returned by core. */
const putFile = (target: UploadTarget, file: File) =>
  new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();

    request.open(target.method, target.url);

    for (const [key, value] of Object.entries(target.headers)) request.setRequestHeader(key, value);

    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Upload failed (${request.status})`));
    });
    const failed = () => reject(new Error('Could not reach file storage'));

    request.addEventListener('error', failed);
    request.addEventListener('timeout', failed);
    request.addEventListener('abort', failed);
    request.send(file);
  });

export const uploadImage = async (file: File) => {
  const { file: pending, upload } = await core.files.createUpload.call({
    name: file.name,
    size: file.size,
    contentType: file.type,
  });

  await putFile(upload, file);

  return (await core.files.complete.call({ id: pending.id })).id;
};
