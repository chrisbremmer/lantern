// The script itself fails.
import { browserFamily } from '../../harness-helpers.js';

export default async (page) => {
  console.log(JSON.stringify({ profile: page.profileDir, pid: page.chromePid, family: browserFamily(page.profileDir) }));
  await page.goto('tests/unit/browser/fixtures/page.html');
  throw new Error('the script gave up on purpose');
};
