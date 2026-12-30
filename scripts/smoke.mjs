import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium, devices, webkit } from 'playwright'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { unzipSync } from 'fflate'
import { preview } from 'vite'

const folder = '/browser-pdf-tools/'
const server = await preview({ base: folder, preview: { host: '127.0.0.1', port: 0 } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
const appUrl = origin + folder

function perPage(document) {
  return document.getPages().map((page) => [page.getWidth(), page.getHeight(), page.getRotation().angle])
}

async function extractedText(buffer, page) {
  const task = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true })
  try {
    const document = await task.promise
    const content = await (await document.getPage(page)).getTextContent()
    return content.items.map((item) => item.str ?? '').join('')
  } finally {
    await task.destroy()
  }
}

async function download(page, name, label) {
  const link = page.getByRole('link', { name: label })
  await link.waitFor({ timeout: 10000 }).catch(async (error) => {
    throw new Error(`Download link for ${name} missing.\n${await page.locator('main').innerText()}`, { cause: error })
  })
  const [file] = await Promise.all([page.waitForEvent('download'), link.click()])
  assert.equal(file.suggestedFilename(), name)
  return readFile(await file.path())
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} != ${expected}`)
}

async function verify(engine, mobile) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage(mobile ? { ...devices['iPhone 14'], acceptDownloads: true } : { viewport: { width: 1360, height: 960 }, acceptDownloads: true })
    const requests = []
    const errors = []
    page.on('request', (request) => requests.push({ url: request.url(), method: request.method(), body: request.postData() }))
    page.on('pageerror', (error) => errors.push(error.message))
    const app = await page.goto(appUrl)
    assert.equal(app.status(), 200)
    if (engine === chromium) {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 })
      await page.context().setOffline(true)
      const offline = await page.reload()
      assert.ok(offline.fromServiceWorker())
      console.log('Offline launch OK, running Chromium tests offline')
    }
    await page.getByRole('heading', { name: 'PDF工房', level: 1 }).waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /ひとつに。|ブラウザ内で処理|ここにドロップ/)
    assert.equal(await page.getByRole('region', { name: 'ページプレビュー' }).count(), 0)
    await page.screenshot({ path: `artifacts/${mobile ? 'mobile' : 'desktop'}-empty.png`, fullPage: true })

    const sample = await PDFDocument.create()
    const font = await sample.embedFont(StandardFonts.Helvetica)
    sample.addPage([216, 360]).drawText('Source page one', { x: 12, y: 320, font, size: 15 })
    const second = sample.addPage([432, 288])
    second.setRotation(degrees(90))
    second.drawText('Source page two', { x: 12, y: 240, font, size: 15 })
    const pdf = { name: '原稿.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await sample.save()) }
    const appendix = await PDFDocument.create()
    appendix.addPage([600, 400])
    const additional = { name: '添付.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await appendix.save()) }
    const photos = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 240
      canvas.height = 120
      const context = canvas.getContext('2d')
      context.fillStyle = '#4333cc'
      context.fillRect(0, 0, 120, 120)
      context.fillStyle = '#f99b8f'
      context.fillRect(120, 0, 120, 120)
      return ['image/png', 'image/jpeg'].map((type) => canvas.toDataURL(type).split(',')[1])
    })
    const image = { name: '図版.png', mimeType: 'image/png', buffer: Buffer.from(photos[0], 'base64') }
    const jpg = Buffer.from(photos[1], 'base64')
    // APP1 with a little-endian TIFF Orientation tag of 6 (90° clockwise).
    const exif = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex')
    const photo = { name: '写真.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([jpg.subarray(0, 2), exif, jpg.subarray(2)]) }

    const merge = page.locator('#merge')
    const [imagePicker] = await Promise.all([
      page.waitForEvent('filechooser'),
      merge.getByRole('button', { name: '画像を選ぶ' }).click(),
    ])
    assert.equal(imagePicker.isMultiple(), true)
    assert.equal(await imagePicker.element().getAttribute('accept'), 'image/jpeg,image/png')
    await imagePicker.setFiles([image, photo])
    await merge.getByRole('button', { name: '図版.pngをプレビュー' }).waitFor()
    await merge.getByRole('button', { name: '写真.jpgをプレビュー' }).waitFor()
    const [filePicker] = await Promise.all([
      page.waitForEvent('filechooser'),
      merge.getByRole('button', { name: 'ファイルを追加' }).click(),
    ])
    assert.equal(filePicker.isMultiple(), true)
    await filePicker.setFiles(pdf)
    await merge.getByRole('button', { name: '原稿.pdfをプレビュー' }).waitFor()
    await merge.getByRole('button', { name: '写真.jpgを上へ移動' }).click()
    await merge.getByText('31.75 × 63.5 mm', { exact: true }).waitFor()
    await merge.getByRole('button', { name: '図版.pngのサイズ設定' }).click()
    const settings = merge.getByRole('group', { name: 'この画像のページ設定' })
    await settings.getByText('ページサイズ', { exact: true }).click()
    await settings.getByLabel('ページサイズ').selectOption('custom')
    await settings.getByLabel('幅（mm）').fill('180')
    await settings.getByLabel('高さ（mm）').fill('110')
    await settings.getByLabel('余白（mm）').fill('60')
    await merge.getByRole('button', { name: 'PDFを作成' }).click()
    await merge.getByRole('alert').getByText(/余白は0以上/).waitFor()
    await settings.getByLabel('余白（mm）').fill('10')
    await merge.getByRole('button', { name: '原稿.pdfをプレビュー' }).click()
    await merge.getByRole('img', { name: 'PDFの1ページ目' }).waitFor()
    await merge.getByRole('button', { name: '次のページ' }).click()
    await merge.getByRole('img', { name: 'PDFの2ページ目' }).waitFor()
    if (mobile) {
      await merge.locator('input[name=files]').setInputFiles(additional)
    } else {
      await merge.locator('.drop-area').evaluate((target, data) => {
        const transfer = new DataTransfer()
        const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0))
        transfer.items.add(new File([bytes], '添付.pdf', { type: 'application/pdf' }))
        target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
      }, additional.buffer.toString('base64'))
    }
    await merge.getByRole('button', { name: '添付.pdfをプレビュー' }).waitFor()
    await merge.getByRole('button', { name: 'PDFを作成' }).click()
    const merged = await download(page, '結合ファイル.pdf', 'PDFを保存')
    const mergedSizes = perPage(await PDFDocument.load(merged))
    assert.equal(mergedSizes.length, 5)
    near(mergedSizes[0][0], 90)
    near(mergedSizes[0][1], 180)
    assert.equal(mergedSizes[0][2], 0)
    near(mergedSizes[1][0], 180 * 72 / 25.4)
    near(mergedSizes[1][1], 110 * 72 / 25.4)
    assert.deepEqual(mergedSizes.slice(2), [[216, 360, 0], [432, 288, 90], [600, 400, 0]])
    assert.equal(await extractedText(merged, 4), 'Source page two')
    await page.screenshot({ path: `artifacts/${mobile ? 'mobile' : 'desktop'}-merge.png`, fullPage: true })

    const globalSettings = merge.getByRole('group', { name: '画像のページ設定', exact: true })
    await globalSettings.getByLabel('解像度（ppi）').fill('300')
    await merge.getByRole('button', { name: 'PDFを作成' }).click()
    const updated = perPage(await PDFDocument.load(await download(page, '結合ファイル.pdf', 'PDFを保存')))
    near(updated[0][0], 120 * 72 / 300)
    near(updated[0][1], 240 * 72 / 300)
    assert.deepEqual(updated[1], mergedSizes[1])
    await globalSettings.getByLabel('ページサイズ').selectOption('paper')
    await globalSettings.getByLabel('用紙の向き').selectOption('landscape')
    await settings.getByRole('button', { name: '共通設定に戻す' }).click()
    await merge.getByRole('button', { name: 'PDFを作成' }).click()
    const regular = perPage(await PDFDocument.load(await download(page, '結合ファイル.pdf', 'PDFを保存')))
    near(regular[0][0], 297 * 72 / 25.4)
    near(regular[0][1], 210 * 72 / 25.4)
    assert.deepEqual(regular[0], regular[1])

    await page.getByRole('button', { name: '分割・抽出' }).click()
    const split = page.locator('#split')
    const [pdfPicker] = await Promise.all([
      page.waitForEvent('filechooser'),
      split.getByRole('button', { name: 'PDFを選ぶ' }).click(),
    ])
    assert.equal(pdfPicker.isMultiple(), false)
    await pdfPicker.setFiles(pdf)
    await split.getByRole('img', { name: 'PDFの1ページ目' }).waitFor()
    await split.getByLabel('取り出すページ').fill('3')
    await split.getByRole('button', { name: 'PDFを作成' }).click()
    await split.getByRole('alert').getByText(/1〜2/).waitFor()
    await split.getByLabel('取り出すページ').fill('２、１')
    await split.getByRole('button', { name: 'PDFを作成' }).click()
    assert.deepEqual(perPage(await PDFDocument.load(await download(page, '原稿-抽出.pdf', 'PDFを保存'))), [[432, 288, 90], [216, 360, 0]])
    await split.getByLabel('範囲ごとに分割').check()
    await split.getByLabel('範囲 1', { exact: true }).fill('2')
    await split.getByLabel('範囲 2', { exact: true }).fill('1')
    await split.getByRole('button', { name: '分割ファイルを作成' }).click()
    const zipped = unzipSync(await download(page, '原稿-分割.zip', 'ZIPを保存'))
    assert.deepEqual(Object.keys(zipped), ['原稿-分割-1.pdf', '原稿-分割-2.pdf'])
    assert.deepEqual(perPage(await PDFDocument.load(zipped['原稿-分割-1.pdf'])), [[432, 288, 90]])
    assert.deepEqual(perPage(await PDFDocument.load(zipped['原稿-分割-2.pdf'])), [[216, 360, 0]])
    await page.screenshot({ path: `artifacts/${mobile ? 'mobile' : 'desktop'}-split.png`, fullPage: true })
    await split.getByLabel('1ページずつ分割').check()
    await split.getByRole('button', { name: '分割ファイルを作成' }).click()
    const individual = unzipSync(await download(page, '原稿-分割.zip', 'ZIPを保存'))
    assert.deepEqual(perPage(await PDFDocument.load(individual['原稿-分割-1.pdf'])), [[216, 360, 0]])
    await split.locator('input[type=file]').setInputFiles({ name: '破損.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') })
    await split.getByRole('alert').getByText(/破損\.pdf/).waitFor()
    await split.getByText('原稿.pdf', { exact: true }).first().waitFor()

    await split.locator('input[type=file]').setInputFiles({ name: '出力確認.pdf', mimeType: 'application/pdf', buffer: merged })
    await split.getByText('出力確認.pdf', { exact: true }).first().waitFor()
    const rendered = split.getByRole('img', { name: 'PDFの1ページ目' })
    await rendered.waitFor()
    const colors = await rendered.evaluate((canvas) => {
      const context = canvas.getContext('2d')
      return [0.25, 0.75].map((fraction) =>
        [...context.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height * fraction), 1, 1).data])
    })
    assert.ok(colors[0][2] > colors[0][0], 'The original left half should become the top half')
    assert.ok(colors[1][0] > colors[1][2], 'The original right half should become the bottom half')

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
    assert.deepEqual(errors, [])
    assert.ok(requests.length > 1)
    for (const request of requests) {
      if (request.url.startsWith('blob:')) continue
      assert.ok(request.url.startsWith(appUrl), `Unexpected network request ${request.url}`)
      assert.equal(request.method, 'GET')
      assert.equal(request.body, null)
      assert.doesNotMatch(decodeURIComponent(request.url), /原稿|写真|図版|破損|添付|出力確認/)
    }
    console.log(`${engine.name()} ${mobile ? 'mobile viewport' : 'desktop'}: merge, dimensions, previews, extract, split, downloads, local-only requests OK`)
  } finally {
    await browser.close()
  }
}

try {
  await mkdir('artifacts', { recursive: true })
  await verify(chromium, false)
  await verify(webkit, true)
} finally {
  await server.close()
}
