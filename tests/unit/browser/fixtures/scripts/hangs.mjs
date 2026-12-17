// Never finishes: waits on a page promise that never settles.
import { browserFamily } from '../../harness-helpers.js';

export default async (page) => {
  console.log(JSON.stringify({ profile: page.profileDir, pid: page.chromePid, family: browserFamily(page.profileDir) }));
  await page.goto('tests/unit/browser/fixtures/page.html');
  await page.eval('new Promise(() => {})');
};
