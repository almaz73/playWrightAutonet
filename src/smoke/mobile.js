import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const VIEWPORT = {width: 375, height: 812}
const LABELS = [
    'Главная: загружается',
    'Главная: меню открывается',
    'Главная: карточки доступны',
    'Главная: фильтр доступен',
    'Главная: нет горизонтальной прокрутки',
    '/cars: загружается',
    '/cars: карточки доступны',
    '/cars: фильтр доступен',
    '/cars: нет горизонтальной прокрутки',
]
const EXPECTED = [
    'Главная отвечает 200 и открывается в мобильном viewport 375×812.',
    'Кнопка-бургер видна в пределах экрана; меню открывается на всю ширину минимум с 5 видимыми ссылками и закрывается повторным кликом.',
    'Карточки каталога видны; первая вписывается в ширину экрана, кликабельна и ведёт на /cars/.',
    'Блок фильтра и кнопка «Найдено» вписываются в экран, кнопка кликабельна, видны минимум 2 поля, счётчик найденных авто заполнен.',
    'Горизонтальной прокрутки нет: scrollWidth и body.scrollWidth не больше clientWidth.',
    '/cars отвечает 200 и открывается в мобильном viewport 375×812.',
    'Карточки каталога видны; первая вписывается в ширину экрана, кликабельна и ведёт на /cars/.',
    'Блок фильтра и кнопка «Найдено» вписываются в экран, кнопка кликабельна, видны минимум 2 поля, счётчик найденных авто заполнен.',
    'Горизонтальной прокрутки нет: scrollWidth и body.scrollWidth не больше clientWidth.',
]

