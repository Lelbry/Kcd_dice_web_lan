import { test, expect } from '@playwright/test';

// The picker splits cheating and cosmetic dice into tabs; open the one that has typeId.
async function showCard(page, typeId) {
  const card = page.locator(`#dice-catalog .dice-type-card[data-type="${typeId}"]`);
  if (await card.count() === 0) {
    await page.locator('#dice-picker-tabs .help-tab:not(.active)').click();
  }
  return card;
}

async function pickDie(page, slotIdx, typeId) {
  await page.locator('#loadout-slots .loadout-slot').nth(slotIdx).click();
  await (await showCard(page, typeId)).click();
  await expect(page.locator('#dice-picker-modal')).toBeHidden();
}

async function openLobbyWithBot(page, mode) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('#create-lobby-btn').click();
  await expect(page.locator('#lobby-code-text')).toHaveText(/^[A-Z2-9]{5}$/);
  await page.locator('#lobby-players [data-action="add-bot"]').click();
  await expect(page.locator('#lobby-players [data-action="remove-bot"]')).toBeVisible();
  await page.locator(`input[name="game-mode"][value="${mode}"]`).check();
  await expect(page.locator('#dice-loadout')).toBeVisible();
}

// Select every die worth points: all 1s and 5s plus any value showing three or more times.
async function selectScoringDice(page) {
  return page.evaluate(() => {
    const dice = [...document.querySelectorAll('#dice-area .die:not(.disabled)')];
    const counts = {};
    for (const d of dice) counts[d.dataset.value] = (counts[d.dataset.value] || 0) + 1;
    let picked = 0;
    for (const d of dice) {
      const v = d.dataset.value;
      if ((v === '1' || v === '5' || counts[v] >= 3) && !d.classList.contains('selected')) {
        d.click();
        picked++;
      }
    }
    return picked;
  });
}

// Call right after using a badge: true if it worked, false if the bot's Бляха защиты burned it.
// The bot draws a random badge, so both outcomes are valid.
async function badgeWorked(page, flash) {
  const burned = 'Бляха защиты!';
  const overlay = page.locator('#overlay:not([hidden])');
  await expect(overlay).toHaveText(new RegExp(`^(${flash}|${burned})$`));
  return (await page.locator('#overlay').textContent()) !== burned;
}

test('pocket game with a drawn die (pie) shows its art and plays to a win', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await openLobbyWithBot(page, 'pocket');

  await pickDie(page, 0, 'pie');
  // Each cheating die exists once: the second pie must be unavailable.
  await page.locator('#loadout-slots .loadout-slot').nth(1).click();
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="pie"]')).toHaveClass(/disabled/);
  await (await showCard(page, 'tooth')).click();
  await expect(page.locator('#dice-picker-modal')).toBeHidden();

  const pieSlots = page.locator('#loadout-slots .die[data-type="pie"]');
  await expect(pieSlots).toHaveCount(1);
  await expect(pieSlots.first()).toHaveClass(/has-art/);

  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();

  let sawPieOnTable = false;
  let inspectedOpponent = false;
  const finished = page.locator('#finished-modal');
  const roll = page.locator('#actions-panel [data-action="roll"]');
  const bank = page.locator('#actions-panel [data-action="score-and-bank"]');

  for (let step = 0; step < 3000 && !(await finished.isVisible()); step++) {
    const pieOnTable = page.locator('#dice-area .die[data-type="pie"]');
    if (!sawPieOnTable && (await pieOnTable.count()) > 0) {
      const first = pieOnTable.first();
      await expect(first).toHaveClass(/has-art/);
      // Every face must be readable: pips or a picture, never blank.
      expect(await first.locator('.pip, .die-glyph').count()).toBeGreaterThan(0);
      sawPieOnTable = true;
    }

    const oppDie = page.locator('#dice-area .die.inspectable').first();
    if (!inspectedOpponent && (await oppDie.count()) > 0) {
      await oppDie.click({ force: true });
      const card = page.locator('#info-card');
      if (await card.isVisible()) {
        await expect(card).toContainText('Кость игрока');
        await expect(card.locator('.prob-bar')).toHaveCount(6);
        await page.keyboard.press('Escape');
        await expect(card).toBeHidden();
        inspectedOpponent = true;
      }
    }

    if ((await roll.isVisible()) && (await roll.isEnabled())) {
      await roll.click();
      await page.waitForTimeout(150);
      continue;
    }
    if ((await bank.isVisible()) && (await bank.isEnabled())) {
      await bank.click();
      await page.waitForTimeout(150);
      continue;
    }
    if ((await selectScoringDice(page)) > 0) {
      await page.waitForTimeout(100);
      continue;
    }
    await page.waitForTimeout(200);
  }

  await expect(finished).toBeVisible();
  expect(sawPieOnTable).toBe(true);
  expect(inspectedOpponent).toBe(true);
  expect(errors).toEqual([]);
});

