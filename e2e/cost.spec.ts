import { test, expect, taskDetailFixture } from './support/test';

const { repo, id } = taskDetailFixture;
const url = '/run/' + encodeURIComponent(repo) + '/' + id + '?queue=blocking';
const line = '$2.77 at API prices, agents only';

test('a task says what it cost, with a table by agent worked by keyboard', async ({
  signedIn: page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(url);
  await expect(page.getByText(line)).toBeVisible();
  const toggle = page.getByText('Cost by agent');
  const table = page.locator('.cost-agents table');
  await expect(table).toBeHidden();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  expect(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Enter');
  await expect(table).toBeHidden();
});

for (const status of [403, 404]) {
  test('a ' + status + ' for the cost leaves no trace of it', async ({ signedIn: page }) => {
    // Answered inside the page: a real error status logs a console error, which fails the guard.
    await page.addInitScript((status) => {
      const real = window.fetch;
      window.fetch = (input, init) => {
        if (typeof input !== 'string' || !input.includes('/cost?')) return real(input, init);
        document.documentElement.dataset.costRefused = 'yes';
        return Promise.resolve(new Response('{}', { status }));
      };
    }, status);
    await page.goto(url);
    await expect(page.locator('.queue-history li')).toHaveCount(6);
    await expect(page.locator('html')).toHaveAttribute('data-cost-refused', 'yes');
    await expect(page.getByText(/API prices|Cost|not priced|usage recorded/)).toHaveCount(0);
    await expect(page.locator('.cost-agents')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
}
