// The CloudGateway contract against the in-memory FakeCloud (runs in every unit test run).
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
import { runContract } from './contract.ts';

installFakeIndexedDb();
const cloud = new FakeCloud();
let n = 0;
runContract({
  name: 'fake',
  async newUser(label, opts) { const u = cloud.addUser(`${label}-${++n}@example.com`, opts); return { userId: u.id, email: u.email, device: (d: string) => cloud.gateway(u.id, d) }; },
});