test('classic mode lets you restyle dice with cosmetic dice only', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await openLobbyWithBot(page, 'classic');
  await expect(page.locator('#loadout-label')).toHaveText('Внешний вид костей:');
  await expect(page.locator('#loadout-hint')).toContainText('сменить облик');

  await page.locator('#loadout-slots .loadout-slot').nth(0).click();
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="loaded"]')).toHaveCount(0);
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="artist_r"]')).toBeVisible();
  await page.locator('#dice-catalog .dice-type-card[data-type="artist_r"]').click();
  await pickDie(page, 1, 'artist_r');
  await expect(page.locator('#loadout-slots .die[data-type="artist_r"]')).toHaveCount(2);

  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();

  const myRoll = page.locator('#actions-panel [data-action="roll"]');
  const myDice = page.locator('#dice-area .die[data-type="artist_r"]');
  await expect.poll(async () => {
    if (await myRoll.isVisible() && await myRoll.isEnabled()) await myRoll.click();
    return myDice.count();
  }, { timeout: 30_000 }).toBeGreaterThan(0);

  const otherTypes = await page.locator('#dice-area .die').evaluateAll((els) =>
    els.map((e) => e.dataset.type).filter((t) => t !== 'artist_r' && t !== 'normal'));
  expect(otherTypes.every((t) => !['loaded', 'pie', 'painted'].includes(t))).toBe(true);
  expect(errors).toEqual([]);
});

test('badge mode: pick a badge, use it on a die, read about it in help', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await openLobbyWithBot(page, 'badge');
  await expect(page.locator('#badge-select')).toBeVisible();
  await page.locator('#badge-slot').click();
  await expect(page.locator('#badge-catalog .badge-card')).toHaveCount(14);
  await page.locator('#badge-catalog .badge-card[data-badge="transmutation"]').click();
  await expect(page.locator('#badge-slot')).toContainText('Бляха превращения');

  await page.locator('#ready-btn').click();
  await expect(page.locator('#badge-bar')).toBeVisible();
  await expect(page.locator('.badge-chip.mine')).toContainText('Бляха превращения');
  await expect(page.locator('.badge-chip.theirs .badge-medallion')).toBeVisible();

  const roll = page.locator('#actions-panel [data-action="roll"]');
  const useBtn = page.locator('.badge-chip.mine .badge-activate');
  await expect.poll(async () => {
    if (await roll.isVisible() && await roll.isEnabled()) await roll.click();
    return useBtn.isEnabled();
  }, { timeout: 90_000, intervals: [500] }).toBe(true);

  await page.keyboard.press('KeyB');
  const targets = page.locator('#dice-area .die.badge-target');
  await expect(targets.first()).toBeVisible();
  await expect(page.locator('.badge-target-hint')).toBeVisible();
  const idx = await targets.first().getAttribute('data-idx');
  await targets.first().click();
  const worked = await badgeWorked(page, 'Превращение!');

  await expect(page.locator('.badge-chip.mine .charge.full')).toHaveCount(0);
  await expect(page.locator('#dice-area .die.badge-target')).toHaveCount(0);
  if (worked) await expect(page.locator(`#dice-area .die[data-idx="${idx}"]`)).toHaveAttribute('data-value', '5');

  await page.keyboard.press('KeyT');
  await page.locator('[data-help-tab="badges"]').click();
  await expect(page.locator('#help-badges .help-badge')).toHaveCount(14);
  expect(errors).toEqual([]);
});

