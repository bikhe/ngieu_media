import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

async function login(page: Page, username: string, password: string) {
  await page.getByLabel('Имя пользователя (логин)').fill(username);
  await page.getByLabel(/^Пароль/).fill(password);
  const [response] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/token/'),
    page.getByRole('button', { name: 'ВОЙТИ', exact: true }).click(),
  ]);
  if (response.ok()) await page.waitForURL('/', { waitUntil: 'domcontentloaded' });
  return response.status();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('app_setup_completed', 'true'));
});

test('privacy information is public and Telegram does not sign in automatically', async ({ page }) => {
  const calls: string[] = [];
  page.on('request', request => {
    if (request.url().includes('/telegram/') || request.url().includes('telegram-web-app.js')) calls.push(request.url());
  });
  await page.goto('/login#tgWebAppData=example');
  await expect(page.getByRole('link', { name: 'Обработка персональных данных' })).toHaveAttribute('href', '/privacy');
  await page.getByRole('button', { name: 'Войти через Telegram' }).click();
  await expect(page.getByRole('alert')).toContainText('отключён');
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Обработка персональных данных' })).toBeVisible();
  expect(calls).toEqual([]);
});

test('the event stream does not expose a credential in the URL', async ({ page }) => {
  const stream = page.waitForRequest(request => new URL(request.url()).pathname === '/api/updates/stream');
  await page.goto('/login');
  await login(page, 'testdata_operator', process.env.E2E_MEDIA_PASSWORD!);
  expect([...new URL((await stream).url()).searchParams.keys()]).toEqual(['since_id']);
  const ticket = (await page.context().cookies()).find(cookie => cookie.name === 'stream_ticket');
  expect(ticket?.httpOnly).toBe(true);
});

test('warehouse redirects anonymous visitors and denies access to a media user', async ({ page }) => {
  await page.goto('/warehouse');
  await expect(page).toHaveURL(/\/login$/);

  expect(await login(page, 'testdata_operator', process.env.E2E_MEDIA_PASSWORD!)).toBe(200);
  await page.goto('/warehouse');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Свободные' })).toBeVisible();
});

test('a media user changes their password from their profile and signs in again', async ({ page }) => {
  const username = 'profile_e2e';
  const originalPassword = process.env.E2E_PROFILE_PASSWORD!;
  const newPassword = `e2e-${randomUUID()}`;

  await page.goto('/login');
  expect(await login(page, username, originalPassword)).toBe(200);
  await page.getByRole('button', { name: 'Открыть профиль' }).click();

  const profile = page.getByRole('dialog');
  await expect(profile.getByText('Мой профиль')).toBeVisible();
  await profile.getByRole('button', { name: /Сменить пароль/ }).click();
  await profile.getByLabel('Текущий пароль').fill('incorrect-e2e-password');
  await profile.getByLabel('Новый пароль').fill(newPassword);

  const savePassword = async (alertText: RegExp) => {
    const alert = page.waitForEvent('dialog').then(async alert => {
      const message = alert.message();
      await alert.accept();
      expect(message).toMatch(alertText);
    });
    const [response] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/users/change_password/'),
      profile.getByRole('button', { name: 'Сохранить', exact: true }).click(),
    ]);
    await alert;
    return response.status();
  };

  expect(await savePassword(/Неверный старый пароль/)).toBe(400);
  await expect(profile).toBeVisible();
  await profile.getByLabel('Текущий пароль').fill(originalPassword);
  expect(await savePassword(/Профиль и пароль успешно изменены/)).toBe(200);
  await expect(profile).toBeHidden();

  try {
    await page.getByRole('button', { name: 'Открыть профиль' }).click();
    await profile.getByRole('button', { name: /Выйти из аккаунта/ }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.context().cookies()).map(cookie => cookie.name)).not.toContain('access');

    expect(await login(page, username, originalPassword)).toBe(401);
    await expect(page.getByRole('alert')).toBeVisible();
    expect(await login(page, username, newPassword)).toBe(200);
    await expect(page.getByRole('heading', { name: 'Свободные' })).toBeVisible();
  } finally {
    const reset = await page.request.post('/api/token/', { data: { username, password: newPassword } });
    expect(reset.status()).toBe(200);
    const csrf = (await page.context().cookies()).find(cookie => cookie.name === 'csrftoken');
    const restored = await page.request.post('/api/users/change_password/', {
      headers: { 'X-CSRFToken': csrf!.value },
      data: { old_password: newPassword, new_password: originalPassword },
    });
    expect(restored.status()).toBe(200);
  }
});

test('an administrator adds, updates, and removes equipment in the warehouse', async ({ page }) => {
  const name = `Камера ${randomUUID()}`;
  await page.goto('/login');
  expect(await login(page, 'admin', process.env.E2E_ADMIN_PASSWORD!)).toBe(200);
  await page.getByText('Склад', { exact: true }).click();
  await page.getByRole('button', { name: 'Добавить технику' }).click();
  const form = page.getByRole('dialog');
  const save = form.getByRole('button', { name: 'Сохранить', exact: true });

  await save.click();
  await expect(form.getByText('Введите название оборудования')).toBeVisible();
  await form.getByLabel('Название').fill(name);
  await form.getByLabel('Общее количество').fill('2');
  await save.click();

  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row.getByText('2 шт.', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: 'Изм.', exact: true }).click();
  await form.getByLabel('Общее количество').fill('3');
  await save.click();
  await expect(row.getByText('3 шт.', { exact: true })).toBeVisible();

  await page.reload();
  await expect(row.getByText('3 шт.', { exact: true })).toBeVisible();
  const confirmation = page.waitForEvent('dialog').then(dialog => dialog.accept());
  await row.getByRole('button', { name: 'Удал.', exact: true }).click();
  await confirmation;
  await expect(row).toHaveCount(0);
});

test.describe('mobile admin', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('creates an event without a deadline and sees it after reload', async ({ page }) => {
    const title = `Мобильная съёмка ${randomUUID()}`;
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 1);
    const dateString = date.toISOString().slice(0, 10);

    await page.goto('/login');
    expect(await login(page, 'admin', process.env.E2E_ADMIN_PASSWORD!)).toBe(200);
    await page.getByRole('button', { name: 'Создать', exact: true }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Название').fill(title);
    await form.getByLabel('Дата', { exact: true }).fill(dateString);
    const [result] = await Promise.all([
      page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/events/' && response.request().method() === 'POST'
      ),
      form.getByRole('button', { name: 'Сохранить', exact: true }).click(),
    ]);

    expect(result.status(), await result.text()).toBe(201);
    date.setUTCDate(date.getUTCDate() + 7);
    expect((await result.json()).deadline).toBe(`${date.toISOString().slice(0, 10)}T23:59:59Z`);
    await expect(form).toBeHidden();
    await page.reload();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
