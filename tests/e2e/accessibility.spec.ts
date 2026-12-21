import { expect, test } from '@playwright/test';

test('navegação por teclado, foco visível e contraste essencial', async ({ page }) => {
  await page.goto('/agendar/oficina-47');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('A');
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineWidth);
  expect(parseFloat(outline)).toBeGreaterThanOrEqual(3);
  const colors = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return { paper: styles.getPropertyValue('--paper').trim(), ink: styles.getPropertyValue('--ink').trim(), accent: styles.getPropertyValue('--accent').trim() };
  });
  function luminance(hex: string) { const channel = [1,3,5].map((i) => parseInt(hex.slice(i,i+2),16)/255).map((v) => v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4); return 0.2126*channel[0]+0.7152*channel[1]+0.0722*channel[2]; }
  const contrast = (a:string,b:string) => { const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
  expect(contrast(colors.ink,colors.paper)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(colors.accent,colors.paper)).toBeGreaterThanOrEqual(4.5);
});
