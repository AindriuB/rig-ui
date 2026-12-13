import { expect, sampleFeedItem, tasksFixture, test } from './support/test';

const owner = (t: (typeof tasksFixture)[number]) => t.developers.at(-1)!;

test('AC7 By developer shows one lane per owner and a transition moves a chip', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  await panel.getByRole('button', { name: 'By developer' }).click();

  const owners = [...new Set(tasksFixture.map(owner))].sort();
  await expect(panel.getByTestId(/^lane-[^-]+$/)).toHaveCount(owners.length);
  for (const o of owners) await expect(panel.getByTestId(`lane-${o}`)).toBeVisible();

  const task = tasksFixture.find((t) => t.state === 'planned')!;
  const chip = `lane-chip-${task.repo}/${task.id}`;
  await expect(panel.getByTestId(`lane-${owner(task)}-planned`).getByTestId(chip)).toBeVisible();

  const base = sampleFeedItem();
  await emit({
    ...base,
    repo: task.repo,
    task: task.id,
    developer: 'ada',
    event: {
      ...base.event,
      kind: 'transition',
      data: { from: 'planned', to: 'implementing' },
    } as typeof base.event,
  });

  await expect(panel.getByTestId('lane-ada-implementing').getByTestId(chip)).toBeVisible({
    timeout: 2000,
  });

  // A re-render after the glide (the 1 s clock ticks) must not start another animation.
  const el = panel.getByTestId(chip);
  await expect.poll(() => el.evaluate((n) => n.getAnimations().length)).toBe(0);
  const settled = await el.boundingBox();
  const started = await el.evaluate(
    (n) =>
      new Promise<number>((resolve) => {
        let count = 0;
        const t0 = performance.now();
        const tick = () => {
          count += n.getAnimations().length;
          if (performance.now() - t0 > 2500) resolve(count);
          else setTimeout(tick, 16);
        };
        tick();
      }),
  );
  expect(started).toBe(0);
  expect(await el.boundingBox()).toEqual(settled);
});

test('AC4 narrow By developer shows a scroll hint that clears at the right end', async ({
  signedIn: page,
}) => {
  await page.setViewportSize({ width: 700, height: 800 });
  const panel = page.getByTestId('panel-flow');
  await panel.getByRole('button', { name: 'By developer' }).click();
  const lanes = panel.getByTestId('lanes');
  const hint = panel.getByTestId('lanes-scroll-hint');
  await expect(hint).toBeVisible();

  await lanes.evaluate((n) => {
    n.scrollLeft = n.scrollWidth;
  });
  await expect(hint).toBeHidden();

  const cols = panel.getByTestId(/^lanes-col-/);
  const last = await cols.last().boundingBox();
  const box = await lanes.boundingBox();
  expect(last!.x + last!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
  // The Flow panel is ~116 px wide at 700 px, narrower than one column, so the header cannot be
  // fully inside; its right edge must sit flush with the right edge of the container.
  expect(last!.x + last!.width).toBeGreaterThanOrEqual(box!.x + box!.width - 1);
});

test('AC3 keyboard focus follows a task across live lane changes until the user moves away', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  const toggle = panel.getByRole('button', { name: 'By developer' });
  await toggle.click();
  const task = tasksFixture.find((t) => t.state === 'planned' && owner(t) !== 'ada')!;
  const chip = `lane-chip-${task.repo}/${task.id}`;
  await panel.getByTestId(chip).focus();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel.getByTestId(chip)).toBeFocused();

  const move = async (developer: string, from: string, to: string) => {
    const item = sampleFeedItem({ repo: task.repo, task: task.id, developer });
    await emit({
      ...item,
      event: { ...item.event, kind: 'transition', data: { from, to } },
    });
    const moved = panel.getByTestId(`lane-${developer}-${to}`).getByTestId(chip);
    await expect(moved).toBeVisible();
    return moved;
  };
  const advanced = await move(owner(task), 'planned', 'implementing');
  await expect(advanced).toBeFocused();
  await expect(advanced).toBeInViewport();

  const reassigned = await move('ada', 'implementing', 'reviewed');
  await expect(reassigned).toBeFocused();
  await toggle.focus();
  await move('ada', 'reviewed', 'verified');
  await expect(toggle).toBeFocused();
});
