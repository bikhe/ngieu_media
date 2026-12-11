import { test, expect, Page, Locator, APIRequestContext, request as playwrightRequest } from '@playwright/test';

const API_BASE = 'http://127.0.0.1:5199/api';

// Credentials come from the environment; never commit real ones.
const E2E_ADMIN_USER = 'admin';
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD;
const E2E_MEDIA_USER = 'testdata_operator';
const E2E_MEDIA_PASSWORD = process.env.E2E_MEDIA_PASSWORD;
const sessions: APIRequestContext[] = [];
const createdEvents: { session: APIRequestContext; id: number }[] = [];

const suiteDate = new Date();

function dateInDays(days: number) {
  const date = new Date(suiteDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function joinThroughUI(page: Page, button: Locator, eventId: number) {
  const [response] = await Promise.all([
    page.waitForResponse(response =>
      new URL(response.url()).pathname === `/api/events/${eventId}/take_task/` &&
      response.request().method() === 'POST'
    ),
    button.click(),
  ]);
  expect(response.status(), await response.text()).toBe(200);
}

// Helper: Log in via the cookie-based token endpoint. Returns an API request
// context whose cookie jar holds the httpOnly auth cookies.
async function loginSession(username = E2E_ADMIN_USER, password = E2E_ADMIN_PASSWORD): Promise<APIRequestContext> {
  if (!password) {
    throw new Error(`E2E password for "${username}" is not set (set E2E_ADMIN_PASSWORD / E2E_MEDIA_PASSWORD)`);
  }
  const session = await playwrightRequest.newContext();
  try {
    const res = await session.post(`${API_BASE}/token/`, { data: { username, password } });
    expect(res.ok(), `Login for ${username} returned ${res.status()}`).toBe(true);
    const storageState = await session.storageState();
    const csrf = storageState.cookies.find(cookie => cookie.name === 'csrftoken');
    if (!csrf) throw new Error('Login did not set a CSRF cookie');
    const authenticated = await playwrightRequest.newContext({
      storageState,
      extraHTTPHeaders: { 'X-CSRFToken': csrf.value },
    });
    sessions.push(authenticated);
    return authenticated;
  } finally {
    await session.dispose();
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('app_setup_completed', 'true');
  });
});

test.afterEach(async () => {
  try {
    for (const { session, id } of createdEvents.splice(0)) {
      const response = await session.delete(`${API_BASE}/events/${id}/`);
      expect(response.status(), `Delete test event ${id}`).toBe(204);
    }
  } finally {
    await Promise.all(sessions.splice(0).map(session => session.dispose()));
  }
});

// Helper: Authenticate Playwright Page (auth cookies are shared with the page)
async function authenticatePage(page: Page, username = E2E_ADMIN_USER, password = E2E_ADMIN_PASSWORD) {
  if (!password) {
    throw new Error(`E2E password for "${username}" is not set (set E2E_ADMIN_PASSWORD / E2E_MEDIA_PASSWORD)`);
  }
  const res = await page.request.post(`${API_BASE}/token/`, { data: { username, password } });
  if (!res.ok()) {
    throw new Error(`Failed to authenticate page as ${username}: ${res.status()}`);
  }
  await page.goto('/', { waitUntil: 'domcontentloaded' });
}

// Helper: Create Event via API
async function createEvent(session: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const payload = {
    title: `E2E Event ${Date.now()}_${Math.random().toString(36).substring(7)}`,
    date: dateInDays(0),
    time: '12:00:00',
    end_time: '14:00:00',
    status: 'OPEN',
    format: 'OFFLINE',
    max_participants: 2,
    required_skill: 'ANY',
    content_type: 'PHOTO',
    ...overrides,
  };

  const res = await session.post(`${API_BASE}/events/`, { data: payload });

  if (!res.ok()) {
    const errText = await res.text();
    throw new Error(`Failed to create event: ${res.status()} ${errText}`);
  }
  const event = await res.json();
  createdEvents.push({ session, id: event.id });
  return event;
}

