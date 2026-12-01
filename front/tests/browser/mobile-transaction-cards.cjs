// Run against a served Pico build with PICO_TEST_URL and Playwright Core + Chrome installed.
// The isolated browser uses Pico's demo data. No Firefly account is needed.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { chromium, devices } = require('playwright-core')

async function swipeLeft(page, target) {
  await target.scrollIntoViewIfNeeded()
  const { x, y, width, height } = await target.boundingBox()
  const cdp = await page.context().newCDPSession(page)
  const point = (fraction) => [{ x: x + width * fraction, y: y + height / 2 }]
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0.85) })
    for (let step = 1; step <= 10; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(0.85 - step * 0.065) })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await cdp.detach()
  }
}

test('mobile receipts fit the card and reveal notes and hidden tags in place', async () => {
  const { createDemoSeed } = await import('../../core/demo/DemoSeed.js')
  const db = createDemoSeed()
  const names = ['smart-processor/import', 'smart-processor/source', 'smart-processor/status', 'smart-processor/to-review', 'family', 'groceries']
  const longTag = 'family/holiday-receipts-and-reservations'
  db.tags = [...names, longTag].map((tag, index) => ({ ...db.tags[0], id: String(index + 1), attributes: { tag, is_todo: index === 3 } }))
  for (const [index, transaction] of db.transactions.entries()) {
    const split = transaction.attributes.transactions[0]
    split.tags = index % 3 === 0 ? [longTag] : index % 3 === 1 ? [] : names
    split.notes = index % 3 === 0 ? '' : ['```', 'receipt-reference'.repeat(50), '```'].join('\n')
  }

  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage(devices['Pixel 7'])
    await page.addInitScript((data) => {
      localStorage.setItem('demoMode', 'true')
      localStorage.setItem('authToken', 'demo')
      localStorage.setItem('demoDB', JSON.stringify(data))
      localStorage.setItem('tagList', JSON.stringify(data.tags))
      localStorage.setItem('currenciesList', JSON.stringify(data.currencies))
    }, db)
    await page.goto(new URL('/transactions/list', process.env.PICO_TEST_URL).href)
    const swipe = page.locator('.mx-swipe:has(.mx-tx-notes):has(.mx-chip.todo)').first()
    await swipe.waitFor()
    const fits = () =>
      swipe.evaluate((el) => {
        const row = el.querySelector('.mx-tx')
        return row.scrollWidth <= el.clientWidth + 1 && row.querySelector('.mx-amt').getBoundingClientRect().right <= el.getBoundingClientRect().right + 1
      })
    assert.ok(await fits(), 'the receipt and amount must fit the visible card')
    const chips = swipe.locator('.tray')
    assert.match(await chips.innerText(), /family/)
    assert.match(await chips.innerText(), /groceries/)
    assert.match(await chips.innerText(), /to-review/)
    assert.doesNotMatch(await chips.innerText(), /smart-processor\/import/)
    const note = swipe.locator('.mx-tx-notes')
    const height = await note.evaluate((el) => el.clientHeight)
    await chips.getByRole('button', { name: /\+3/ }).click()
    assert.match(await chips.innerText(), /smart-processor\/import/)
    assert.ok(await fits())
    assert.equal(await note.evaluate((el) => el.clientHeight), height, 'showing more tags leaves the receipt collapsed')
    await chips.getByRole('button', { name: 'Less', exact: true }).click()
    await swipe.getByRole('button', { name: 'More', exact: true }).click()
    assert.ok((await note.evaluate((el) => el.clientHeight)) > height)
    await note.tap()
    await swipe.locator('button[aria-expanded=true]').waitFor({ timeout: 4000 })
    await swipe.locator('button[aria-expanded=true]').click()
    assert.equal(await note.evaluate((el) => el.clientHeight), height)
    assert.equal(new URL(page.url()).pathname, '/transactions/list')
    const onlyNote = page.locator('.mx-swipe:has(.mx-tx-notes):not(:has(.mx-chip.todo))').first()
    await onlyNote.getByRole('button', { name: 'More', exact: true }).click()
    assert.ok(await onlyNote.locator('button[aria-expanded=true]').isVisible())
    await onlyNote.locator('button[aria-expanded=true]').click()
    const onlyTag = page.locator('.mx-swipe').filter({ hasText: 'family/holiday' }).first()
    assert.ok((await onlyTag.innerText()).includes(longTag), 'read the full tag even when it is the only one')
    await swipeLeft(page, note)
    assert.ok((await swipe.evaluate((el) => el.scrollLeft)) <= 1, 'dragging across a receipt must keep actions closed')
    await swipeLeft(page, swipe.locator('.hd'))
    await page.waitForFunction((el) => el.scrollLeft > 50, await swipe.elementHandle())
    assert.equal(new URL(page.url()).pathname, '/transactions/list')
    await swipe.evaluate((el) => el.scrollTo({ left: 0, behavior: 'instant' }))
    await page.waitForFunction((el) => el.scrollLeft === 0, await swipe.elementHandle())
    await swipe.locator('.hd').tap()
    await page.waitForURL((url) => url.pathname !== '/transactions/list', { timeout: 5000 })
  } finally {
    await browser.close()
  }
})
