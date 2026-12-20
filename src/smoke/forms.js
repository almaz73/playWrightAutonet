import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const CONSENT_TEXT = 'Нажав кнопку'
const PANEL_TITLE = '#right_panel_content h3'

// панельные формы, которые открываются по кнопке; каждый тип проверяем один раз на странице
const PANEL_TRIGGERS = [
    {selector: '.select_show_date', name: 'Записаться на осмотр', title: 'осмотр'},
    {selector: '.profitable', name: 'Заявка на выкуп', title: 'выкуп'},
    {selector: '.order_buy', name: 'Оценить автомобиль', title: 'Оценить'},
    {selector: '.apply_bid', name: 'Оставить заявку'},
    {selector: '.question_to_boss', name: 'Задать вопрос', title: 'вопрос'},
    {selector: '.count_business_plan', name: 'Расчёт прибыли', title: 'прибыл'},
    {selector: '.who_can_become_partner', name: 'Расчёт прибыли', title: 'прибыл'},
    {selector: '.nc-brand', name: 'Заказать бренд', title: 'бренд'},
]

const HEADER_TRIGGER = {selector: '.global-call', name: 'Заказать звонок', title: 'Заказать звонок'}

const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim()

// клик по чекбоксу должен включать и выключать его
const toggleConsent = async (block, where) => {
    const input = block.locator('input[type="checkbox"]').first()
    if (!(await input.count())) throw new Error(`${where}: не нашли чекбокс согласия`)
    if (!(await input.isVisible())) throw new Error(`${where}: чекбокс согласия скрыт`)

    await input.click()
    if (!(await input.isChecked())) throw new Error(`${where}: чекбокс согласия не включается`)

    await input.click()
    if (await input.isChecked()) throw new Error(`${where}: чекбокс согласия не выключается`)
}

// инлайн-формы, отрисованные на странице без открытия панели
const testInlineForms = async (page) => {
    const blocks = page.locator('.modal__personal').filter({hasText: CONSENT_TEXT})
    const count = await blocks.count()
    let tested = 0
    const problems = []

    for (let index = 0; index < count; index++) {
        const block = blocks.nth(index)
        if (!(await block.isVisible())) continue
        tested++
        try {
            await toggleConsent(block, 'инлайн-форма')
        } catch (error) {
            problems.push(error.message)
        }
    }

    return {tested, problems}
}

const openPanel = async (page, trigger, timeout) => {
    await trigger.click()

    await page.waitForFunction(() => {
        const panel = document.querySelector('.main-nav.rightpanel')
        const content = document.querySelector('#right_panel_content')
        return !!panel && panel.style.transform === 'none'
            && !!content && content.textContent.trim().length > 0
    }, null, {timeout})

    const consent = page.locator('#right_panel_content .modal__personal').filter({hasText: CONSENT_TEXT}).first()
    await consent.waitFor({state: 'visible', timeout})
    return consent
}

const closePanel = async (page, timeout) => {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => {
        const panel = document.querySelector('.main-nav.rightpanel')
        return !panel || panel.style.transform !== 'none'
    }, null, {timeout})
}

const testPanel = async (page, def, timeout) => {
    const trigger = page.locator(`${def.selector}:visible`).first()
    const consent = await openPanel(page, trigger, timeout)

    try {
        const title = normalize(await page.locator(PANEL_TITLE).first().innerText())
        if (!title) throw new Error(`панель «${def.name}»: пустой заголовок`)
        if (def.title && !title.toLowerCase().includes(def.title.toLowerCase())) {
            throw new Error(`панель «${def.name}»: неожиданный заголовок «${title}»`)
        }
        await toggleConsent(consent, `панель «${def.name}»`)
    } finally {
        await closePanel(page, timeout).catch(() => {})
    }
}

// проверяем все формы с согласием на странице: инлайн и в выезжающей панели
const checkPage = async (page, {includeHeader = false, timeout} = {}) => {
    const cookie = page.locator('#cookie-accept')
    if (await cookie.isVisible()) await cookie.click().catch(() => {})

    const problems = []
    const inline = await testInlineForms(page)
    problems.push(...inline.problems)

    let panels = 0
    const triggers = includeHeader ? [HEADER_TRIGGER, ...PANEL_TRIGGERS] : PANEL_TRIGGERS

    for (const def of triggers) {
        const trigger = page.locator(`${def.selector}:visible`).first()
        if (!(await trigger.count())) continue
        panels++
        try {
            await testPanel(page, def, timeout)
        } catch (error) {
            problems.push(error.message)
        }
    }

    return {inline: inline.tested, panels, problems}
}

const formsDetail = ({inline, panels}) => {
    if (!inline && !panels) return 'форм с согласием нет'
    const parts = [`Форм: ${inline + panels}`]
    if (inline) parts.push(`инлайн ${inline}`)
    if (panels) parts.push(`панели ${panels}`)
    return parts.join(' · ')
}

