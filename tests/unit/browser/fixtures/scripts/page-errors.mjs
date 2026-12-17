// The script is fine but the page logs console.error and throws.
import { browserFamily } from '../../harness-helpers.js';

export default async (page) => {
  console.log(JSON.stringify({ profile: page.profileDir, pid: page.chromePid, family: browserFamily(page.profileDir) }));
  await page.goto('tests/unit/browser/fixtures/errors.html');
  await page.waitFor('window.thrown === true');
};