test('phone layout: badges are coins on the score plaques', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLobbyWithBot(page, 'badge');
  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('#badge-bar')).toBeHidden();
  await expect(page.locator('.plaques .score-badge')).toHaveCount(2);

  await page.locator('.plaque.theirs .score-badge').click();
  await expect(page.locator('#info-card')).toContainText('Бляха игрока');
  await expect(page.locator('#info-card .info-use')).toHaveCount(0);

  const indicator = await page.locator('#turn-indicator').boundingBox();
  expect(indicator.height).toBeLessThan(60);
});

test('phone layout: my badge is used from its coin', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLobbyWithBot(page, 'badge');
  await page.locator('#badge-slot').click();
  await page.locator('#badge-catalog .badge-card[data-badge="might"]').click();
  await page.locator('#ready-btn').click();
  const coin = page.locator('.plaque.mine .score-badge.ready'); // an extra die: only before the first roll
  await expect(coin).toBeVisible({ timeout: 45_000 });
  await coin.click();
  await page.locator('#info-card .info-use').click();
  await expect(page.locator('#info-card')).toBeHidden();
  // The bot's own badge may burn the charge, then the turn stays at six dice.
  const armed = await badgeWorked(page, 'Сила!');
  await expect(page.locator('.plaque.mine .charge.full')).toHaveCount(0);
  await expect(page.locator('.plaque.mine .score-badge-flag')).toHaveCount(armed ? 1 : 0);
  await page.locator('#actions-panel [data-action="roll"]').click();
  await expect(page.locator('.dice-area .die')).toHaveCount(armed ? 7 : 6);
});

test('phone layout: the game menu has sound, help and surrender', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 290 });
  await openLobbyWithBot(page, 'classic');
  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('.topbar .brand')).toBeHidden();
  // The dice put aside are a row above the table's dice, sideways too.
  const tray = await page.locator('#locked-tray').boundingBox();
  const area = await page.locator('#dice-area').boundingBox();
  expect(tray.y + tray.height).toBeLessThanOrEqual(area.y + 1);
  expect(tray.width).toBeGreaterThan(area.width - 10);

  const menu = page.locator('#phone-menu');
  const open = () => page.locator('#phone-menu-btn').click();

  await open();
  await menu.locator('[data-action="sound"]').click();
  await expect(menu).toBeHidden();
  const panel = page.locator('#sound-panel');
  await expect(panel.locator('.volume-input')).toBeInViewport();
  await expect(panel.locator('#panel-skip-btn')).toBeInViewport();
  await page.locator('.game-table').click();
  await expect(panel).toBeHidden();

  await open();
  await menu.locator('[data-action="help"]').click();
  await expect(page.locator('#help-modal')).toBeVisible();
  await page.keyboard.press('Escape');

  await open();
  await expect(menu.locator('[data-action="surrender"]')).toBeInViewport();
  await page.mouse.click(600, 200); // a tap past the list only closes the menu
  await expect(menu).toBeHidden();
  await expect(page.locator('#finished-modal')).toBeHidden();
});

