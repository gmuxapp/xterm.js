/**
 * Copyright (c) 2026 The xterm.js authors. All rights reserved.
 * @license MIT
 */
import { test } from '@playwright/test';
import { ok, strictEqual } from 'assert';
import { createTestContext, ITestContext, openTerminal, timeout } from './TestUtils';

let ctx: ITestContext;
test.beforeAll(async ({ browser }) => {
  ctx = await createTestContext(browser);
  await openTerminal(ctx, { scrollback: 5000 });
});
test.afterAll(async () => await ctx.page.close());

test.describe('Viewport', () => {
  // xtermjs/xterm.js#6172: a resize reflows the buffer and moves ydisp, but the
  // queued viewport sync used the last viewport-driven ydisp, so the scroll
  // position stayed at its pre-reflow offset and the next wheel tick jumped by
  // the whole difference.
  test('scroll position follows ydisp after a reflowing resize', async () => {
    await ctx.proxy.resize(60, 30);
    let text = '';
    for (let i = 1; i <= 300; i++) {
      text += `MARK${i} ${'-'.repeat(150)} END${i}\r\n`;
    }
    await ctx.proxy.write(text);
    await timeout(100);

    // A viewport-driven scroll records _latestYDisp.
    await ctx.proxy.scrollLines(-20);
    await timeout(100);

    // Out to a wider size and back: both reflow the wrapped lines and move ydisp.
    await ctx.proxy.resize(120, 30);
    await timeout(100);
    await ctx.proxy.resize(60, 30);
    await timeout(100);

    const ybase = await ctx.page.evaluate<number>('window.term.buffer.active.baseY');
    const ydisp = await ctx.page.evaluate<number>('window.term.buffer.active.viewportY');
    strictEqual(ydisp, ybase, 'the reflow leaves the viewport at the bottom');
    const scrollTop = await ctx.page.evaluate<number>(
      'window.term._core._viewport._scrollableElement.getScrollPosition().scrollTop');
    const cellHeight = await ctx.page.evaluate<number>(
      'window.term._core._renderService.dimensions.css.cell.height');
    ok(Math.abs(scrollTop - ydisp * cellHeight) < cellHeight,
      `scroll position should match ydisp ${ydisp} (${ydisp * cellHeight}px), got ${scrollTop}px`);

    // One wheel tick up must scroll by a few lines, not jump back to the old offset.
    const box = await ctx.page.evaluate<{ x: number, y: number }>(`(() => {
      const r = window.term.element.querySelector('.xterm-screen').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await ctx.page.mouse.move(box.x, box.y);
    await ctx.page.mouse.wheel(0, -50);
    await timeout(300);
    const afterTick = await ctx.page.evaluate<number>('window.term.buffer.active.viewportY');
    ok(afterTick < ybase && ybase - afterTick <= 10,
      `one wheel tick should scroll a few lines up from ${ybase}, got ydisp ${afterTick}`);
  });
});
