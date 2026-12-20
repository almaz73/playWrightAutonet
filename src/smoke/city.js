import {chromium} from 'playwright'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

// сетевые 4xx у аналитики и заблокированных скриптов не считаем ошибкой JS
const IGNORED_CONSOLE = [
    /Failed to load resource/i,
    /net::ERR_/i,
    /metrika/i,
    /mc\.yandex/i,
    /favicon/i,
]

const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim()
const digits = (value) => Number(String(value).replace(/[^\d]/g, '')) || 0
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// проверка переключения города из шапки: витрина и счётчик пересчитываются по городу,
// выбор переживает переход на /cars и перезагрузку, в подвале адреса салонов этого города
export async function runCityTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const total = 9
    const steps = []
    let failure = null
    let city = ''
    let beforeCount = 0
    let afterCount = 0
    let dealerCount = 0
    let cardCount = 0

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

    const counter = () => page.evaluate(() => Number(
        (document.querySelector('#set_filter span.filter_number')?.textContent || '').replace(/\D/g, ''),
    ) || 0)

    const waitCounter = (expected, wait) => page.waitForFunction((value) => {
        const text = document.querySelector('#set_filter span.filter_number')?.textContent || ''
        return Number(text.replace(/\D/g, '')) === value
    }, expected, {timeout: Math.min(wait, 20000)})

    const waitCityLabel = (wait) => page.waitForFunction((name) => {
        const label = document.querySelector('#set_filter .filter_city')
        return !!label && !label.hidden && label.textContent.includes(name)
    }, city, {timeout: Math.min(wait, 20000)})

    // карточки витрины показывают адрес салона, по нему видно город подборки
    const vitrinaStats = () => page.evaluate((name) => {
        const cards = [...document.querySelectorAll('.cards .cart')]
        const blanks = cards.map((card) => card.querySelector('.cart__blank')?.textContent || '')
        return {cards: cards.length, matched: blanks.filter((text) => text.includes(name)).length}
    }, city)

    const waitVitrina = (wait) => page.waitForFunction((name) => {
        const cards = [...document.querySelectorAll('.cards .cart')]
        const blanks = cards.map((card) => card.querySelector('.cart__blank')?.textContent || '')
        return cards.length > 0 && blanks.every((text) => text.includes(name))
    }, city, {timeout: Math.min(wait, 20000)})

    let browser
    let page
    const apiResponses = []
    try {
        browser = await chromium.launch()
        const context = await browser.newContext({locale: 'ru-RU'})
        // подсказку города по IP не показываем: она не относится к проверке и мешает клику
        await context.addInitScript(() => {
            try {
                localStorage.setItem('citySuggestionSkippedAt', String(Date.now()))
            } catch {
                // приватный режим может запрещать запись
            }
        })

        page = await context.newPage()
        const pageErrors = []
        const consoleErrors = []
        page.on('pageerror', (error) => pageErrors.push(error.message))
        page.on('console', (message) => {
            if (message.type() !== 'error') return
            const text = message.text()
            if (!IGNORED_CONSOLE.some((pattern) => pattern.test(text))) consoleErrors.push(text)
        })
        page.on('response', (response) => {
            try {
                const url = new URL(response.url())
                if (url.pathname === '/api/getList') {
                    apiResponses.push({status: response.status(), city: url.searchParams.get('city') || ''})
                }
            } catch {
                // служебные адреса Playwright не разбираем
            }
        })

        await step('Главная открыта', async () => {
            const response = await page.goto(`${baseUrl}/`, {waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)

            await page.waitForFunction(
                () => document.querySelectorAll('.comb__item').length > 1,
                null,
                {timeout},
            )
            await page.waitForFunction(
                () => /\d/.test(document.querySelector('#set_filter span.filter_number')?.textContent || ''),
                null,
                {timeout: Math.min(timeout, 15000)},
            )

            beforeCount = await counter()
            const headerCity = normalize(await page.locator('.comb__selected').first().innerText())
            if (headerCity !== 'Россия') {
                return {warning: true, detail: `в шапке уже ${headerCity}, ждали Россию · счётчик ${beforeCount}`}
            }
            return `Россия · счётчик ${beforeCount}`
        }, 'Главная отвечает 200, в шапке выбрана «Россия», список городов и счётчик предложений загружены.')

        await step('Город выбран в шапке', async () => {
            // берём город, у которого есть и авто, и салоны: тогда проверяемы витрина и подвал
            const picked = await page.evaluate(async () => {
                const names = [...document.querySelectorAll('.comb__item')]
                    .map((node) => node.textContent.trim())
                    .filter((name) => name && name !== 'Россия' && !/\sг$/.test(name))
                const dealers = await fetch('/api/getDealers').then((res) => res.json())
                const dealerCities = new Set(dealers.map((dealer) => dealer.city).filter(Boolean))

                const countFor = async (name) => {
                    const data = await fetch('/api/getListCount?city=' + encodeURIComponent(name))
                        .then((res) => res.json())
                    return Number(data?.totalCount) || 0
                }
                const withSalons = names.filter((name) => dealerCities.has(name))
                for (const name of withSalons.slice(0, 4)) {
                    if (await countFor(name)) {
                        return {city: name, dealerCount: dealers.filter((dealer) => dealer.city === name).length}
                    }
                }
                for (const name of names.slice(0, 6)) {
                    if (await countFor(name)) {
                        return {city: name, dealerCount: dealers.filter((dealer) => dealer.city === name).length}
                    }
                }
                return {city: '', dealerCount: 0}
            })
            city = picked.city
            dealerCount = picked.dealerCount
            if (!city) throw new Error('в шапке нет городов с автомобилями')

            await page.locator('.comb_field').click()
            await page.locator('.comb__item', {hasText: new RegExp(`^${escapeRegex(city)}$`)}).first().click()

            await page.waitForFunction((name) => {
                const selected = document.querySelector('.comb__selected')
                return !!selected && selected.textContent.trim() === name
            }, city, {timeout})
            const stored = await page.evaluate(() => localStorage.getItem('selectedCity'))
            if (stored !== city) throw new Error(`в localStorage «${stored}», выбрали ${city}`)

            return `${city} · салонов в базе: ${dealerCount}`
        }, 'Выбранный город отображается в шапке и сохраняется в localStorage (selectedCity).')

        await step('Витрина и счётчик', async () => {
            const data = await page.evaluate((name) => fetch(
                '/api/getListCount?city=' + encodeURIComponent(name),
            ).then((res) => res.json()), city)
            afterCount = Number(data?.totalCount) || 0
            if (!(afterCount > 0)) throw new Error(`в API у города ${city} нет автомобилей`)

            await waitCounter(afterCount, timeout)
            await waitCityLabel(timeout)

            const stats = await waitVitrina(timeout)
                .then(() => vitrinaStats())
                .catch(() => vitrinaStats())
            if (!stats.cards) {
            return {warning: true, detail: `счётчик ${afterCount} · на главной нет карточек спецпредложений`}
            }
            if (!stats.matched) {
                throw new Error(`витрина не обновилась: ни одна из ${stats.cards} карточек не в ${city}`)
            }
            const detail = `счётчик ${afterCount} · ${stats.matched} из ${stats.cards} авто в городе`
            if (stats.matched < stats.cards) {
                return {warning: true, detail: `${detail} · у остальных другой город`}
            }
            return detail
        }, 'Счётчик и метка города показывают выбранный город, карточки спецпредложений на главной — из этого же города.')

        await step('Переход на /cars', async () => {
            const navResponse = page.waitForResponse((response) => {
                try {
                    return response.request().isNavigationRequest()
                        && new URL(response.url()).pathname.replace(/\/+$/, '') === '/cars'
                } catch {
                    return false
                }
            }, {timeout})
            await page.locator(".header__nav a[href='/cars']").first().click()
            const response = await navResponse
            const status = response.status()
            if (status !== 200) throw new Error(`/cars ответил ${status}`)
            await page.waitForLoadState('domcontentloaded')
            return `/cars · ${status}`
        }, 'Клик по ссылке «Автомобили» открывает страницу /cars с кодом 200.')

        await step('Город сохранён на /cars', async () => {
            await page.waitForFunction((name) => {
                const selected = document.querySelector('.comb__selected')
                return !!selected && selected.textContent.trim() === name
            }, city, {timeout})
            await waitCityLabel(timeout)
            await waitCounter(afterCount, timeout)

            const stored = await page.evaluate(() => localStorage.getItem('selectedCity'))
            if (stored !== city) throw new Error(`после перехода в localStorage «${stored}»`)
            return `${city} · счётчик ${afterCount}`
        }, 'На /cars выбран тот же город: совпадают шапка, метка города, счётчик и localStorage.')

        await step('Витрина на /cars', async () => {
            const stats = await waitVitrina(timeout)
                .then(() => vitrinaStats())
                .catch(() => vitrinaStats())
            cardCount = stats.cards
            const requested = apiResponses.some((item) => item.city === city && item.status === 200)

            if (!stats.cards) throw new Error('на /cars нет карточек каталога')
            if (!stats.matched) {
                throw new Error(`витрина не обновилась: ни одна из ${stats.cards} карточек не в ${city}`)
            }
            const detail = `${stats.matched} из ${stats.cards} карточек в городе${requested ? ' · getList по городу' : ''}`
            if (stats.matched < stats.cards) {
                return {warning: true, detail: `${detail} · у остальных другой город`}
            }
            return detail
        }, 'Все карточки каталога на /cars — из выбранного города, запрос /api/getList идёт с параметром city.')

        await step('Перезагрузка /cars', async () => {
            const response = await page.reload({waitUntil: 'domcontentloaded', timeout})
            const status = response?.status() ?? null
            if (status !== 200) throw new Error(`страница ответила ${status ?? 'без статуса'}`)

            await page.waitForFunction((name) => {
                const selected = document.querySelector('.comb__selected')
                return !!selected && selected.textContent.trim() === name
            }, city, {timeout})
            await waitCityLabel(timeout)
            await waitCounter(afterCount, timeout)

            const stats = await waitVitrina(timeout)
                .then(() => vitrinaStats())
                .catch(() => vitrinaStats())
            const stored = await page.evaluate(() => localStorage.getItem('selectedCity'))
            if (stored !== city) throw new Error(`после перезагрузки в localStorage «${stored}»`)
            if (stats.cards && stats.matched < stats.cards) {
                return {warning: true, detail: `${city} · счётчик ${afterCount} · у ${stats.cards - stats.matched} карточек другой город`}
            }
            return `${city} · счётчик ${afterCount} · город сохранился`
        }, 'После перезагрузки /cars с кодом 200 выбранный город, счётчик и витрина сохраняются.')

        await step('Подвал: салоны города', async () => {
            await page.waitForFunction(
                () => document.querySelectorAll('#addr_foot .address').length > 0,
                null,
                {timeout: Math.min(timeout, 15000)},
            ).catch(() => {})

            const footerCity = normalize(await page.locator('.footer-city-button').first().innerText())
            if (footerCity !== city) throw new Error(`в подвале город «${footerCity}», а выбран ${city}`)

            const shown = await page.evaluate(() => [...document.querySelectorAll('#addr_foot .address')]
                .map((node) => node.textContent.replace(/\s+/g, ' ').trim()))
            if (!shown.length) throw new Error('в подвале нет адресов салонов')

            const dealers = await page.evaluate(() => fetch('/api/getDealers').then((res) => res.json()))
            const expected = dealers
                .filter((dealer) => dealer.city === city)
                .map((dealer) => normalize(String(dealer.address || '').replace(/<br\s*\/?>/gi, ' ')))
                .filter(Boolean)
            if (!expected.length) {
                return {warning: true, detail: `в базе нет салонов ${city}, в подвале адреса: ${shown.join('; ')}`}
            }

            const shownSet = new Set(shown)
            const expectedSet = new Set(expected)
            const missing = [...expectedSet].filter((address) => !shownSet.has(address))
            const extra = [...shownSet].filter((address) => !expectedSet.has(address))
            if (missing.length || extra.length) {
                const parts = []
                if (missing.length) parts.push(`нет: ${missing.slice(0, 3).join('; ')}`)
                if (extra.length) parts.push(`лишние: ${extra.slice(0, 3).join('; ')}`)
                throw new Error(`адреса не совпали с салонами ${city} — ${parts.join(' · ')}`)
            }
            return `салоны города: ${shown.length} · все совпали`
        }, 'В подвале указан выбранный город и все адреса его салонов из /api/getDealers, без пропусков и лишних.')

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
        }, 'При переключении города и переходах нет JS-ошибок (pageerror) и ошибок в консоли браузера.')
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
        city,
        beforeCount,
        afterCount,
        dealerCount,
        cards: cardCount,
        steps,
    }
}