test('phone layout: only the table changes when the browser bar hides', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 660 });
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'width', { get: () => 360 });
    Object.defineProperty(screen, 'height', { get: () => 800 });
  });
  await openLobbyWithBot(page, 'classic');
  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();
  const boxes = () => page.evaluate(() => {
    const box = (sel) => document.querySelector(sel).getBoundingClientRect();
    return {
      score: [box('.plaques').top, box('.plaques').height],
      buttons: [window.innerHeight - box('#actions-panel [data-action="roll"]').top, box('#actions-panel [data-action="roll"]').height],
      table: box('.game-table').height,
    };
  });
  await expect(page.locator('[data-action="roll"]')).toBeVisible({ timeout: 60_000 });
  const before = await boxes();
  await page.setViewportSize({ width: 360, height: 716 });
  await page.waitForTimeout(300);
  await expect(page.locator('[data-action="roll"]')).toBeVisible({ timeout: 60_000 });
  const after = await boxes();
  expect(after.score).toEqual(before.score);
  expect(after.buttons).toEqual(before.buttons);
  expect(after.table).toBe(before.table + 56);
});

test('phone layout: the menu opens volume and brightness sliders on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#volume-slider')).toBeHidden();
  await page.locator('#lobby-menu-btn').click();
  await expect(page.locator('#phone-menu [data-action="leave"]')).toBeHidden();
  await expect(page.locator('#phone-menu [data-action="surrender"]')).toBeHidden();
  await page.locator('#phone-menu [data-action="sound"]').click();
  const panel = page.locator('#sound-panel');
  await expect(panel).toBeVisible();

  await panel.locator('.volume-input').fill('30');
  await expect(page.locator('#volume-slider')).toHaveValue('30');
  expect(await page.evaluate(() => localStorage.getItem('kcd2_music_volume'))).toBe('0.3');
  await panel.locator('.brightness-input').fill('80');
  expect(await page.evaluate(() => localStorage.getItem('kcd2_dice_brightness'))).toBe('80');

  await panel.locator('#panel-mute-btn').click();
  await expect(panel.locator('#panel-mute-btn')).toHaveText('🔇');

  await page.locator('.start-sign').click({ position: { x: 5, y: 60 } });
  await expect(panel).toBeHidden();
});

// Everything in the lobby is on the screen at once, nothing scrolls.
async function expectLobbyFits(page, selectors) {
  for (const sel of selectors) await expect(page.locator(sel).first()).toBeInViewport({ ratio: 1 });
  const scrolls = await page.evaluate(() => ['#lobby-waiting', '.lobby-opts', '#lobby-select']
    .filter((s) => { const el = document.querySelector(s); return el.clientHeight && el.scrollHeight > el.clientHeight + 1; }));
  expect(scrolls).toEqual([]);
}

test('phone lobby upright: every setting and «Готов» fit without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 660 });
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'width', { get: () => 360 });
    Object.defineProperty(screen, 'height', { get: () => 800 });
  });
  await page.goto('/');
  await expectLobbyFits(page, ['#create-lobby-btn', '#play-bot-btn', '#join-code-input', '#join-lobby-btn', '#lobby-menu-btn']);

  await page.locator('#play-bot-btn').click();
  await expect(page.locator('#lobby-players [data-action="remove-bot"]')).toBeVisible();
  await page.locator('.mode-option:has(input[value="badge"])').click();
  await expect(page.locator('#badge-slot')).toBeVisible();
  await expectLobbyFits(page, ['#lobby-players', '.mode-options', '#goal-step', '#loadout-slots', '#tier-selector', '#badge-slot', '#ready-btn']);

  await expect(page.locator('#goal-step-value')).toHaveText('9000');
  await page.locator('[data-goal="1"]').click();
  await expect(page.locator('#goal-step-value')).toHaveText('12000');
  await page.locator('[data-goal="-1"]').click();
  await expect(page.locator('#goal-step-value')).toHaveText('9000');
  await page.locator('[data-goal="-1"]').click();
  await expect(page.locator('[data-goal="-1"]')).toBeDisabled();

  await page.locator('[data-action="edit-name"]').click();
  await page.locator('#name-input').fill('Мирослав');
  await page.locator('#name-input').press('Enter');
  await expect(page.locator('.lobby-player.me .name')).toHaveText('Мирослав');
  await expect(page.locator('#name-input')).toBeHidden();

  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('#lobby-menu-btn')).toBeHidden();
});

