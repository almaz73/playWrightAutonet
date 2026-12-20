import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const CARD_LINK = '.cards .cart a.big_link[href^="/cars/"]'
const CARD_URL = /^\/cars\/[^/?#]+\/[^/?#]+\/[^/?#]+\/?$/

// сетевые 4xx у аналитики и заблокированных скриптов не считаем ошибкой JS
const IGNORED_CONSOLE = [
    /Failed to load resource/i,
    /net::ERR_/i,
    /metrika/i,
    /mc\.yandex/i,
    /favicon/i,
]

const BUTTONS = [
    {selector: 'a[href^="tel:"]', label: 'Позвонить'},
    {selector: '.global-call', label: 'Заказать звонок'},
    {selector: '.select_show_date', label: 'Выбрать дату осмотра'},
    {selector: '.reserving', label: 'Забронировать'},
    {selector: '.profitable', label: 'Обменять'},
    {selector: '.page__btn.bid', label: 'Оставить заявку'},
]

const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim()
const digits = (value) => Number(String(value).replace(/[^\d]/g, '')) || 0

// разметка Car из шапки страницы: там же sku, марка, модель, цена и пробег
async function readCarSchema(page) {
    return page.evaluate(() => {
        for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
            try {
                const data = JSON.parse(script.textContent)
                const list = Array.isArray(data) ? data.flat() : [data]
                const car = list.find((item) => item && item.sku)
                if (car) return car
            } catch {
                // битый JSON в разметке ловит отдельная SEO-проверка, здесь просто пропускаем
            }
        }
        return null
    })
}

