import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const CARD_LINK = '.cards .cart a.big_link[href*="/cars/"]'
const CARD_PATH = /^\/cars\/[^/?#]+\/[^/?#]+\/[^/?#]+\/?$/
// отдельные слова: не ловим «annulled» или «undefinedness» внутри обычного текста
const BAD_HEADING = /(?:^|[^\wа-яё])(null|undefined)(?:[^\wа-яё]|$)/i

const stripSlash = (path) => (path.length > 1 ? path.replace(/\/+$/, '') : '/')

async function readSeo(page) {
    return page.evaluate(() => {
        const text = (value) => String(value || '').replace(/\s+/g, ' ').trim()
        const h1s = [...document.querySelectorAll('h1')]
        const canonicals = [...document.querySelectorAll('link[rel="canonical"]')]
        const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')]
            .map((node) => text(node.textContent))
            .filter(Boolean)
        return {
            title: text(document.title),
            description: text(document.querySelector('meta[name="description"]')?.getAttribute('content')),
            canonical: canonicals[0]?.getAttribute('href') || '',
            canonicalCount: canonicals.length,
            h1Count: h1s.length,
            h1: text(h1s[0]?.textContent),
            headings,
        }
    })
}

// минимум для индексации: title, description и canonical заполнены, H1 один и непустой,
// в заголовках нет null/undefined; canonical, ведущий на другую страницу, — предупреждение
function checkSeo(data, {path, baseHost}) {
    const problems = []
    const warnings = []

    if (!data.title) problems.push('пустой <title>')
    if (!data.description) problems.push('пустой meta description')
    if (!data.canonical) problems.push('пустой canonical')
    if (data.canonicalCount > 1) problems.push(`canonical встречается ${data.canonicalCount} раза`)
    if (data.h1Count !== 1) problems.push(`H1 на странице: ${data.h1Count}`)
    else if (!data.h1) problems.push('H1 пустой')

    const bad = [...data.headings, data.title].filter((heading) => BAD_HEADING.test(heading))
    if (bad.length) problems.push(`null/undefined в заголовке: «${bad[0].slice(0, 70)}»`)

    if (data.canonical) {
        try {
            const canonical = new URL(data.canonical)
            if (canonical.host !== baseHost) warnings.push(`canonical на ${canonical.host}`)
            if (stripSlash(canonical.pathname) !== stripSlash(path)) {
                warnings.push(`canonical ведёт на ${canonical.pathname}`)
            }
        } catch {
            problems.push('canonical не абсолютный адрес')
        }
    }

    const h1 = data.h1 ? ` · H1 «${data.h1.slice(0, 50)}»` : ''
    const detail = `title ${data.title.length} симв · description ${data.description.length}${h1}`
    return {problems, warnings, detail}
}

// SEO-минимум на четырёх типах страниц: главная, каталог, карточка и бренд из её крошек
export async function runSeoTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const baseHost = new URL(baseUrl).host
    const startedAt = new Date()
    const total = 4
    const steps = []
    let cardHref = ''
    let brandHref = ''

    const expected = 'На странице заполнены title, meta description, один непустой H1 и один canonical на этот же путь и хост; в заголовках нет null/undefined.'
    const step = async (label, action) => {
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
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({locale: 'ru-RU'})
        // подсказка города по IP не нужна и может перекрыть страницу
        await context.addInitScript(() => {
            try {
                localStorage.setItem('citySuggestionSkippedAt', String(Date.now()))
            } catch {
                // приватный режим может запрещать запись
            }
        })
        const page = await context.newPage()

        const open = async (path) => {
            const response = await page.goto(baseUrl + path, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`${path} ответил ${status ?? 'без статуса'}`)
            return new URL(page.url()).pathname
        }

        const verify = async (path) => {
            const data = await readSeo(page)
            const result = checkSeo(data, {path, baseHost})
            if (result.problems.length) throw new Error(result.problems.slice(0, 4).join('; '))
            if (result.warnings.length) {
                return {warning: true, detail: `${result.detail} · ${result.warnings.join(' · ')}`}
            }
            return result.detail
        }

        await step('Главная: SEO', async () => {
            const path = await open('/')
            return verify(path)
        })

        await step('/cars: SEO', async () => {
            const path = await open('/cars')
            cardHref = await page.evaluate((pattern) => {
                const regex = new RegExp(pattern)
                const links = [...document.querySelectorAll('.cards .cart a.big_link[href*="/cars/"]')]
                    .map((node) => node.getAttribute('href'))
                    .filter(Boolean)
                return links.find((href) => {
                    try {
                        return regex.test(new URL(href, location.origin).pathname)
                    } catch {
                        return false
                    }
                }) || ''
            }, CARD_PATH.source)
            return verify(path)
        })

        await step('Карточка: SEO', async () => {
            if (!cardHref) throw new Error('на /cars нет ссылки на карточку')
            const target = new URL(cardHref, baseUrl).href
            const response = await page.goto(target, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`карточка ответила ${status ?? 'без статуса'}`)

            brandHref = await page.evaluate(() => document.querySelector('#auto-brand-link')?.getAttribute('href') || '')
            if (!brandHref) throw new Error('в крошках карточки нет ссылки на марку')
            return verify(new URL(page.url()).pathname)
        })

        await step('Бренд: SEO', async () => {
            if (!brandHref) throw new Error('нет ссылки на бренд-страницу')
            const target = new URL(brandHref, baseUrl).href
            const path = await open(new URL(target).pathname)
            return verify(path)
        })
    } catch (error) {
        // сбой браузера или навигации вне шага: фиксируем его, чтобы отчёт не остался пустым
        const labels = ['Главная: SEO', '/cars: SEO', 'Карточка: SEO', 'Бренд: SEO']
        const last = steps[steps.length - 1]
        if (!last || last.ok) {
            steps.push({
                label: labels[steps.length] || 'SEO',
                detail: error.message,
                ok: false,
                warning: false,
                expected,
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
