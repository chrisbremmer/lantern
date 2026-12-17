// Clicks, types and reports what it saw; exits 0.
import { browserFamily } from '../../harness-helpers.js';

export default async (page, args) => {
  await page.goto('tests/unit/browser/fixtures/page.html');
  await page.waitFor('window.fx?.ready');
  await page.click('#btn');
  await page.type('#name', 'lantern');
  console.log(JSON.stringify({
    profile: page.profileDir,
    pid: page.chromePid,
    family: browserFamily(page.profileDir),
    baseUrl: page.baseUrl,
    count: await page.text('#count'),
    name: await page.text('#name'),
    args,
  }));
};