test('phone lobby sideways: dice on the table, the terms open in a window', async ({ page }) => {
  await page.setViewportSize({ width: 716, height: 278 });
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'width', { get: () => 800 });
    Object.defineProperty(screen, 'height', { get: () => 360 });
    window.shared = [];
    navigator.share = async (data) => { window.shared.push(data.url); };
  });
  await page.goto('/');
  await expectLobbyFits(page, ['#create-lobby-btn', '#play-bot-btn', '#join-lobby-btn']);
  await page.locator('#create-lobby-btn').click();
  await expect(page.locator('#ready-btn')).toBeDisabled();

  await page.locator('#lobby-cond').click();
  await page.locator('.mode-option:has(input[value="badge"])').click();
  await page.locator('.mode-option[data-tier="gold"]').click();
  await expect(page.locator('.mode-option[data-tier="gold"]')).toHaveClass(/checked/);
  await expect(page.locator('#goal-step')).toBeInViewport({ ratio: 1 });
  await page.locator('#settings-close').click();
  await expect(page.locator('#goal-step')).toBeHidden();
  await expect(page.locator('#lobby-cond')).toContainText('золотые');
  await expectLobbyFits(page, ['#loadout-slots', '#badge-slot', '#lobby-cond', '#ready-btn', '#lobby-players']);

  await page.locator('[data-action="invite"]').click();
  const code = await page.locator('#topbar-code-text').textContent();
  expect(await page.evaluate(() => window.shared[0])).toContain(`/?lobby=${code}`);

  await page.locator('#lobby-menu-btn').click();
  await page.locator('#phone-menu [data-action="leave"]').click();
  await expect(page.locator('#create-lobby-btn')).toBeVisible();
  await expect(page.locator('#phone-menu')).toBeHidden();
});

test('dice picker: cheating and cosmetic dice sit on separate tabs', async ({ page }) => {
  await openLobbyWithBot(page, 'pocket');
  await page.locator('#loadout-slots .loadout-slot').nth(0).click();
  const tabs = page.locator('#dice-picker-tabs .help-tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toHaveClass(/active/);
  await expect(tabs.nth(0)).toContainText('Шулерские');
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="loaded"]')).toBeVisible();
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="tooth"]')).toHaveCount(0);

  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveClass(/active/);
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="tooth"]')).toBeVisible();
  await expect(page.locator('#dice-catalog .dice-type-card[data-type="loaded"]')).toHaveCount(0);

  // A slot holding a cosmetic die reopens on the cosmetic tab.
  await page.locator('#dice-catalog .dice-type-card[data-type="tooth"]').click();
  await page.locator('#loadout-slots .loadout-slot').nth(0).click();
  await expect(tabs.nth(1)).toHaveClass(/active/);
  await page.keyboard.press('Escape');
});

// Plays until it is our turn with six fresh dice on the table that we may select.
async function reachOwnSixDice(page) {
  const roll = page.locator('#actions-panel [data-action="roll"]');
  const myDice = page.locator('#dice-area .die:not(.disabled)');
  for (let attempt = 0; attempt < 40; attempt++) {
    await expect(page.locator('#finished-modal')).toBeHidden();
    await expect(roll).toBeEnabled({ timeout: 45000 });
    await roll.click();
    try {
      await expect(myDice).toHaveCount(6, { timeout: 4000 });
      return;
    } catch {
      // Farkle on the first roll: the bot plays its turn, then we roll again.
    }
  }
  throw new Error('never got six selectable dice');
}

function overlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const vp of [{ name: 'phone', width: 390, height: 844 }, { name: 'desktop', width: 1280, height: 800 }]) {
  test(`${vp.name}: selected dice show their names under them without covering other dice`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openLobbyWithBot(page, 'pocket');
    await pickDie(page, 0, 'lu');
    await pickDie(page, 1, 'qi');
    await pickDie(page, 2, 'fer');
    // The longest game, so the bot cannot win while we wait for a turn with six fresh dice.
    if (vp.name === 'desktop') await page.locator('#target-select').selectOption('15000');
    while (vp.name === 'phone' && await page.locator('[data-goal="1"]').isEnabled()) {
      const was = await page.locator('#goal-step-value').textContent();
      await page.locator('[data-goal="1"]').click();
      await expect(page.locator('#goal-step-value')).not.toHaveText(was);
    }
    await expect(page.locator('#target-select')).toHaveValue('15000');
    await page.locator('#ready-btn').click();
    await expect(page.locator('#game')).toBeVisible();
    await reachOwnSixDice(page);

    const area = page.locator('#dice-area');
    const dice = area.locator('.die');
    const labels = area.locator('.die-label');
    await expect(labels).toHaveCount(0);

    for (let i = 0; i < 6; i++) await dice.nth(i).click();
    await expect(labels).toHaveCount(6);
    await page.waitForTimeout(400); // let the dice finish sliding into place

    const names = (await labels.allTextContents()).sort();
    expect(names).toEqual(['Лю', 'Обычная', 'Обычная', 'Обычная', 'Фер', 'Ци']);
    await expect(area.locator('.die-label.special')).toHaveCount(3);

    const areaBox = await area.boundingBox();
    const dieBoxes = [];
    for (let i = 0; i < 6; i++) dieBoxes.push(await dice.nth(i).boundingBox());
    const tagBoxes = [];
    for (let i = 0; i < 6; i++) tagBoxes.push(await labels.nth(i).boundingBox());
    for (const t of tagBoxes) {
      expect(t.x).toBeGreaterThanOrEqual(areaBox.x - 1);
      expect(t.x + t.width).toBeLessThanOrEqual(areaBox.x + areaBox.width + 1);
      expect(t.y + t.height).toBeLessThanOrEqual(areaBox.y + areaBox.height + 1);
    }
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        if (i !== j) expect(overlap(tagBoxes[i], tagBoxes[j]), `tags ${i} and ${j} overlap`).toBe(false);
        // Each tag sits under its own die; it must not cover any die.
        expect(overlap(tagBoxes[i], dieBoxes[j]), `tag ${i} covers die ${j}`).toBe(false);
      }
    }
    await page.screenshot({ path: test.info().outputPath(`labels-${vp.name}.png`) });

    await dice.nth(0).click();
    await expect(labels).toHaveCount(5);
    expect(errors).toEqual([]);
  });
}

test('two players: shared settings, both press «Готов», countdown, game starts for both', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));

  await a.goto('/');
  await a.evaluate(() => localStorage.clear());
  await a.reload();
  await a.locator('#create-lobby-btn').click();
  await expect(a.locator('#lobby-code-text')).toHaveText(/^[A-Z2-9]{5}$/);
  const code = (await a.locator('#lobby-code-text').textContent()).trim();
  await b.goto(`/?lobby=${code}`);
  await expect(b.locator('#lobby-players .lobby-player:not(.waiting)')).toHaveCount(2);

  // A picks the mode; B's lobby follows.
  await a.locator('input[name="game-mode"][value="badge"]').check();
  await expect(b.locator('input[name="game-mode"][value="badge"]')).toBeChecked();
  await expect(b.locator('#tier-selector')).toBeVisible();
  await b.locator('input[name="badge-tier"][value="gold"]').check();
  await expect(a.locator('input[name="badge-tier"][value="gold"]')).toBeChecked();

  await a.locator('#ready-btn').click();
  await expect(a.locator('#ready-btn')).toHaveText('Не готов');
  await expect(b.locator('#lobby-players .ready-mark.ready')).toHaveCount(1);

  // Changing a shared setting clears everyone's ready.
  await b.locator('#target-select').selectOption('12000');
  await expect(a.locator('#target-select')).toHaveValue('12000');
  await expect(a.locator('#ready-btn')).toHaveText('Готов');

  await a.locator('#ready-btn').click();
  await b.locator('#ready-btn').click();
  await expect(a.locator('#lobby-status')).toContainText('игра начнётся через');
  await expect(a.locator('#game')).toBeVisible({ timeout: 6000 });
  await expect(b.locator('#game')).toBeVisible({ timeout: 6000 });
  await expect(a.locator('#turn-indicator')).toContainText('Игра с бляхой');
  expect(errors).toEqual([]);
  await ctxA.close();
  await ctxB.close();
});

