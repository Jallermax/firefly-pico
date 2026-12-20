import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import * as Constants from '../core/constants/Constants.js'

const EXPECTED_REPO_URL = 'https://github.com/cioraneanu/firefly-pico'
const EXPECTED_RELEASES_URL = `${EXPECTED_REPO_URL}/releases`
const EXPECTED_PERSONAL_REPO_URL = 'https://github.com/Jallermax/firefly-pico'

const MOBILE_SETTINGS = '../mobile/pages/settings/index.vue'
const DESKTOP_SETTINGS = '../desktop/components/settings/settings-about.vue'

async function renderSettings(currentCommitSha, isNewVersionAvailable = false, baseURL = '/', componentPath = MOBILE_SETTINGS) {
  const source = await readFile(new URL(componentPath, import.meta.url), 'utf8')
  const { descriptor } = parse(source)
  const { compile: compileTemplate } = await import('@vue/compiler-dom')
  const { code } = compileTemplate(descriptor.template.content, { mode: 'function', prefixIdentifiers: true })
  const render = new Function('Vue', code)(Vue)
  const app = Vue.createSSRApp({
    render,
    setup: () => ({
      appStore: {
        currentAppVersion: '1.12.1-3-dev',
        currentCommitSha,
        isNewVersionAvailable,
        latestAppVersion: isNewVersionAvailable ? '1.12.1-4-dev' : null,
      },
      REPO_URL: Constants.REPO_URL,
      RELEASES_URL: Constants.RELEASES_URL,
      PERSONAL_REPO_URL: Constants.PERSONAL_REPO_URL,
      RouteConstants: {},
      IconPlugConnected: {},
      IconPalette: {},
      IconSparkles: {},
      IconTypography: {},
      IconLayoutDashboard: {},
      IconListDetails: {},
      IconInfoCircle: {},
      IconRefresh: {},
      IconDownload: {},
      credits: [],
      open() {},
      isNativeApp: false,
      onSyncEverything() {},
    }),
  })
  app.config.globalProperties.$t = (key) => key
  app.config.globalProperties.$config = { app: { baseURL } }
  for (const name of ['app-top-toolbar', 'app-card-info', 'app-field-link']) {
    app.component(name, { render: () => null })
  }
  for (const name of ['d-settings-group', 'd-button']) {
    app.component(name, { inheritAttrs: false, setup: (_, { slots }) => () => slots.default?.() })
  }
  return renderToString(app)
}

test('personal builds link the upstream version and exact deployed commit separately', async () => {
  const sha = '710523ef10dddb4fd569726ed69eb21826a37ed7'
  const html = await renderSettings(sha)

  assert.match(html, new RegExp(`<a href="${EXPECTED_RELEASES_URL}">1\\.12\\.1-3-dev</a>`))
  assert.match(html, new RegExp(`href="${EXPECTED_PERSONAL_REPO_URL}/commit/${sha}">${sha}</a>`))
  assert.equal((html.match(new RegExp(`>${sha}</a>`, 'g')) ?? []).length, 1)
})

test('local builds omit the personal commit link when no SHA was embedded', async () => {
  const html = await renderSettings('')

  assert.match(html, new RegExp(`<a href="${EXPECTED_RELEASES_URL}">1\\.12\\.1-3-dev</a>`))
  assert.doesNotMatch(html, new RegExp(`${EXPECTED_PERSONAL_REPO_URL}/commit/`))
})

test('available updates link to upstream releases', async () => {
  const html = await renderSettings('', true)

  assert.ok(html.includes(`<a class="mx-pill-new" href="${EXPECTED_RELEASES_URL}">settings.new_version_available: 1.12.1-4-dev`))
})

test('repository and release links have distinct production targets', () => {
  assert.equal(Constants.REPO_URL, EXPECTED_REPO_URL)
  assert.equal(Constants.RELEASES_URL, EXPECTED_RELEASES_URL)
  assert.equal(Constants.PERSONAL_REPO_URL, EXPECTED_PERSONAL_REPO_URL)
})

for (const [layout, componentPath] of [['mobile', MOBILE_SETTINGS], ['desktop', DESKTOP_SETTINGS]]) {
  for (const baseURL of ['/', '/firefly-pico/']) {
    test(`${layout} settings preserve logo and version links at ${baseURL}`, async () => {
      const sha = '710523ef10dddb4fd569726ed69eb21826a37ed7'
      const deployed = await renderSettings(sha, true, baseURL, componentPath)
      const local = await renderSettings('', false, baseURL, componentPath)

      for (const html of [deployed, local]) {
        assert.ok(html.includes(`src="${baseURL}logo.svg"`))
        assert.ok(html.includes(`href="${EXPECTED_RELEASES_URL}">1.12.1-3-dev</a>`))
      }
      assert.ok(deployed.includes(`href="${EXPECTED_PERSONAL_REPO_URL}/commit/${sha}">${sha}</a>`))
      assert.equal(deployed.split(`>${sha}</a>`).length - 1, 1)
      assert.ok(deployed.includes('settings.new_version_available: 1.12.1-4-dev'))
      assert.ok(!local.includes(`${EXPECTED_PERSONAL_REPO_URL}/commit/`))
      assert.ok(!local.includes('settings.new_version_available'))
      if (layout === 'mobile') {
        assert.ok(deployed.includes(`class="mx-pill-new" href="${EXPECTED_RELEASES_URL}"`))
      }
    })
  }
}
