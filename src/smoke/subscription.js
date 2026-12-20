import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const EMAIL = 'almaz73@gmail.com'

const BRAND_COMBO = '[data-placeholder="Марка"]'
const BRAND_OPTIONS = `${BRAND_COMBO} .big_comb__items div[data-parent="Марка"]`
const APPLY_BUTTON = '#set_filter'
const MY_FILTERS_PATH = '/personal/my-filters/'

const isCaptchaChallenge = (response) => response.request().method() === 'GET'
    && new URL(response.url()).pathname.endsWith('/api/captcha')

// ждём getList с выбранной маркой, чтобы фильтр успел примениться
const waitForList = (page, brand, timeout) => page.waitForResponse((response) => {
    if (!response.url().includes('/api/getList') || response.status() !== 200) return false
    return new URL(response.url()).searchParams.get('brand') === brand
}, {timeout})

// тянем квадрат капчи на позицию, которую выдал сервер (допуск на сервере — 1%)
const solveCaptcha = async (page, initialChallenge, timeout) => {
    let challenge = initialChallenge
    if (!challenge?.id || !Number.isFinite(challenge.offset)) throw new Error('капча не выдала задание')

    const captcha = page.locator('.personal-subscribe .capctha-div').first()
    const piece = captcha.locator('.puzzle-piece')
    await captcha.scrollIntoViewIfNeeded()

    for (let attempt = 1; attempt <= 3; attempt++) {
        const parent = await captcha.boundingBox()
        const box = await piece.boundingBox()
        if (!parent || !box) throw new Error('капча не отрисована')

        const targetLeft = parent.x + parent.width * challenge.offset / 100
        const delta = targetLeft - box.x
        const startX = box.x + box.width / 2
        const startY = box.y + box.height / 2

        // после промаха страница сама запросит новую цель — ловим её для следующей попытки
        const nextChallenge = page.waitForResponse(isCaptchaChallenge, {timeout: 6000})
            .then((response) => response.json())
            .catch(() => null)

        await page.mouse.move(startX, startY)
        await page.mouse.down()
        await page.mouse.move(startX + delta, startY, {steps: 8})
        await page.mouse.up()

        try {
            await page.waitForFunction(
                () => document.querySelector('.personal-subscribe .capctha-div')?.classList.contains('checked'),
                null,
                {timeout: 5000},
            )
            return `сдвиг ${challenge.offset}% · пройдена`
        } catch {
            const fresh = await nextChallenge
            if (fresh?.id) challenge = fresh
        }
    }

    throw new Error('не удалось пройти капчу')
}

// подписка на сохранённый фильтр: марка → сохранение → личная комната → форма → капча → письмо
export async function runSubscriptionTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const total = 8
    const steps = []
    let failure = null
    let brand = ''
    let filter = ''
    let message = ''
    let captchaChallenge = null

    const step = async (label, action, expected) => {
        onProgress?.({phase: 'running', done: steps.length, total, current: label})
        const started = Date.now()
        try {
            const detail = await action()
            steps.push({label, detail, ok: true, expected, durationMs: Date.now() - started})
            return detail
        } catch (error) {
            steps.push({label, detail: error.message, ok: false, expected, durationMs: Date.now() - started})
            throw error
        }
    }

    let browser
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({locale: 'ru-RU'})
        const page = await context.newPage()

        await step('/cars открыт', async () => {
            const response = await page.goto(`${baseUrl}/cars`, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)
            await page.waitForSelector(BRAND_OPTIONS, {state: 'attached', timeout})
            return `/cars · ${status}`
        }, '/cars отвечает 200 и загружает варианты марок для фильтра.')

        await step('Марка выбрана', async () => {
            brand = ((await page.locator(BRAND_OPTIONS).first().textContent()) || '').trim()
            if (!brand) throw new Error('не удалось прочитать название марки')

            const listResponse = waitForList(page, brand, timeout)
            await page.locator(BRAND_COMBO).click()
            await page.locator(BRAND_OPTIONS).first().click()
            await listResponse
            return brand
        }, 'Выбор марки отправляет запрос /api/getList с brand и получает ответ 200.')

        await step('Фильтр сохранён', async () => {
            await page.locator(APPLY_BUTTON).click()
            await page.waitForURL((url) => url.pathname.startsWith('/cars/') && url.pathname !== '/cars/', {timeout})

            filter = await page.evaluate(() => {
                try {
                    const list = JSON.parse(localStorage.getItem('MyFilters') || '[]')
                    return Array.isArray(list) && typeof list[0] === 'string' ? list[0] : ''
                } catch {
                    return ''
                }
            })
            if (!filter) throw new Error('сайт не запомнил фильтр в личной комнате')
            return filter
        }, 'Клик по «Найдено» ведёт на отфильтрованную витрину /cars/… и сохраняет фильтр в localStorage MyFilters.')

        await step('Личная комната открыта', async () => {
            const response = await page.goto(`${baseUrl}${MY_FILTERS_PATH}`, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)

            const item = page.locator('.personal-filter').first()
            await item.waitFor({state: 'visible', timeout})
            return `${MY_FILTERS_PATH} · фильтр «${(await item.locator('.personal-filter__title').innerText()).trim()}»`
        }, `Страница личной комнаты ${MY_FILTERS_PATH} отвечает 200, и в ней виден сохранённый фильтр.`)

        await step('Форма подписки раскрыта', async () => {
            const challengeResponse = page.waitForResponse(isCaptchaChallenge, {timeout})
            await page.locator('.personal-filter__subscribe').first().click()

            const form = page.locator('.personal-subscribe').first()
            await form.waitFor({state: 'visible', timeout})
            captchaChallenge = await (await challengeResponse).json()
            return 'поля e-mail и согласия на месте'
        }, 'По клику «Подписаться» раскрывается форма .personal-subscribe с полями e-mail и согласия, приходит задание капчи.')

        await step('Капча пройдена', async () => {
            return solveCaptcha(page, captchaChallenge, timeout)
        }, 'Ползунок капчи встаёт на позицию задания, капча получает отметку checked и токен.')

        await step('Подписка отправлена', async () => {
            const form = page.locator('.personal-subscribe').first()
            await form.locator('input[name="email"]').fill(EMAIL)
            await form.locator('input[name="consent"]').check()

            const responsePromise = page.waitForResponse(
                (response) => new URL(response.url()).pathname.endsWith('/api/subscription')
                    && response.request().method() === 'POST',
                {timeout},
            )
            await form.locator('button.personal-subscribe__button').click()
            const response = await responsePromise
            const data = await response.json().catch(() => ({}))
            if (!response.ok) throw new Error(data.error || `подписка не принята (${response.status()})`)

            message = data.message || 'Подписка оформлена'
            return `${EMAIL} · ${message}`
        }, 'POST /api/subscription с e-mail и согласием отвечает 200 и сообщением об успешном оформлении подписки.')

        await step('Статус подписки', async () => {
            const status = page.locator('.personal-filter__status').first()
            await status.waitFor({state: 'visible', timeout})
            const text = (await status.innerText()).trim()
            if (!text.includes('Подписка оформлена')) throw new Error(`неожиданный статус «${text}»`)
            if (!text.includes(EMAIL)) throw new Error(`в статусе нет адреса ${EMAIL}`)
            return text
        }, 'После отправки у фильтра отображается статус «Подписка оформлена» с указанным e-mail.')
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
        email: EMAIL,
        brand,
        filter,
        message,
        steps,
    }
}
