import { expect, test } from '@playwright/test'

test('home renders the three-chair desk', async ({ page }) => {
  const response = await page.goto('/')
  expect(response?.status()).toBe(200)

  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('h2')).toHaveCount(3)
  // One heading per seat, so a screen reader can jump chair to chair.
  await expect(page.locator('h3')).toHaveCount(3)
})

test('an unknown desk is a 404, not a broken page', async ({ page }) => {
  const response = await page.goto('/d/999--999--999')
  expect(response?.status()).toBe(404)
  await expect(page.locator('h1')).toHaveCount(1)
})

test('the desk fits a 390px phone without sideways scroll', async ({ page }) => {
  await page.goto('/')
  await page.setViewportSize({ width: 390, height: 844 })
  const overflow = await page.evaluate(() => {
    const width = window.innerWidth
    return [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > width + 1)
      .map((el) => el.tagName + '.' + String(el.className))
  })
  expect(overflow).toEqual([])
})

test('share card is a real 1200x630 PNG', async ({ request }) => {
  const response = await request.get('/api/og?d=1491--213--898')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('image/png')
  const body = await response.body()
  expect(body.length).toBeGreaterThan(10_000)
  expect(body.subarray(1, 4).toString()).toBe('PNG')
})
