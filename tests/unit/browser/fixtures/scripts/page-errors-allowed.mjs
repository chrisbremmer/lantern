// Same page errors, but the script says they are expected.
import { browserFamily } from '../../harness-helpers.js';

export default async (page) => {
  console.log(JSON.stringify({ profile: page.profileDir, pid: page.chromePid, family: browserFamily(page.profileDir) }));
  page.allowErrors();
  await page.goto('tests/unit/browser/fixtures/errors.html');
  await page.waitFor('window.thrown === true');
  console.log(JSON.stringify({ seen: page.console().map((entry) => entry.type) }));
};