// Helper: Patch Event via API
async function patchEvent(session: APIRequestContext, eventId: number, data: Record<string, unknown>) {
  const res = await session.patch(`${API_BASE}/events/${eventId}/`, { data });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

// Helper: Fetch Event by ID
async function fetchEvent(session: APIRequestContext, eventId: number) {
  const res = await session.get(`${API_BASE}/events/${eventId}/`);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}

// Helper: Take Task via API
async function takeTaskAPI(session: APIRequestContext, eventId: number, expectedStatus = 200) {
  const res = await session.post(`${API_BASE}/events/${eventId}/take_task/`, { data: { equipment_ids: [] } });
  expect(res.status(), await res.text()).toBe(expectedStatus);
}

// ==========================================
// FEATURE 1: Event Creation Optional Deadline (R1)
// ==========================================

test.describe('Feature 1: Event Creation Optional Deadline', () => {
  // Tier 1: Basic Functional Tests
  test('T1.1 Create Event With Explicit ISO Deadline', async ({ page }) => {
    const admin = await loginSession();
    const explicitDeadline = `${dateInDays(21)}T23:59:00Z`;
    const event = await createEvent(admin, {
      title: `F1 T1.1 ${Date.now()}`,
      deadline: explicitDeadline,
    });

    expect(event.deadline).toBeTruthy();
    expect(event.deadline).toContain(dateInDays(21));

    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T1.2 Reject an empty string as an invalid API deadline', async () => {
    const admin = await loginSession();
    const result = await admin.post(`${API_BASE}/events/`, {
      data: { title: 'Invalid deadline', date: dateInDays(0), deadline: '' },
    });
    expect(result.status()).toBe(400);
    expect(await result.json()).toHaveProperty('deadline');
  });

  test('T1.3 Create Event With Null Deadline (Null fallback)', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F1 T1.3 ${Date.now()}`,
      deadline: null,
    });

    expect(event.deadline).toBeTruthy();
    const eventDate = new Date(event.date);
    const expectedDeadline = new Date(eventDate);
    expectedDeadline.setUTCDate(expectedDeadline.getUTCDate() + 7);
    const expectedDateStr = expectedDeadline.toISOString().split('T')[0];
    expect(event.deadline).toContain(expectedDateStr);

    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T1.4 Edit Event - Add Deadline', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F1 T1.4 ${Date.now()}`,
      deadline: null,
    });

    const updatedDeadline = `${dateInDays(21)}T23:59:00Z`;
    const updatedEvent = await patchEvent(admin, event.id, { deadline: updatedDeadline });

    expect(updatedEvent.deadline).toContain(dateInDays(21));

    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T1.5 Edit Event - Remove Deadline and Recalculate Fallback', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F1 T1.5 ${Date.now()}`,
      deadline: `${dateInDays(21)}T23:59:00Z`,
    });

    const updatedEvent = await patchEvent(admin, event.id, { deadline: null });

    expect(updatedEvent.deadline).not.toContain(dateInDays(21));
    const eventDate = new Date(event.date);
    const expectedDeadline = new Date(eventDate);
    expectedDeadline.setUTCDate(expectedDeadline.getUTCDate() + 7);
    const expectedDateStr = expectedDeadline.toISOString().split('T')[0];
    expect(updatedEvent.deadline).toContain(expectedDateStr);
  });

  // Tier 2: Boundary & Edge Tests
  test('T2.1 Event With Same-Day Deadline', async ({ page }) => {
    const admin = await loginSession();
    const todayStr = dateInDays(0);
    const sameDayDeadline = `${todayStr}T23:59:59Z`;
    const event = await createEvent(admin, {
      title: `F1 T2.1 ${Date.now()}`,
      deadline: sameDayDeadline,
    });

    expect(event.deadline).toContain(todayStr);
    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T2.2 Event With Far-Future Deadline', async ({ page }) => {
    const admin = await loginSession();
    const farFuture = `${dateInDays(3650)}T12:00:00Z`;
    const event = await createEvent(admin, {
      title: `F1 T2.2 ${Date.now()}`,
      deadline: farFuture,
    });

    expect(event.deadline).toContain(dateInDays(3650));
    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T2.3 Event With Deadline After Event End Time', async ({ page }) => {
    const admin = await loginSession();
    const todayStr = dateInDays(0);
    const postEndDeadline = `${todayStr}T15:00:00Z`;
    const event = await createEvent(admin, {
      title: `F1 T2.3 ${Date.now()}`,
      time: '12:00:00',
      end_time: '14:00:00',
      deadline: postEndDeadline,
    });

    expect(event.deadline).toContain('15:00:00');
    await authenticatePage(page);
    await expect(page.locator(`text=${event.title}`)).toBeVisible();
  });

  test('T2.4 Multiple Consecutive Deadline Toggles', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F1 T2.4 ${Date.now()}`,
      deadline: null,
    });

    // 1st update: set explicit
    await patchEvent(admin, event.id, { deadline: `${dateInDays(22)}T00:00:00Z` });
    let check = await fetchEvent(admin, event.id);
    expect(check.deadline).toContain(dateInDays(22));

    // 2nd update: clear deadline
    await patchEvent(admin, event.id, { deadline: null });
    check = await fetchEvent(admin, event.id);
    expect(check.deadline).not.toContain(dateInDays(22));

    // 3rd update: set another explicit
    await patchEvent(admin, event.id, { deadline: `${dateInDays(90)}T18:00:00Z` });
    check = await fetchEvent(admin, event.id);
    expect(check.deadline).toContain(dateInDays(90));
  });

  test('T2.5 Omitted Deadline Field in Creation Payload', async ({ page }) => {
    const admin = await loginSession();
    // Call API without deadline property at all
    const res = await admin.post(`${API_BASE}/events/`, { data: {
      title: `F1 T2.5 ${Date.now()}`,
      date: dateInDays(0),
      time: '10:00:00',
      status: 'OPEN',
      max_participants: 2,
      required_skill: 'ANY',
      content_type: 'PHOTO',
      location: '',
    } });
    expect(res.status()).toBe(201);
    const data = await res.json();
    createdEvents.push({ session: admin, id: data.id });
    expect(data.deadline).toBeTruthy();
  });
});

// ==========================================
// FEATURE 2: Admin Attendance Button (R2)
// ==========================================

test.describe('Feature 2: Admin Attendance Button', () => {
  // Tier 1: Basic Functional Tests
  test('T1.1 Admin Join Button Visible on OPEN event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T1.1 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).toBeVisible();
  });

  test('T1.2 Admin Joins Event via UI button', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T1.2 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    const joinBtn = card.locator('button:has-text("Пойти на мероприятие")');
    await expect(joinBtn).toBeVisible();
    await joinThroughUI(page, joinBtn, event.id);

    // Verify button disappears after joining
    await expect(joinBtn).not.toBeVisible({ timeout: 10000 });

    // Verify backend confirms admin participation
    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'admin')).toBe(true);
  });

  test('T1.3 Admin Already Joined State Hides Button', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T1.3 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    // Join via API first
    await takeTaskAPI(admin, event.id);

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).not.toBeVisible();
  });

  test('T1.4 Admin can join an event in progress with room left', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T1.4 ${Date.now()}`,
      status: 'IN_PROGRESS',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await joinThroughUI(page, card.getByRole('button', { name: 'Пойти на мероприятие' }), event.id);
    expect((await fetchEvent(admin, event.id)).media_participants).toEqual([
      expect.objectContaining({ username: E2E_ADMIN_USER }),
    ]);
  });

  test('T1.5 Admin Join Button Hidden on COMPLETED Event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T1.5 ${Date.now()}`,
      status: 'COMPLETED',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).not.toBeVisible();
  });

  // Tier 2: Boundary & Capacity Tests
  test('T2.1 Admin Joins Event with Max Capacity 1', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T2.1 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 1,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    const joinBtn = card.locator('button:has-text("Пойти на мероприятие")');
    await expect(joinBtn).toBeVisible();
    await joinThroughUI(page, joinBtn, event.id);

    await expect(joinBtn).not.toBeVisible({ timeout: 10000 });
    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(1);
  });

  test('T2.2 Admin Join Button Hidden When Event is Full', async ({ page }) => {
    const admin = await loginSession();
    const media = await loginSession(E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);

    const event = await createEvent(admin, {
      title: `F2 T2.2 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 1,
    });

    // Media user joins, filling the 1 slot
    await takeTaskAPI(media, event.id);

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).not.toBeVisible();
  });

  test('T2.3 Admin Joins Near Capacity (1 of 2 spots taken)', async ({ page }) => {
    const admin = await loginSession();
    const media = await loginSession(E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);

    const event = await createEvent(admin, {
      title: `F2 T2.3 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    // Media user takes first spot
    await takeTaskAPI(media, event.id);

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    const joinBtn = card.locator('button:has-text("Пойти на мероприятие")');
    await expect(joinBtn).toBeVisible();
    await joinThroughUI(page, joinBtn, event.id);

    await expect(joinBtn).not.toBeVisible({ timeout: 10000 });
    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(2);
  });

  test('T2.4 Admin Join Preserved Across Page Reload', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T2.4 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await joinThroughUI(page, card.locator('button:has-text("Пойти на мероприятие")'), event.id);

    // Reload page and verify state persists
    await page.reload();
    const reloadedCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(reloadedCard).toBeVisible();
    await expect(reloadedCard.getByRole('button', { name: 'Пойти на мероприятие' })).toHaveCount(0);
  });

  test('T2.5 Admin Attendance Button on PENDING Event is Not Shown', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F2 T2.5 ${Date.now()}`,
      status: 'PENDING',
      max_participants: 2,
    });

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).not.toBeVisible();
  });
});

// ==========================================
// FEATURE 3: Media Self-Signup (R3)
// ==========================================

test.describe('Feature 3: Media Self-Signup', () => {
  // Tier 1: Basic Functional Tests
  test('T1.1 Media Signup Button Visible on OPEN Event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T1.1 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Я пойду")')).toBeVisible();
  });

  test('T1.2 Media User Signs Up via UI', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T1.2 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    const signupBtn = card.locator('button:has-text("Я пойду")');
    await expect(signupBtn).toBeVisible();
    await joinThroughUI(page, signupBtn, event.id);


    // Verify backend confirms media participation
    await expect(signupBtn).not.toBeVisible({ timeout: 10000 });
    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'testdata_operator')).toBe(true);
  });

  test('T1.3 Media Already Joined State Hides Signup Button', async ({ page }) => {
    const admin = await loginSession();
    const media = await loginSession(E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);

    const event = await createEvent(admin, {
      title: `F3 T1.3 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    // Join via API first
    await takeTaskAPI(media, event.id);

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    await page.getByRole('button', { name: 'Мои задачи' }).click();
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await expect(card.locator('button:has-text("Я пойду")')).not.toBeVisible();
  });

  test('T1.4 Media can join an event in progress with room left', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T1.4 ${Date.now()}`,
      status: 'IN_PROGRESS',
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await joinThroughUI(page, card.getByRole('button', { name: 'Я пойду' }), event.id);
    expect((await fetchEvent(admin, event.id)).media_participants).toEqual([
      expect.objectContaining({ username: E2E_MEDIA_USER }),
    ]);
  });

  test('T1.5 Media Signup Button Hidden on COMPLETED Event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T1.5 ${Date.now()}`,
      status: 'COMPLETED',
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    await expect(page.getByRole('heading', { name: 'Свободные' })).toBeVisible();
    await expect(page.getByText(event.title, { exact: true })).toHaveCount(0);
  });

  test('T2.1 Media User Signs Up for Event with Max Capacity 1', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T2.1 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 1,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await joinThroughUI(page, card.locator('button:has-text("Я пойду")'), event.id);


    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(1);
  });

  test('T2.2 Media Signup Button Hidden When Event is Full', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T2.2 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 1,
    });

    // Admin joins, filling the 1 slot
    await takeTaskAPI(admin, event.id);

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    await expect(page.getByRole('heading', { name: 'Свободные' })).toBeVisible();
    await expect(page.getByText(event.title, { exact: true })).toHaveCount(0);
  });

  test('T2.3 Media User Signs Up Near Capacity (1 of 2 spots taken)', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T2.3 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    // Admin takes first spot
    await takeTaskAPI(admin, event.id);

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    const signupBtn = card.locator('button:has-text("Я пойду")');
    await expect(signupBtn).toBeVisible();
    await joinThroughUI(page, signupBtn, event.id);


    await expect(signupBtn).not.toBeVisible({ timeout: 10000 });
    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(2);
  });

  test('T2.4 Media User Signup State Preserved on Page Reload', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `F3 T2.4 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    await joinThroughUI(page, card.locator('button:has-text("Я пойду")'), event.id);


    await page.reload();
    await page.getByRole('button', { name: 'Мои задачи' }).click();
    const reloadedCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(reloadedCard).toBeVisible();
    await expect(reloadedCard.getByRole('button', { name: 'Я пойду' })).toHaveCount(0);
  });

  test('T2.5 Media User Cannot Sign Up if Required Skill Mismatches', async ({ page }) => {
    const admin = await loginSession();
    // testdata_operator has ANY skill level; an event requiring PRO skill with features enabled
    const event = await createEvent(admin, {
      title: `F3 T2.5 ${Date.now()}`,
      status: 'OPEN',
      max_participants: 2,
      required_skill: 'PRO',
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();
    const media = await loginSession(E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    await takeTaskAPI(media, event.id, 403);
    expect((await fetchEvent(admin, event.id)).media_participants).toHaveLength(0);
  });
});

// ==========================================
// TIER 3: Pairwise Coverage
// ==========================================

test.describe('Tier 3: Pairwise Coverage', () => {
  test('Pairwise 1: Feature 1 & 2 - Admin creates event with explicit deadline and joins it', async ({ page }) => {
    const admin = await loginSession();
    const explicitDeadline = `${dateInDays(14)}T23:59:00Z`;
    const event = await createEvent(admin, {
      title: `Pairwise F1+F2 ${Date.now()}`,
      deadline: explicitDeadline,
      max_participants: 2,
    });

    expect(event.deadline).toContain(dateInDays(14));

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    const joinBtn = card.locator('button:has-text("Пойти на мероприятие")');
    await expect(joinBtn).toBeVisible();
    await joinThroughUI(page, joinBtn, event.id);
    await expect(joinBtn).not.toBeVisible({ timeout: 10000 });

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'admin')).toBe(true);
    expect(updated.deadline).toContain(dateInDays(14));
  });

  test('Pairwise 2: Feature 1 & 3 - Admin creates event with no deadline and Media user joins', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `Pairwise F1+F3 ${Date.now()}`,
      deadline: null,
      max_participants: 2,
    });

    // Verify 7-day fallback deadline was generated
    expect(event.deadline).toBeTruthy();

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    const signupBtn = card.locator('button:has-text("Я пойду")');
    await expect(signupBtn).toBeVisible();
    await joinThroughUI(page, signupBtn, event.id);


    await expect(signupBtn).not.toBeVisible({ timeout: 10000 });

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'testdata_operator')).toBe(true);
  });

  test('Pairwise 3: Feature 2 & 3 - Admin and Media user both join same event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `Pairwise F2+F3 ${Date.now()}`,
      max_participants: 2,
    });

    // 1. Admin joins via UI
    await authenticatePage(page);
    const adminCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(adminCard).toBeVisible();
    await joinThroughUI(page, adminCard.locator('button:has-text("Пойти на мероприятие")'), event.id);

    // 2. Media user joins via UI
    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const mediaCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(mediaCard).toBeVisible();
    const signupBtn = mediaCard.locator('button:has-text("Я пойду")');
    await expect(signupBtn).toBeVisible();
    await joinThroughUI(page, signupBtn, event.id);


    await expect(signupBtn).not.toBeVisible({ timeout: 10000 });

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(2);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'admin')).toBe(true);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'testdata_operator')).toBe(true);
  });
});

// ==========================================
// TIER 4: Real-World Application Scenarios
// ==========================================

test.describe('Tier 4: Real-World Scenarios', () => {
  test('Scenario 1: Full event lifecycle by admin: create (no deadline), admin self-signup', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `Scenario 1 ${Date.now()}`,
      deadline: null,
      max_participants: 3,
    });

    expect(event.deadline).toBeTruthy();

    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    await joinThroughUI(page, card.locator('button:has-text("Пойти на мероприятие")'), event.id);

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'admin')).toBe(true);
  });

  test('Scenario 2: Media user signs up for event created by admin without deadline', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `Scenario 2 ${Date.now()}`,
      deadline: null,
      max_participants: 2,
    });

    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    await joinThroughUI(page, card.locator('button:has-text("Я пойду")'), event.id);

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.some((p: { username?: string }) => p.username === 'testdata_operator')).toBe(true);
  });

  test('Scenario 3: Admin and Media user both sign up for the same event', async ({ page }) => {
    const admin = await loginSession();
    const event = await createEvent(admin, {
      title: `Scenario 3 ${Date.now()}`,
      max_participants: 2,
    });

    // Admin joins
    await authenticatePage(page);
    const adminCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(adminCard).toBeVisible();
    await joinThroughUI(page, adminCard.locator('button:has-text("Пойти на мероприятие")'), event.id);

    // Media user joins
    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const mediaCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(mediaCard).toBeVisible();
    await joinThroughUI(page, mediaCard.locator('button:has-text("Я пойду")'), event.id);

    const updated = await fetchEvent(admin, event.id);
    expect(updated.media_participants.length).toBe(2);
  });

  test('Scenario 4: Event fills up via media user signups, admin attempts to join', async ({ page }) => {
    const admin = await loginSession();
    const media = await loginSession(E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);

    const event = await createEvent(admin, {
      title: `Scenario 4 ${Date.now()}`,
      max_participants: 1,
    });

    // Media user fills the event
    await takeTaskAPI(media, event.id);

    // Admin views event
    await authenticatePage(page);
    const card = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(card).toBeVisible();

    // Verify join button is hidden because event is at full capacity
    await expect(card.locator('button:has-text("Пойти на мероприятие")')).not.toBeVisible();
  });

  test('Scenario 5: Complex multi-role interactions on event', async ({ page }) => {
    const admin = await loginSession();
    // 1. Create with no deadline
    const event = await createEvent(admin, {
      title: `Scenario 5 ${Date.now()}`,
      deadline: null,
      max_participants: 2,
    });

    // 2. Admin edits deadline to explicit date
    const updatedDeadline = `${dateInDays(3)}T20:00:00Z`;
    await patchEvent(admin, event.id, { deadline: updatedDeadline });

    // 3. Media user signs up
    await authenticatePage(page, E2E_MEDIA_USER, E2E_MEDIA_PASSWORD);
    const mediaCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(mediaCard).toBeVisible();
    await joinThroughUI(page, mediaCard.locator('button:has-text("Я пойду")'), event.id);

    // 4. Admin signs up
    await authenticatePage(page);
    const adminCard = page.locator('.MuiCard-root', { hasText: event.title });
    await expect(adminCard).toBeVisible();
    await joinThroughUI(page, adminCard.locator('button:has-text("Пойти на мероприятие")'), event.id);

    // 5. Verify final state
    const finalEvent = await fetchEvent(admin, event.id);
    expect(finalEvent.deadline).toContain(dateInDays(3));
    expect(finalEvent.media_participants.length).toBe(2);
    expect(finalEvent.media_participants.some((p: { username?: string }) => p.username === 'admin')).toBe(true);
    expect(finalEvent.media_participants.some((p: { username?: string }) => p.username === 'testdata_operator')).toBe(true);
  });
});
