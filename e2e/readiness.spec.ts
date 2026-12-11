import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const pages = [
  { path: '/', label: 'graveyard (English)' },
  { path: '/bury', label: 'create a tomb (English)' },
  { path: '/t/a11ycheck1', label: 'tomb detail (English)' },
  { path: '/me', label: 'my tombs (English)' },
  { path: '/u/a11ycheck1', label: 'public cemetery profile (English)' },
  { path: '/privacy', label: 'privacy policy (English)' },
  { path: '/guidelines', label: 'community guidelines (English)' },
  { path: '/es', label: 'cementerio (español)' },
  { path: '/es/bury', label: 'crear una tumba (español)' },
  { path: '/es/t/a11ycheck1', label: 'detalle de tumba (español)' },
  { path: '/es/me', label: 'mis tumbas (español)' },
  { path: '/es/u/a11ycheck1', label: 'perfil de cementerio público (español)' },
  { path: '/es/privacy', label: 'privacidad (español)' },
  { path: '/es/guidelines', label: 'normas de convivencia (español)' },
];

async function visibleTabStopCount(page: Page) {
  return page.locator(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, summary, [tabindex]:not([tabindex="-1"])',
  ).evaluateAll((elements) => elements.filter((element) => {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none'
      && style.visibility !== 'hidden'
      && rect.width > 0
      && rect.height > 0
      && element.getAttribute('aria-hidden') !== 'true';
  }).length);
}

for (const route of pages) {
  test(`${route.label} has no serious or critical axe violations and is keyboard operable`, async ({ page }) => {
    await page.goto(route.path, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const results = await new AxeBuilder({ page }).analyze();
    const seriousViolations = results.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical',
    );
    const summary = seriousViolations.map((violation) =>
      `${violation.id}: ${violation.help}\n${violation.nodes.map((node) => node.target.join(', ')).join('\n')}`,
    ).join('\n\n');
    expect(seriousViolations, summary).toEqual([]);

    const tabStops = await visibleTabStopCount(page);
    expect(tabStops).toBeGreaterThan(0);
    for (let index = 0; index < tabStops; index += 1) {
      await page.keyboard.press('Tab');
      const focusState = await page.evaluate(() => ({
        tagName: document.activeElement?.tagName ?? 'BODY',
        keyboardVisible: document.activeElement?.matches(':focus-visible') ?? false,
      }));
      expect(focusState.tagName, `Tab ${index + 1} should focus a page control`).not.toBe('BODY');
      expect(focusState.keyboardVisible, `Tab ${index + 1} should show a visible focus indicator`).toBe(true);
    }
  });
}

test('reduced motion disables the candle flicker animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const animationName = await page.evaluate(() => {
    const flame = document.createElement('span');
    flame.className = 'tombstone-flame';
    document.body.append(flame);
    const name = window.getComputedStyle(flame).animationName;
    flame.remove();
    return name;
  });

  expect(animationName).toBe('none');
});
