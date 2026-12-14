import { afterEach, describe, expect, it } from 'vite-plus/test';
import { fakeMto } from '#/test/fake-mto.ts';
import { APPLICATION } from '#/test/fake-mto-jobs.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';

const servers: Awaited<ReturnType<typeof fakeMto>>[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(async (server) => server.close()));
});

const member = async () => {
  const mto = await fakeMto();
  const client = clientAs(newOrg());

  servers.push(mto);
  await client.mto.connect({ code: mto.code });
  mto.state.membershipStatus = 'active';

  return { client, mto };
};

describe("the company's MTO job offers", () => {
  it('opens only once MTO answers the membership is active', async () => {
    const { client, mto } = await member();

    mto.state.membershipStatus = 'pending';

    await expect(client.mto.myJobs()).rejects.toMatchObject({
      code: 'NOT_A_MEMBER',
      message: 'This page opens once your MTO membership is active',
    });
    await expect(client.mto.createJob({ title: 'Guide' })).rejects.toMatchObject({
      code: 'NOT_A_MEMBER',
    });
  });

  it('posts, changes, publishes and deletes an offer on MTO', async () => {
    const { client, mto } = await member();

    const job = await client.mto.createJob({
      title: 'Tour guide',
      employmentType: 'part_time',
      salaryMin: 1_000_000,
      salaryMax: 2_000_000,
      deadline: '2027-01-31',
      requirements: ['English'],
    });

    expect(job).toMatchObject({
      title: 'Tour guide',
      status: 'draft',
      companyName: mto.memberName,
      publishedAt: null,
    });
    expect(mto.calls().at(-1)).toBe('POST /my-jobs');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    const published = await client.mto.updateJob({ id: job.id, status: 'published' });

    expect(published.status).toBe('published');
    expect(published.publishedAt).not.toBeNull();
    expect(mto.received.at(-1)?.body).toEqual({ status: 'published' });

    await expect(client.mto.myJobs()).resolves.toMatchObject({
      items: [{ id: job.id, status: 'published', applicationCount: 0 }],
    });

    await expect(client.mto.removeJob({ id: job.id })).resolves.toEqual({ id: job.id });
    expect(mto.calls().at(-1)).toBe(`DELETE /my-jobs/${job.id}`);
    await expect(client.mto.myJobs()).resolves.toEqual({ items: [] });
  });

  it("answers who applied to an offer, with MTO's file links", async () => {
    const { client, mto } = await member();
    const job = await client.mto.createJob({ title: 'Driver', status: 'published' });

    mto.state.appliedTo.push(job.id);

    await expect(client.mto.myJobs()).resolves.toMatchObject({
      items: [{ id: job.id, applicationCount: 1 }],
    });
    await expect(client.mto.jobApplications({ id: job.id })).resolves.toEqual({
      items: [{ ...APPLICATION, jobOfferId: job.id }],
    });
    expect(mto.calls().at(-1)).toBe(`GET /my-jobs/${job.id}/applications`);
  });

  it("maps MTO's refusals of an offer", async () => {
    const { client, mto } = await member();
    const job = await client.mto.createJob({ title: 'Cook' });

    await expect(
      client.mto.updateJob({ id: job.id, salaryMin: 3_000_000, salaryMax: 1_000_000 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Salary from must not be greater than salary to',
    });

    await Promise.all(
      [
        client.mto.updateJob({ id: 'missing', title: 'Cook' }),
        client.mto.removeJob({ id: 'missing' }),
        client.mto.jobApplications({ id: 'missing' }),
      ].map(async (asked) => expect(asked).rejects.toMatchObject({ code: 'NOT_FOUND' })),
    );

    const before = mto.received.length;

    await expect(client.mto.createJob({ title: ' ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(mto.received).toHaveLength(before);
  });
});
