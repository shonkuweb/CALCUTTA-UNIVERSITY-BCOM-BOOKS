import { test, expect } from '@playwright/test';

async function unlock(page, password) {
  await page.getByLabel('Access password').fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
}

test('students unlock the responsive shelf, filter books and download chapters', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Unlock the library' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Browse the shelf' })).toHaveCount(0);
  await unlock(page, 'incorrect');
  await expect(page.getByRole('alert')).toContainText('did not match');
  await unlock(page, 'test-library-password-only');
  await expect(page.getByRole('heading', { name: 'Browse the shelf' })).toBeVisible();
  const canvas = page.locator('.scene canvas');
  await expect(canvas).toBeVisible();
  const hero = await canvas.boundingBox();
  await canvas.click({ position: { x: hero.width * 0.51, y: hero.height * 0.43 } });
  await expect(page.getByRole('dialog', { name: 'Business Economics' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Semester 2', exact: true }).click();
  await expect(page.locator('.book-card')).toHaveCount(1);
  await page.getByRole('button', { name: /Business Economics/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download Demand and elasticity' }).click();
  expect((await download).suggestedFilename()).toBe('Demand-and-elasticity.pdf');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'All semesters' }).click();
  await page.getByRole('textbox', { name: 'Search books' }).fill('auditing');
  await expect(page.locator('.book-card')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: /Auditing Principles/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Lock this area' }).click();
  await expect(page.getByRole('heading', { name: 'Unlock the library' })).toBeVisible();
});

test('administrators use a separate password and can add and select books', async ({ page }) => {
  await page.goto('/admin');
  await unlock(page, 'test-library-password-only');
  await expect(page.getByRole('alert')).toContainText('did not match');
  await unlock(page, 'test-admin-password-only');
  await page.getByLabel('Book title').fill('Commerce exam review');
  await page.getByLabel('Subject').fill('Commerce');
  await page.getByRole('button', { name: 'Add book' }).click();
  await expect(page.getByRole('status')).toContainText('Book added');
  await expect(page.getByRole('combobox', { name: 'Book', exact: true })).not.toHaveValue('');
  await expect(page.getByRole('button', { name: 'Upload PDF' })).toBeDisabled();
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Commerce exam review/ })).toBeVisible();
});