// мобильный viewport 375×812: меню открывается, карточки и фильтр доступны,
// горизонтальной прокрутки нет (scrollWidth <= clientWidth) на главной и /cars
export async function runMobileTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const total = LABELS.length
    const steps = []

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
        }
    }

    let browser
    let page
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({
            viewport: VIEWPORT,
            screen: VIEWPORT,
            isMobile: true,
            hasTouch: true,
            deviceScaleFactor: 2,
            locale: 'ru-RU',
        })
        // подсказка города по IP и cookie-баннер не относятся к тесту и могут перекрыть элементы
        await context.addInitScript(() => {
            try {
                localStorage.setItem('citySuggestionSkippedAt', String(Date.now()))
                localStorage.setItem('isCoockieBannerShow', new Date().toISOString())
            } catch {
                // приватный режим может запрещать запись
            }
        })
        page = await context.newPage()
        page.setDefaultTimeout(15000)

        const ensureOpened = () => {
            if (!page.url().startsWith('http')) throw new Error('страница не открыта')
        }

        const openPage = async (path) => {
            const response = await page.goto(baseUrl + path, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`${path} ответил ${status ?? 'без статуса'}`)
            const size = await page.evaluate(() => ({w: window.innerWidth, h: window.innerHeight}))
            if (size.w !== VIEWPORT.width || size.h !== VIEWPORT.height) {
                throw new Error(`viewport ${size.w}×${size.h} вместо ${VIEWPORT.width}×${VIEWPORT.height}`)
            }
            return `200 · ${size.w}×${size.h}`
        }

        const menuCheck = async () => {
            ensureOpened()
            const burger = page.locator('.button__burger')
            await burger.waitFor({state: 'visible', timeout: 10000})
            const inside = await page.evaluate(() => {
                const el = document.querySelector('.button__burger')
                const r = el.getBoundingClientRect()
                return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= document.documentElement.clientWidth + 1
            })
            if (!inside) throw new Error('кнопка меню вне экрана')

            await burger.click()
            try {
                await page.waitForFunction(() => {
                    const menu = document.querySelector('.main-nav.menu')
                    if (!menu) return false
                    const r = menu.getBoundingClientRect()
                    return r.width > 0 && r.height > 0 && r.left <= 1 && r.right >= window.innerWidth - 1
                }, null, {timeout: 5000})
            } catch {
                throw new Error('меню не открылось по клику на бургер')
            }

            const opened = await page.evaluate(() => {
                const el = document.querySelector('.main-nav.menu')
                const rect = el.getBoundingClientRect()
                const vw = document.documentElement.clientWidth
                const links = [...el.querySelectorAll('a')].filter((a) => {
                    const r = a.getBoundingClientRect()
                    const s = getComputedStyle(a)
                    return r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= vw + 1 && s.visibility !== 'hidden' && s.display !== 'none'
                })
                return {
                    width: Math.round(rect.width),
                    vw,
                    links: links.length,
                    first: links.slice(0, 3).map((a) => a.textContent.trim()).join(', '),
                }
            })
            if (opened.links < 5) throw new Error(`в открытом меню видно ссылок: ${opened.links}`)

            await burger.click()
            try {
                await page.waitForFunction(() => {
                    const menu = document.querySelector('.main-nav.menu')
                    if (!menu) return true
                    const r = menu.getBoundingClientRect()
                    return r.width === 0 || r.left >= window.innerWidth - 1 || r.right <= 0
                }, null, {timeout: 5000})
            } catch {
                throw new Error('меню не закрылось повторным кликом')
            }

            return `открыто на всю ширину ${opened.width} из ${opened.vw} · ссылок ${opened.links} (${opened.first})`
        }

        const cardsCheck = async () => {
            ensureOpened()
            await page.waitForSelector('.cards .cart', {state: 'attached', timeout: 20000})
            await page.locator('.cards .cart').first().scrollIntoViewIfNeeded()
            await page.waitForTimeout(400)

            const info = await page.evaluate(() => {
                const vw = document.documentElement.clientWidth
                const all = [...document.querySelectorAll('.cards .cart')]
                const cards = all.filter((el) => {
                    const r = el.getBoundingClientRect()
                    return r.width > 0 && r.height > 0
                })
                if (!cards.length) return {cards: 0, total: all.length}

                const card = cards[0]
                const link = card.querySelector('a.big_link[href*="/cars/"]') || card.querySelector('a[href*="/cars/"]')
                const target = link || card
                const r = target.getBoundingClientRect()
                const fits = r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= vw + 1
                const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2))
                const clickable = !!hit && (card === hit || card.contains(hit))
                let href = link?.getAttribute('href') || ''
                if (href) {
                    try {
                        href = new URL(href, location.href).pathname
                    } catch {
                        // оставляем исходный href для отчёта
                    }
                }
                return {
                    cards: cards.length,
                    total: all.length,
                    fits,
                    clickable,
                    left: Math.round(r.left),
                    right: Math.round(r.right),
                    vw,
                    href,
                    hit: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}` : 'ничего',
                }
            })

            if (!info.cards) throw new Error(`всего карточек ${info.total} · видимых нет`)
            if (!info.fits) throw new Error(`первая карточка выходит за экран: ${info.left}..${info.right} при ширине ${info.vw}`)
            if (!info.clickable) throw new Error(`первую карточку перекрывает ${info.hit}`)
            if (!info.href) throw new Error('у первой карточки нет ссылки на /cars/')
            return `карточек ${info.cards} · первая видна и кликабельна`
        }

        const filterCheck = async () => {
            ensureOpened()
            await page.waitForSelector('#set_filter', {state: 'visible', timeout: 20000})

            let counterFilled = true
            try {
                await page.waitForFunction(() => (document.querySelector('#set_filter .filter_number')?.textContent || '').trim().length > 0, null, {timeout: 8000})
            } catch {
                counterFilled = false
            }

            await page.locator('#set_filter').scrollIntoViewIfNeeded()
            await page.waitForTimeout(400)

            const info = await page.evaluate(() => {
                const vw = document.documentElement.clientWidth
                const button = document.querySelector('#set_filter')
                const box = button.getBoundingClientRect()
                const container = button.closest('.filter-white, .filter') || button.closest('section, form') || button.parentElement?.parentElement
                const controls = container
                    ? [...new Set(container.querySelectorAll('.comb_field, .auto-type-button, .frame-filter__item, input, select'))].filter((el) => {
                        const r = el.getBoundingClientRect()
                        const s = getComputedStyle(el)
                        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.left >= -1 && r.right <= vw + 1
                    }).length
                    : 0
                const cbox = container ? container.getBoundingClientRect() : null
                const fits = box.width > 0 && box.height > 0 && box.left >= -1 && box.right <= vw + 1
                const hit = document.elementFromPoint(Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2))
                const clickable = !!hit && (hit === button || button.contains(hit))
                return {
                    controls,
                    fits,
                    clickable,
                    label: (button.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
                    container: !!cbox && cbox.width > 0 && cbox.height > 0,
                    containerFits: !!cbox && cbox.left >= -1 && cbox.right <= vw + 1,
                    containerW: cbox ? Math.round(cbox.width) : 0,
                    vw,
                    hit: hit ? `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}` : 'ничего',
                }
            })

            if (!info.container) throw new Error('не найден блок фильтра вокруг кнопки «Найдено»')
            if (!info.containerFits) throw new Error(`блок фильтра шире экрана: ${info.containerW} при ширине ${info.vw}`)
            if (!info.fits) throw new Error('кнопка «Найдено» выходит за экран')
            if (!info.clickable) throw new Error(`кнопку «Найдено» перекрывает ${info.hit}`)
            if (info.controls < 2) throw new Error(`в фильтре видно полей: ${info.controls}`)

            const detail = `полей ${info.controls} · кнопка «${info.label || 'Найдено'}» кликабельна`
            return counterFilled ? detail : {warning: true, detail: `${detail} · счётчик не заполнился`}
        }

        const scrollCheck = async () => {
            ensureOpened()
            await page.waitForLoadState('load', {timeout: 5000}).catch(() => {})
            await page.waitForTimeout(300)

            const info = await page.evaluate(() => {
                const de = document.documentElement
                const vw = de.clientWidth
                const sw = de.scrollWidth
                const bodySw = document.body.scrollWidth
                let culprit = ''
                if (sw > vw || bodySw > vw) {
                    let max = vw
                    for (const node of document.querySelectorAll('body *')) {
                        const r = node.getBoundingClientRect()
                        const s = getComputedStyle(node)
                        if (r.width <= 0 || r.height <= 0 || s.position === 'fixed') continue
                        const right = r.right + window.scrollX
                        if (right > max) {
                            max = right
                            culprit = `${node.tagName.toLowerCase()}.${String(node.className).split(' ').slice(0, 2).join('.')} до ${Math.round(right)}px`
                        }
                    }
                }
                return {vw, sw, bodySw, culprit}
            })

            if (info.sw > info.vw || info.bodySw > info.vw) {
                const bad = info.sw > info.vw ? info.sw : info.bodySw
                throw new Error(`scrollWidth ${bad} > clientWidth ${info.vw}${info.culprit ? ` · шире всех ${info.culprit}` : ''}`)
            }
            return `ширина ${info.sw} из ${info.vw}`
        }

        await step(LABELS[0], () => openPage('/'), EXPECTED[0])
        await step(LABELS[1], menuCheck, EXPECTED[1])
        await step(LABELS[2], cardsCheck, EXPECTED[2])
        await step(LABELS[3], filterCheck, EXPECTED[3])
        await step(LABELS[4], scrollCheck, EXPECTED[4])
        await step(LABELS[5], () => openPage('/cars'), EXPECTED[5])
        await step(LABELS[6], cardsCheck, EXPECTED[6])
        await step(LABELS[7], filterCheck, EXPECTED[7])
        await step(LABELS[8], scrollCheck, EXPECTED[8])
    } catch (error) {
        // сбой браузера вне шага: фиксируем его, чтобы отчёт не остался пустым
        const last = steps[steps.length - 1]
        if (!last || last.ok) {
            steps.push({
                label: LABELS[steps.length] || 'Мобильный вид',
                detail: error.message,
                ok: false,
                warning: false,
                expected: EXPECTED[steps.length] || '',
                durationMs: 0,
            })
        }
    } finally {
        if (browser) await browser.close()
    }

    onProgress?.({phase: 'done', done: steps.length, total, current: null})

    const failed = steps.filter((item) => !item.ok)
    return {
        environment,
        label: env.label,
        baseUrl,
        startedAt: startedAt.toISOString(),
        durationMs: Date.now() - startedAt.getTime(),
        ok: !failed.length && steps.length === total,
        error: failed.length ? failed.map((item) => `${item.label}: ${item.detail}`).join('; ') : null,
        warnings: steps.filter((item) => item.warning).length,
        steps,
    }
}