test('badge tiers: gold lobby shows gold badges, Fortune rerolls the dice you pick', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openLobbyWithBot(page, 'badge');
  await page.locator('input[name="badge-tier"][value="gold"]').check();
  await expect(page.locator('#badge-slot .badge-medallion')).toHaveAttribute('data-tier', 'gold');
  await expect(page.locator('#badge-slot')).toContainText('золотая · 3 заряда');

  await page.locator('#badge-slot').click();
  await expect(page.locator('#badge-picker-modal h2')).toContainText('золотая');
  await expect(page.locator('#badge-catalog .badge-card[data-badge="headstart"]')).toContainText('1000');
  await expect(page.locator('#badge-catalog .badge-card[data-badge="emperor"]')).toContainText('особая');
  await page.locator('#badge-catalog .badge-card[data-badge="fortune"]').click();
  await expect(page.locator('#badge-slot')).toContainText('до 3 выбранных костей');

  await page.locator('#ready-btn').click();
  await expect(page.locator('.badge-chip.mine .charge')).toHaveCount(2);

  const roll = page.locator('#actions-panel [data-action="roll"]');
  const useBtn = page.locator('.badge-chip.mine .badge-activate');
  await expect.poll(async () => {
    if (await roll.isVisible() && await roll.isEnabled()) await roll.click();
    return useBtn.isEnabled();
  }, { timeout: 90_000, intervals: [500] }).toBe(true);

  await page.keyboard.press('KeyB');
  const targets = page.locator('#dice-area .die.badge-target');
  await expect(targets.first()).toBeVisible();
  await expect(page.locator('.badge-target-hint')).toContainText('до 3 костей');
  await expect(useBtn).toHaveText('Отмена');
  await targets.nth(0).click();
  await targets.nth(1).click();
  await expect(page.locator('#dice-area .die.badge-picked')).toHaveCount(2);
  await expect(useBtn).toHaveText('Перебросить (2)');
  await useBtn.click();
  await badgeWorked(page, 'Фортуна!');
  await expect(page.locator('#dice-area .die.badge-target')).toHaveCount(0);
  await expect(page.locator('.badge-chip.mine .charge.full')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Might: armed before the roll, the turn is played with seven dice', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openLobbyWithBot(page, 'badge');
  await page.locator('#badge-slot').click();
  await page.locator('#badge-catalog .badge-card[data-badge="might"]').click();
  await page.locator('#ready-btn').click();
  // Before the first render «Бросить» is enabled in the markup, even if the bot goes first.
  await expect(page.locator('#badge-bar')).toBeVisible();
  const roll = page.locator('#actions-panel [data-action="roll"]');
  await expect(roll).toBeEnabled({ timeout: 45000 });
  const useBtn = page.locator('.badge-chip.mine .badge-activate');
  await expect(useBtn).toBeEnabled();
  await useBtn.click();
  // If the bot's Бляха защиты burned the charge, the turn stays at six dice.
  const armed = await badgeWorked(page, 'Сила!');
  await expect(page.locator('.badge-chip.mine .charge.full')).toHaveCount(0);
  await roll.click();
  await expect(page.locator('#dice-area .die')).toHaveCount(armed ? 7 : 6, { timeout: 5000 });
  if (armed) await expect(page.locator('.badge-chip.mine')).toContainText('+1 кость в этом ходу');
  expect(errors).toEqual([]);
});