// проверка всех заявок: раскрываем панели и нажимаем чекбоксы согласия
export async function runFormsTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const steps = []
    let total = 0
    let failure = null
    let pages = []
    let carPath = ''
    let promoPath = ''
    const stats = {pages: 0, inline: 0, panels: 0}

    const step = async (label, action, expected) => {
        onProgress?.({phase: 'running', done: steps.length, total, current: label})
        const started = Date.now()
        try {
            const detail = await action()
            steps.push({label, detail: String(detail), ok: true, expected, durationMs: Date.now() - started})
        } catch (error) {
            steps.push({label, detail: error.message, ok: false, expected, durationMs: Date.now() - started})
        }
    }

    const gotoPage = async (page, path) => {
        const response = await page.goto(`${baseUrl}${path}`, {waitUntil: 'domcontentloaded', timeout})
        const status = response?.status() ?? null
        if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)
        return status
    }

    const runPageStep = async (page, path, {includeHeader = false} = {}) => {
        await gotoPage(page, path)
        const result = await checkPage(page, {includeHeader, timeout})
        stats.pages++
        stats.inline += result.inline
        stats.panels += result.panels

        if (result.problems.length) {
            throw new Error(`${formsDetail(result)}; ${result.problems.join('; ')}`)
        }
        return formsDetail(result)
    }

    const findPromoLink = async (page, timeout) => {
        // на продакшене список акций дорисовывается скриптом уже после загрузки страницы
        await page.waitForFunction(
            () => [...document.querySelectorAll('a[href]')].some((anchor) => /^\/promo\/\d+/.test(anchor.getAttribute('href') || '')),
            null,
            {timeout: Math.min(timeout, 5000)},
        ).catch(() => {})

        return page.evaluate(() => {
            const link = [...document.querySelectorAll('a[href]')]
                .map((anchor) => anchor.getAttribute('href'))
                .find((href) => /^\/promo\/\d+/.test(href || ''))
            return link || ''
        })
    }

    let browser
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({locale: 'ru-RU'})
        const page = await context.newPage()

        await step('Главная', async () => {
            const status = await gotoPage(page, '/')

            const links = await page.$$eval('.main-nav.menu a[href]', (anchors) => anchors.map((anchor) => anchor.getAttribute('href')))
            pages = [...new Set(links)]
                .filter((href) => href && href.startsWith('/') && !href.startsWith('//') && href !== '/')
            total = 1 + pages.length + 2

            promoPath = await findPromoLink(page, timeout)

            const result = await checkPage(page, {includeHeader: true, timeout})
            stats.pages++
            stats.inline += result.inline
            stats.panels += result.panels
            if (result.problems.length) throw new Error(`${formsDetail(result)}; ${result.problems.join('; ')}`)
            return `${status} · ${formsDetail(result)}`
        }, 'Главная отвечает 200; все формы с согласием (инлайн и выезжающие панели) открываются, заголовок панели соответствует кнопке, чекбокс согласия включается и выключается.')

        for (const path of pages) {
            await step(path, async () => {
                const status = await gotoPage(page, path)

                if (path === '/cars/' || path === '/cars') {
                    const link = page.locator('.cards .cart a[href^="/cars/"]').first()
                    await link.waitFor({state: 'attached', timeout})
                    carPath = await link.getAttribute('href')
                }
                if (path === '/promo/' || path === '/promo') {
                    const link = await findPromoLink(page, timeout)
                    if (link) promoPath = link
                }

                const result = await checkPage(page, {timeout})
                stats.pages++
                stats.inline += result.inline
                stats.panels += result.panels
                if (result.problems.length) throw new Error(`${formsDetail(result)}; ${result.problems.join('; ')}`)
                return `${status} · ${formsDetail(result)}`
            }, 'Страница отвечает 200; все формы с согласием на ней открываются, заголовок панели соответствует кнопке, чекбокс согласия включается и выключается.')
        }

        await step('Карточка автомобиля', async () => {
            if (!carPath) throw new Error('не нашли ссылку на карточку автомобиля')
            return runPageStep(page, carPath)
        }, 'Карточка автомобиля (200) содержит работающие формы с согласием: панели открываются, чекбокс согласия переключается.')

        await step('Страница акции', async () => {
            if (!promoPath) throw new Error('не нашли ссылку на акцию')
            return runPageStep(page, promoPath)
        }, 'Страница акции (200) содержит работающие формы с согласием: панели открываются, чекбокс согласия переключается.')
    } catch (error) {
        failure = error.message
    } finally {
        if (browser) await browser.close()
    }

    onProgress?.({phase: 'done', done: steps.length, total, current: null})

    const failed = steps.filter((item) => !item.ok)
    if (!failure && failed.length) {
        failure = failed.map((item) => `${item.label}: ${item.detail}`).join('; ')
    }

    return {
        environment,
        label: env.label,
        baseUrl,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        ok: !failure && steps.length > 0 && steps.every((item) => item.ok),
        error: failure,
        stats,
        steps,
    }
}