// проверка карточки: открывается, данные и крошки совпадают с адресом,
// галерея загружена, кнопки связи на месте, нет JS-ошибок
export async function runCardTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const total = 8
    const steps = []
    let failure = null
    let cardPath = ''
    let cardUrl = ''
    let h1Text = ''
    let carSchema = null
    let carName = ''

    const step = async (label, action, expected) => {
        onProgress?.({phase: 'running', done: steps.length, total, current: label})
        const started = Date.now()
        try {
            const value = await action()
            const warning = typeof value === 'object' && value !== null && value.warning === true
            steps.push({
                label,
                detail: warning ? value.detail : String(value),
                ok: true,
                warning,
                expected,
                durationMs: Date.now() - started,
            })
        } catch (error) {
            steps.push({label, detail: error.message, ok: false, warning: false, expected, durationMs: Date.now() - started})
            throw error
        }
    }

    let browser
    try {
        browser = await chromium.launch()
        const listContext = await browser.newContext({locale: 'ru-RU'})
        const listPage = await listContext.newPage()

        await step('/cars открыт', async () => {
            const response = await listPage.goto(`${baseUrl}/cars`, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)

            await listPage.waitForSelector(CARD_LINK, {state: 'attached', timeout})
            const links = await listPage.$$eval(CARD_LINK, (nodes) => [...new Set(
                nodes.map((node) => node.getAttribute('href')).filter(Boolean),
            )])
            const cards = links.filter((href) => CARD_URL.test(href))
            if (!cards.length) throw new Error('в каталоге не нашли ссылок на карточки')

            cardPath = cards[Math.floor(Math.random() * cards.length)]
            return `${cards.length} карточек · случайно выбрана ${cardPath}`
        }, 'Каталог /cars отвечает 200 и содержит ссылки на карточки вида /cars/<марка>/<модель>/<id>.')

        await listContext.close()

        const context = await browser.newContext({locale: 'ru-RU'})
        const page = await context.newPage()
        const pageErrors = []
        const consoleErrors = []
        page.on('pageerror', (error) => pageErrors.push(error.message))
        page.on('console', (message) => {
            if (message.type() !== 'error') return
            const text = message.text()
            if (!IGNORED_CONSOLE.some((pattern) => pattern.test(text))) consoleErrors.push(text)
        })

        await step('Карточка открыта', async () => {
            cardUrl = baseUrl + cardPath
            const response = await page.goto(cardUrl, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)
            cardUrl = page.url()
            return `${new URL(cardUrl).pathname} · ${status}`
        }, 'Карточка выбранного автомобиля открывается с кодом 200.')

        await step('H1 и хлебные крошки', async () => {
            // на десктопе H1 скрыт CSS, видимый дубль — div.auto-name в правой колонке
            await page.waitForSelector('h1.auto-name', {state: 'attached', timeout})
            h1Text = normalize(await page.locator('h1.auto-name').first().innerText())
            if (h1Text.length < 5) throw new Error('H1 пустой')

            const titleVisible = await page.evaluate(() => {
                const nodes = [...document.querySelectorAll('h1.auto-name, .sticky .auto-name')]
                return nodes.some((el) => {
                    const rect = el.getBoundingClientRect()
                    const style = getComputedStyle(el)
                    return rect.width > 0 && rect.height > 0
                        && style.display !== 'none' && style.visibility !== 'hidden'
                })
            })
            if (!titleVisible) throw new Error('заголовок карточки не виден')

            const crumbs = page.locator('.bread_cranbs')
            if (!(await crumbs.count()) || !(await crumbs.first().isVisible())) {
                throw new Error('нет хлебных крошек')
            }
            for (const [selector, label] of [['#auto-brand-link', 'марки'], ['#auto-model-link', 'модели']]) {
                if (!(await page.locator(selector).count())) throw new Error(`в крошках нет ссылки ${label}`)
            }
            return h1Text
        }, 'H1 карточки не пустой и видимый; есть видимые хлебные крошки со ссылками на марку и модель.')

        await step('Марка и модель в адресе', async () => {
            carSchema = await readCarSchema(page)
            if (!carSchema) throw new Error('в разметке страницы нет данных автомобиля')

            const segments = new URL(page.url()).pathname.split('/').filter(Boolean)
            if (segments.length < 4) throw new Error(`неожиданный адрес карточки: ${new URL(page.url()).pathname}`)
            const urlBrand = decodeURIComponent(segments[1])
            const urlLinkId = decodeURIComponent(segments[3])
            if (String(carSchema.sku).toLowerCase() !== urlLinkId.toLowerCase()) {
                throw new Error(`в адресе ${urlLinkId}, в разметке ${carSchema.sku}`)
            }

            carName = `${carSchema.brand?.name || ''} ${carSchema.model || ''}`.trim()
            if (!carName || !h1Text.toLowerCase().startsWith(carName.toLowerCase())) {
                throw new Error(`H1 «${h1Text}» не начинается с «${carName}»`)
            }
            if (!h1Text.includes(String(carSchema.productionDate))) {
                throw new Error(`в H1 «${h1Text}» нет года ${carSchema.productionDate}`)
            }

            const brandHref = await page.locator('#auto-brand-link').getAttribute('href')
            if (!brandHref || !brandHref.toLowerCase().startsWith(`/cars/${urlBrand.toLowerCase()}`)) {
                throw new Error(`крошка марки ведёт в ${brandHref}, а адрес /cars/${urlBrand}`)
            }

            const modelText = normalize(await page.locator('#auto-model-link').innerText())
            if (!modelText.toLowerCase().startsWith(carName.toLowerCase())) {
                throw new Error(`крошка модели «${modelText}», ожидали «${carName}»`)
            }
            return `${carName} · ${urlLinkId}`
        }, 'Марка и id в адресе совпадают с разметкой, H1 начинается с «марка модель» и содержит год, крошки ведут на марку и модель из адреса.')

        await step('Цена, год и пробег', async () => {
            if (!carSchema) throw new Error('нет данных автомобиля для сверки')

            await page.waitForFunction(
                () => /\d/.test(document.querySelector('.auto-price')?.textContent || '')
                    && /\d/.test(document.querySelector('.auto-year')?.textContent || ''),
                null,
                {timeout},
            )

            const priceText = normalize(await page.locator('.auto-price').first().innerText())
            const price = digits(priceText)
            if (!price) throw new Error('цена не отображается')
            const expectedPrice = Number(carSchema.offers?.price)
            if (expectedPrice > 0 && price !== expectedPrice) {
                throw new Error(`на странице ${price}, в разметке ${expectedPrice}`)
            }

            const yearText = normalize(await page.locator('.auto-year').first().innerText())
            if (!yearText.includes(String(carSchema.productionDate))) {
                throw new Error(`год «${yearText}», в разметке ${carSchema.productionDate}`)
            }

            const mileageText = normalize(await page.locator('.auto-mill').first().innerText())
            if (!mileageText) throw new Error('пробег не отображается')
            if (!/Новый/i.test(mileageText)) {
                if (!mileageText.includes('км')) throw new Error(`пробег «${mileageText}»`)
                const expectedMileage = Number(carSchema.mileageFromOdometer?.value)
                if (expectedMileage > 0 && digits(mileageText) !== expectedMileage) {
                    throw new Error(`пробег «${mileageText}», в разметке ${expectedMileage}`)
                }
            }
            return `${priceText} · ${yearText} · ${mileageText}`
        }, 'Цена, год и пробег на странице отображаются и совпадают с разметкой; для нового авто вместо пробега — «Новый».')

        await step('Фото галереи', async () => {
            // галерея дорисовывается после запроса карточки: слайды или скрытый блок без фото
            await page.waitForFunction(() => {
                if (document.querySelectorAll('#auto-more img').length) return true
                if (document.querySelectorAll('#auto-swip img').length) return true
                const more = document.querySelector('#auto-more')
                return !!more && getComputedStyle(more).display === 'none'
            }, null, {timeout: Math.min(timeout, 15000)}).catch(() => {})

            let images = await page.$$eval('#auto-more img', (nodes) => nodes
                .map((img) => img.getAttribute('src'))
                .filter(Boolean))
            if (!images.length) {
                images = await page.$$eval('#auto-swip img', (nodes) => nodes
                    .map((img) => img.getAttribute('src'))
                    .filter(Boolean))
            }
            if (!images.length) return {warning: true, detail: 'на карточке нет фото'}
            if (images.some((src) => /tmp_auto|nophoto/i.test(src))) {
                return {warning: true, detail: 'вместо фото заглушка'}
            }

            await page.waitForFunction(() => {
                const nodes = [...document.querySelectorAll('#auto-more img, #auto-swip img')]
                return nodes.length > 0 && nodes.every((img) => img.complete)
            }, null, {timeout}).catch(() => {})

            const stats = await page.evaluate(() => {
                const seen = new Set()
                const broken = []
                let total = 0
                for (const img of document.querySelectorAll('#auto-more img, #auto-swip img')) {
                    const src = img.getAttribute('src')
                    if (!src || seen.has(src)) continue
                    seen.add(src)
                    total++
                    if (!img.complete || img.naturalWidth === 0) broken.push(src)
                }
                return {total, broken}
            })

            if (stats.broken.length) {
                const shown = stats.broken.slice(0, 3).join(', ')
                const rest = stats.broken.length > 3 ? ` и ещё ${stats.broken.length - 3}` : ''
                throw new Error(`${stats.broken.length} из ${stats.total} не загрузились: ${shown}${rest}`)
            }
            return `${stats.total} фото · все загрузились`
        }, 'В галерее есть настоящие фото (не заглушка), и все они успешно загрузились.')

        await step('Кнопки связи и заявки', async () => {
            const missing = await page.evaluate((checks) => checks.filter(({selector}) => {
                const nodes = [...document.querySelectorAll(selector)]
                return !nodes.some((el) => {
                    const rect = el.getBoundingClientRect()
                    const style = getComputedStyle(el)
                    return rect.width > 0 && rect.height > 0
                        && style.display !== 'none' && style.visibility !== 'hidden'
                })
            }).map((check) => check.label), BUTTONS)

            if (missing.length) throw new Error(`не видно: ${missing.join(', ')}`)
            return BUTTONS.map((check) => check.label).join(', ')
        }, 'На карточке видны все кнопки связи и заявки: Позвонить, Заказать звонок, Выбрать дату осмотра, Забронировать, Обменять, Оставить заявку.')

        await step('JS-ошибки', () => {
            if (pageErrors.length) {
                const rest = pageErrors.length > 3 ? ` и ещё ${pageErrors.length - 3}` : ''
                throw new Error(pageErrors.slice(0, 3).join('; ') + rest)
            }
            if (consoleErrors.length) {
                const rest = consoleErrors.length > 3 ? ` и ещё ${consoleErrors.length - 3}` : ''
                return {warning: true, detail: consoleErrors.slice(0, 3).join('; ') + rest}
            }
            return 'ошибок нет'
        }, 'На карточке нет JS-ошибок (pageerror) и ошибок в консоли браузера.')
    } catch (error) {
        failure = error.message
    } finally {
        if (browser) await browser.close()
    }

    onProgress?.({phase: 'done', done: steps.length, total, current: null})

    return {
        environment,
        label: env.label,
        baseUrl,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        ok: !failure && steps.length === total && steps.every((item) => item.ok),
        error: failure,
        warnings: steps.filter((item) => item.warning).length,
        car: carName,
        cardPath,
        cardUrl,
        steps,
    }
}