// Every die on the table with its box relative to the table, plus what is selected and labelled.
async function tableLayout(page) {
  return page.evaluate(() => {
    const area = document.getElementById('dice-area').getBoundingClientRect();
    const box = (el) => {
      const r = el.getBoundingClientRect();
      // Rotation grows the bounding box, so compare centres and the untilted size.
      const cx = (r.left + r.right) / 2 - area.left;
      const cy = (r.top + r.bottom) / 2 - area.top;
      return { l: cx - el.offsetWidth / 2, r: cx + el.offsetWidth / 2, t: cy - el.offsetHeight / 2, b: cy + el.offsetHeight / 2 };
    };
    const inside = (b) => b.l >= -1 && b.t >= -1 && b.r <= area.width + 1 && b.b <= area.height + 1;
    const dice = [...document.querySelectorAll('#dice-area .die')];
    const labels = [...document.querySelectorAll('#dice-area .die-label')];
    return {
      width: Math.round(area.width),
      values: dice.map((d) => d.dataset.value).join(','),
      selected: dice.filter((d) => d.classList.contains('selected')).map((d) => d.dataset.idx).join(','),
      labels: labels.map((l) => l.textContent),
      rolling: dice.some((d) => d.classList.contains('rolling')),
      outside: dice.concat(labels).filter((el) => !inside(box(el))).length,
      positions: dice.map((d) => `${d.style.left};${d.style.top}`).join('|'),
    };
  });
}

test('resizing the window keeps the dice on the table, with their selection and labels', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1211, height: 800 });
  await openLobbyWithBot(page, 'pocket');
  await page.locator('#ready-btn').click();
  await expect(page.locator('#game')).toBeVisible();

  // Wait for my own roll with something to select (the bot may start, a roll may be a farkle).
  await expect(async () => {
    const roll = page.locator('#actions-panel [data-action="roll"]');
    if (await roll.isEnabled()) await roll.click();
    expect(await selectScoringDice(page)).toBeGreaterThan(0);
  }).toPass({ timeout: 90_000, intervals: [500] });

  const before = await tableLayout(page);
  expect(before.outside).toBe(0);
  expect(before.labels.length).toBeGreaterThan(0);

  for (const [width, height] of [[375, 812], [812, 375], [1211, 800]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => (await tableLayout(page)).outside, { message: `dice off the table at ${width}x${height}`, timeout: 3000 }).toBe(0);
    await page.waitForTimeout(400);
    const after = await tableLayout(page);
    expect(after.outside).toBe(0);
    expect(after.values).toBe(before.values);
    expect(after.selected).toBe(before.selected);
    expect(after.rolling).toBe(false);
    if (width !== 812) expect(after.labels).toEqual(before.labels);
  }

  // The phone's address bar hides and the table grows a little: dice that still fit stay put.
  await page.setViewportSize({ width: 375, height: 760 });
  await page.waitForTimeout(400);
  const barShown = await tableLayout(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(400);
  expect((await tableLayout(page)).positions).toBe(barShown.positions);

  // Resize in the middle of the roll animation: it runs on, then the dice land on the new table.
  await page.setViewportSize({ width: 1211, height: 800 });
  await page.waitForTimeout(400);
  await page.locator('#actions-panel [data-action="score-and-roll"]').click();
  await expect(page.locator('#dice-area .die.rolling').first()).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.waitForTimeout(500);
  expect((await tableLayout(page)).rolling).toBe(true);
  await expect.poll(async () => (await tableLayout(page)).rolling, { timeout: 5000 }).toBe(false);
  expect((await tableLayout(page)).outside).toBe(0);
});
