import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const CARD_LINK = '.cards .cart a.big_link[href^="/cars/"]'
const CARD_URL = /^\/cars\/[^/?#]+\/[^/?#]+\/[^/?#]+\/?$/
const MAX_SHOWN = 5
const CONCURRENCY = 8

const shorten = (value, limit = 90) => (String(value).length > limit ? `${String(value).slice(0, limit - 1)}…` : String(value))

const pathOf = (url, baseUrl) => {
    try {
        const parsed = new URL(url, baseUrl)
        if (baseUrl && parsed.origin === new URL(baseUrl).origin) {
            return parsed.pathname + (parsed.search ? '?' : '')
        }
        return parsed.host + parsed.pathname
    } catch {
        return shorten(url, 80)
    }
}

async function mapLimit(items, limit, action) {
    const results = new Array(items.length)
    let next = 0
    const workers = Array.from({length: Math.min(limit, items.length)}, async () => {
        while (next < items.length) {
            const index = next++
            results[index] = await action(items[index])
        }
    })
    await Promise.all(workers)
    return results
}

async function checkLink(link, timeout) {
    try {
        const response = await fetch(link.url, {
            redirect: 'follow',
            signal: AbortSignal.timeout(timeout),
            headers: {
                accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
                'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
            },
        })
        if (response.body) await response.body.cancel().catch(() => {})
        return {...link, status: response.status, finalUrl: response.url, error: null}
    } catch (error) {
        return {...link, status: 0, finalUrl: '', error: error.message}
    }
}

// прокручиваем страницу, чтобы подгрузились ленивые фото, и собираем ссылки и видимые картинки
async function scanPage(page, timeout) {
    await page.evaluate(async () => {
        const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
        const step = Math.max(300, Math.round(window.innerHeight * 0.8))
        let y = 0
        for (let i = 0; i < 40 && y <= document.documentElement.scrollHeight; i++) {
            window.scrollTo(0, y)
            await sleep(150)
            y += step
        }
        window.scrollTo(0, 0)
        await sleep(200)
    })

    await page.waitForFunction(() => {
        const visible = (img) => {
            const rect = img.getBoundingClientRect()
            const style = getComputedStyle(img)
            return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
        }
        return [...document.images].filter(visible).every((img) => img.complete)
    }, null, {timeout: Math.min(timeout, 8000)}).catch(() => {})

    return page.evaluate(() => {
        const images = []
        const seen = new Set()
        for (const img of document.images) {
            const rect = img.getBoundingClientRect()
            const style = getComputedStyle(img)
            const visible = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
            if (!visible) continue
            const src = img.currentSrc || img.src || ''
            if (!src || seen.has(src)) continue
            seen.add(src)
            images.push({src, complete: img.complete, width: img.naturalWidth})
        }
        const links = [...document.querySelectorAll('a[href]')].map((anchor) => anchor.getAttribute('href') || '')
        return {links, images}
    })
}

function addLinks(rawLinks, pageUrl, baseOrigin, source, links, seen, external) {
    for (const raw of rawLinks) {
        const href = String(raw || '').trim()
        if (!href || href.startsWith('#') || /^(tel|mailto|javascript|data|sms):/i.test(href)) continue

        let url
        try {
            url = new URL(href, pageUrl)
        } catch {
            continue
        }
        if (!/^https?:$/.test(url.protocol)) continue

        if (url.origin !== baseOrigin) {
            external.add(url.origin + url.pathname)
            continue
        }

        url.hash = ''
        const path = url.pathname + url.search
        if (seen.has(path)) continue
        seen.add(path)
        links.push({path, url: url.href, source})
    }
}

function brokenImages(images, baseUrl) {
    const broken = []
    for (const img of images) {
        // у svg без собственных размеров naturalWidth может быть 0 при нормальной отрисовке
        if (/\.svg(\?|#|$)/i.test(img.src)) continue
        if (!img.complete || img.width === 0) broken.push(pathOf(img.src, baseUrl))
    }
    return broken
}

// проверка ссылок и изображений: на главной, /cars и случайной карточке собираем внутренние ссылки
// и видимые фото, каждая ссылка должна отвечать 200, каждое фото — загрузиться
export async function runLinksTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const baseOrigin = new URL(baseUrl).origin
    const startedAt = new Date()
    const total = 4
    const steps = []
    const links = []
    const seen = new Set()
    const external = new Set()
    let checked = 0
    let cardPath = ''
    let failure = null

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
            return value
        } catch (error) {
            steps.push({label, detail: error.message, ok: false, warning: false, expected, durationMs: Date.now() - started})
            return null
        }
    }

    let browser
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({locale: 'ru-RU'})
        const page = await context.newPage()

        const visit = async (path, source) => {
            const response = await page.goto(`${baseUrl}${path}`, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)

            const scanned = await scanPage(page, timeout)
            addLinks(scanned.links, page.url(), baseOrigin, source, links, seen, external)
            const broken = brokenImages(scanned.images, baseUrl)
            if (broken.length) {
                const rest = broken.length > MAX_SHOWN ? ` и ещё ${broken.length - MAX_SHOWN}` : ''
                throw new Error(`не загрузились фото (${broken.length} из ${scanned.images.length}): ${broken.slice(0, MAX_SHOWN).join('; ')}${rest}`)
            }
            return {links: scanned.links.length, images: scanned.images.length}
        }

        await step('Главная: ссылки и фото', async () => {
            const info = await visit('/', 'Главная')
            return `ссылок ${info.links} · фото ${info.images} · все загрузились`
        }, 'Главная отвечает 200, все видимые изображения загрузились, внутренние ссылки собраны.')

        await step('/cars: ссылки и фото', async () => {
            const info = await visit('/cars', '/cars')
            try {
                await page.waitForSelector(CARD_LINK, {state: 'attached', timeout: Math.min(timeout, 10000)})
                const hrefs = await page.$$eval(CARD_LINK, (nodes) => [...new Set(
                    nodes.map((node) => node.getAttribute('href')).filter(Boolean),
                )])
                const cards = hrefs.filter((href) => CARD_URL.test(href))
                if (cards.length) cardPath = cards[Math.floor(Math.random() * cards.length)]
            } catch {
                // карточку не нашли — шаг карточки сообщит об этом
            }
            return `ссылок ${info.links} · фото ${info.images} · все загрузились${cardPath ? ` · карточка ${cardPath}` : ''}`
        }, '/cars отвечает 200, все видимые изображения загрузились, ссылки на карточки найдены.')

        await step('Карточка: ссылки и фото', async () => {
            if (!cardPath) throw new Error('в каталоге не нашли ссылок на карточки')
            const info = await visit(cardPath, 'Карточка')
            return `${new URL(page.url()).pathname} · ссылок ${info.links} · фото ${info.images} · все загрузились`
        }, 'Карточка отвечает 200, все видимые изображения на ней загрузились.')

        await step('Внутренние ссылки', async () => {
            if (!links.length) throw new Error('на страницах не найдено внутренних ссылок')

            const requestTimeout = Math.min(timeout, 15000)
            let done = 0
            const results = await mapLimit(links, CONCURRENCY, async (link) => {
                const result = await checkLink(link, requestTimeout)
                done += 1
                onProgress?.({phase: 'running', done: steps.length, total, current: `Ссылки: ${done} из ${links.length}`})
                return result
            })
            checked = results.length

            const broken = results.filter((item) => item.status < 200 || item.status >= 300)
            if (broken.length) {
                const shown = broken.slice(0, MAX_SHOWN)
                    .map((item) => `${item.status || item.error || '—'} ${shorten(item.path, 70)} (${item.source})`)
                    .join('; ')
                const rest = broken.length > MAX_SHOWN ? ` и ещё ${broken.length - MAX_SHOWN}` : ''
                throw new Error(`битых ссылок ${broken.length} из ${links.length}: ${shown}${rest}`)
            }

            const redirected = results.filter((item) => item.finalUrl && item.finalUrl !== item.url)
            const detail = `${links.length} ссылок · все отвечают 200`
            if (redirected.length) {
                const example = `${shorten(redirected[0].path, 50)} → ${shorten(pathOf(redirected[0].finalUrl, baseUrl), 50)}`
                return {warning: true, detail: `${detail} · редиректов ${redirected.length} (${example})`}
            }
            return detail
        }, 'Все собранные внутренние ссылки со страниц отвечают кодом 200–299 напрямую, без редиректов.')
    } catch (error) {
        failure = error.message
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
        ok: !failure && !failed.length && steps.length === total,
        error: failure || (failed.length ? failed.map((item) => `${item.label}: ${item.detail}`).join('; ') : null),
        warnings: steps.filter((item) => item.warning).length,
        links: checked,
        externalLinks: external.size,
        cardPath,
        steps,
    }
}
