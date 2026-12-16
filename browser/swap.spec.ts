import { expect, test } from '@playwright/test'

// The viral loop is the product: a reader lands on a desk, swaps one chair, and gets a head-to-head
// they can post. These run in sample mode (no key) so they cost no upstream reads.

const DESK = '900000--900010--900020'
const RIVAL = '900001--900011--900021'

test('a head-to-head shows both sides, not one desk and a footnote', async ({ page }) => {
  const response = await page.goto(`/d/${DESK}?vs=${RIVAL}`)
  expect(response?.status()).toBe(200)
  const matchup = page.locator('section.matchup')
  await expect(matchup).toHaveCount(1)
  await expect(matchup.getByText('Baseline · before the swap')).toHaveCount(1)
  await expect(matchup.getByText('Your desk · after the swap')).toHaveCount(1)
  // Two desks of three seats each, and still one page heading.
  await expect(page.locator('h1')).toHaveCount(1)
  await expect(page.locator('article, section').first()).toBeVisible()
})

test('the share link carries the challenger so the loop can be replayed', async ({ page }) => {
  await page.goto(`/d/${DESK}?vs=${RIVAL}`)
  // The copy button holds the same url the post is built from.
  await expect(page.getByRole('button', { name: /copy this desk link/i })).toHaveCount(1)
  const post = page.locator('a[href*="x.com/intent"]').first()
  await expect(post).toHaveCount(1)
  const href = decodeURIComponent((await post.getAttribute('href')) ?? '')
  expect(href).toContain('/d/' + DESK + '?vs=' + RIVAL)
  // The post states a direction, so a reader never has to work out who won.
  expect(href).toMatch(/beats|trail|dead level/)
})

test('every swap in the drawer is a real three-seat desk, never a 404', async ({
  page,
  request,
}) => {
  await page.goto(`/d/${DESK}?vs=${RIVAL}`)
  const hrefs = await page
    .locator('a[href^="/d/"]')
    .evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href') ?? ''))
  const paths = [...new Set(hrefs)].map((href) => href.split('?')[0])
  expect(paths.length).toBeGreaterThan(6)
  for (const path of paths) {
    const ids = path.replace('/d/', '').split('--')
    // A duplicated id is the 400/404 trap the drawer used to link into.
    expect(new Set(ids).size, path).toBe(3)
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
  }
})

test('a garbage ?vs= is ignored instead of breaking the desk', async ({ page }) => {
  for (const vs of ['garbage', '1--2', '900000--900000--900010', '']) {
    const response = await page.goto(`/d/${DESK}?vs=${vs}`)
    expect(response?.status(), vs).toBe(200)
    await expect(page.locator('section.matchup')).toHaveCount(0)
    await expect(page.locator('h1')).toHaveCount(1)
  }
})
