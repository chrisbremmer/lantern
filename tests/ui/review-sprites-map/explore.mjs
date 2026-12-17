// Exploratory first look: open the studio, switch to Sprites and Map, screenshot.
const OUT = 'out/ui/review-sprites-map';

export default async (page) => {
  await page.size(1280, 800);
  await page.goto('#studio');
  await page.wait(800);
  await page.screenshot(`${OUT}/00-studio.png`);
  const tabs = await page.eval(() => [...document.querySelectorAll('[role=tab]')].map((t) => ({ text: t.textContent.trim(), id: t.id, sel: t.getAttribute('aria-selected') })));
  console.log('tabs', JSON.stringify(tabs));
  const spritesTab = await page.eval(() => {
    const t = [...document.querySelectorAll('[role=tab]')].find((x) => /sprites/i.test(x.textContent));
    t.click();
    return !!t;
  });
  await page.wait(500);
  await page.screenshot(`${OUT}/01-sprites.png`);
  const html = await page.eval(() => {
    const p = document.querySelector('[role=tabpanel]:not([hidden])') || document.body;
    return [...p.querySelectorAll('button,input,select,canvas,[tabindex]')].map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')} ${e.getAttribute('aria-label') || e.title || e.textContent.trim().slice(0, 20)}`).join('\n');
  });
  console.log(html);
  await page.eval(() => [...document.querySelectorAll('[role=tab]')].find((x) => /map/i.test(x.textContent)).click());
  await page.wait(500);
  await page.screenshot(`${OUT}/02-map.png`);
  const html2 = await page.eval(() => {
    const p = document.querySelector('[role=tabpanel]:not([hidden])') || document.body;
    return [...p.querySelectorAll('button,input,select,canvas,[tabindex]')].map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${[...e.classList].join('.')} ${e.getAttribute('aria-label') || e.title || e.textContent.trim().slice(0, 20)}`).join('\n');
  });
  console.log(html2);
};
