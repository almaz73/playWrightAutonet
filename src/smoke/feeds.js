import {randomInt} from 'node:crypto'
import {SMOKE_ENVIRONMENTS} from './smoke.js'

const SITEMAP_PATH = '/sitemap.xml'
const YML_PATH = '/yml.xml'
const SAMPLE_SIZE = 15
const CATALOG_PAGE = 500
const MAX_SHOWN = 5

const text = (value) => String(value ?? '')
const shortPath = (url) => {
    try {
        const parsed = new URL(url)
        return parsed.pathname + (parsed.search ? '…' : '')
    } catch {
        return text(url).slice(0, 80)
    }
}

// проверка well-formed XML для больших фидов: пролог, DOCTYPE, комментарии, CDATA
// и баланс тегов — без внешнего парсера
function assertWellFormed(xml, label) {
    const source = xml.charCodeAt(0) === 0xFEFF ? xml.slice(1) : xml
    if (!source.trimStart().startsWith('<?xml')) throw new Error(`${label}: нет XML-пролога`)

    const stack = []
    let pos = 0
    const length = source.length

    while (pos < length) {
        const start = source.indexOf('<', pos)
        if (start === -1) break

        if (source.startsWith('<!--', start)) {
            const end = source.indexOf('-->', start + 4)
            if (end === -1) throw new Error(`${label}: незакрытый комментарий`)
            pos = end + 3
            continue
        }
        if (source.startsWith('<![CDATA[', start)) {
            const end = source.indexOf(']]>', start + 9)
            if (end === -1) throw new Error(`${label}: незакрытый CDATA`)
            pos = end + 3
            continue
        }
        if (source.startsWith('<?', start)) {
            const end = source.indexOf('?>', start + 2)
            if (end === -1) throw new Error(`${label}: незакрытая инструкция`)
            pos = end + 2
            continue
        }
        if (source.startsWith('<!', start)) {
            // внутреннее подмножество DOCTYPE может содержать > внутри [ ... ]
            let end = start + 2
            let depth = 0
            while (end < length) {
                const char = source[end]
                if (char === '[') depth++
                else if (char === ']') depth--
                else if (char === '>' && depth <= 0) break
                end++
            }
            if (end >= length) throw new Error(`${label}: незакрытый DOCTYPE`)
            pos = end + 1
            continue
        }

        let end = start + 1
        let quote = ''
        while (end < length) {
            const char = source[end]
            if (quote) {
                if (char === quote) quote = ''
            } else if (char === '"' || char === "'") {
                quote = char
            } else if (char === '>') {
                break
            }
            end++
        }
        if (end >= length) throw new Error(`${label}: незакрытый тег у позиции ${start}`)

        const raw = source.slice(start + 1, end)
        if (raw.startsWith('/')) {
            const name = raw.slice(1).trim().split(/\s/)[0]
            const opened = stack.pop()
            if (opened !== name) {
                throw new Error(`${label}: </${name}> закрывает <${opened || '—'}>`)
            }
        } else if (!raw.trimEnd().endsWith('/')) {
            const name = raw.trimStart().split(/[\s/>]/)[0]
            if (!/^[A-Za-z_][\w.:-]*$/.test(name)) {
                throw new Error(`${label}: некорректный тег <${name.slice(0, 40)}>`)
            }
            stack.push(name)
        }
        pos = end + 1
    }

    if (stack.length) {
        throw new Error(`${label}: не закрыты ${stack.slice(-3).map((name) => `<${name}>`).join(', ')}`)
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

async function getText(url, timeout) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(timeout),
        headers: {Accept: 'application/xml, text/xml, */*'},
    })
    const body = await response.text()
    return {response, body}
}

async function checkUrl(url, timeout) {
    try {
        const response = await fetch(url, {
            signal: AbortSignal.timeout(timeout),
            redirect: 'follow',
            headers: {Accept: 'text/html,application/xhtml+xml,*/*'},
        })
        const finalUrl = response.url
        if (response.body) await response.body.cancel().catch(() => {})
        return {url, status: response.status, redirected: finalUrl !== url, finalUrl}
    } catch (error) {
        return {url, status: 0, redirected: false, finalUrl: '', error: error.message}
    }
}

async function readCatalog(baseUrl, totalCount, timeout) {
    const offsets = []
    for (let offset = 0; offset < totalCount; offset += CATALOG_PAGE) offsets.push(offset)

    const pages = await mapLimit(offsets, 4, async (offset) => {
        const target = `${baseUrl}/api/getList?limit=${CATALOG_PAGE}&offset=${offset}`
        const response = await fetch(target, {
            signal: AbortSignal.timeout(Math.min(timeout, 30000)),
            headers: {Accept: 'application/json'},
        })
        if (!response.ok) throw new Error(`getList offset ${offset}: ответ ${response.status}`)
        const data = await response.json()
        if (!Array.isArray(data.items)) throw new Error(`getList offset ${offset}: нет массива items`)
        return data.items
    })

    const items = pages.flat()
    return {
        items: items.length,
        withPhoto: items.filter((car) => Array.isArray(car.images) && car.images.some(Boolean)).length,
    }
}

// проверка фидов: sitemap.xml и yml.xml отдаются и разбираются, адреса без ///,
// случайная выборка ссылок отвечает 200, число offer сходится с каталогом
export async function runFeedsTest({environment, timeout = 60000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const baseHost = new URL(baseUrl).host
    const startedAt = new Date()
    const total = 5
    const steps = []
    let sitemapUrls = []
    let ymlAddresses = []
    let offers = 0
    let catalog = 0
    let withPhoto = 0
    let sampled = 0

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

    try {
        await step('/sitemap.xml: 200 и XML', async () => {
            const {response, body} = await getText(`${baseUrl}${SITEMAP_PATH}`, timeout)
            if (response.status !== 200) throw new Error(`ответ ${response.status}`)
            if (body.length < 1000) throw new Error(`слишком короткий ответ: ${body.length} байт`)

            assertWellFormed(body, 'sitemap.xml')
            if (!/<urlset\b/.test(body)) throw new Error('нет корневого элемента <urlset>')

            sitemapUrls = [...body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((match) => match[1].trim())
            if (!sitemapUrls.length) throw new Error('нет адресов в <loc>')

            const type = response.headers.get('content-type') || ''
            const detail = `200 · ${sitemapUrls.length} URL · XML валиден`
            if (!/xml/i.test(type)) return {warning: true, detail: `MIME «${type || 'не указан'}» · ${detail}`}
            return detail
        }, 'Sitemap отвечает 200 с Content-Type XML, документ валиден и содержит корневой <urlset> с адресами <loc>.')

        await step('/yml.xml: 200 и XML', async () => {
            const {response, body} = await getText(`${baseUrl}${YML_PATH}`, timeout)
            if (response.status !== 200) throw new Error(`ответ ${response.status}`)
            if (body.length < 1000) throw new Error(`слишком короткий ответ: ${body.length} байт`)

            assertWellFormed(body, 'yml.xml')
            if (!/<yml_catalog\b/.test(body)) throw new Error('нет корневого элемента <yml_catalog>')
            if (!/<shop\b/.test(body)) throw new Error('нет элемента <shop>')

            offers = (body.match(/<offer\b/g) || []).length
            if (!offers) throw new Error('в фиде нет <offer>')

            ymlAddresses = [...body.matchAll(/<(url|picture)>\s*([^<]+?)\s*<\/\1>/g)].map((match) => match[2].trim())

            const notes = []
            const type = response.headers.get('content-type') || ''
            if (!/xml/i.test(type)) notes.push(`MIME «${type || 'не указан'}»`)

            const dateText = /<yml_catalog[^>]*\bdate="([^"]+)"/.exec(body)?.[1] || ''
            if (!dateText) {
                notes.push('у фида нет даты генерации')
            } else {
                const generatedAt = Date.parse(dateText.replace(' ', 'T'))
                const ageHours = (Date.now() - generatedAt) / 3600000
                if (!Number.isFinite(ageHours)) notes.push(`дата «${dateText}» не разбирается`)
                else if (ageHours > 24) notes.push(`фид обновлялся ${Math.round(ageHours)} ч назад`)
            }

            const detail = `200 · ${offers} offer · XML валиден${dateText ? ` · от ${dateText}` : ''}`
            if (notes.length) return {warning: true, detail: `${detail} · ${notes.join(' · ')}`}
            return detail
        }, 'YML отвечает 200 с Content-Type XML, документ валиден с <yml_catalog><shop> и <offer>, дата генерации не старше 24 часов.')

        await step('Адреса без ///', async () => {
            if (!sitemapUrls.length && !ymlAddresses.length) throw new Error('нет адресов для проверки')

            const triple = [...sitemapUrls, ...ymlAddresses].filter((url) => url.includes('///'))
            const broken = sitemapUrls.filter((url) => {
                try {
                    new URL(url)
                    return false
                } catch {
                    return true
                }
            })
            const doubleSlash = [...sitemapUrls, ...ymlAddresses].filter((url) => {
                try {
                    return new URL(url).pathname.includes('//')
                } catch {
                    return false
                }
            })

            if (broken.length) {
                throw new Error(`${broken.length} неразборчивых адресов: ${broken.slice(0, MAX_SHOWN).join('; ')}`)
            }
            if (triple.length || doubleSlash.length) {
                const examples = [...triple, ...doubleSlash].slice(0, MAX_SHOWN).map(shortPath)
                throw new Error(`адреса с ///: ${triple.length + doubleSlash.length} (${examples.join('; ')})`)
            }

            const foreign = sitemapUrls.filter((url) => {
                try {
                    return new URL(url).host !== baseHost
                } catch {
                    return false
                }
            })
            const detail = `${sitemapUrls.length + ymlAddresses.length} адресов (${sitemapUrls.length} sitemap + ${ymlAddresses.length} YML) · /// нет`
            if (foreign.length) {
                return {warning: true, detail: `${detail} · чужой хост у ${foreign.length}: ${shortPath(foreign[0])}`}
            }
            return detail
        }, 'Все адреса в sitemap и YML абсолютные, без «///» и двойных слэшей в пути, на проверяемом хосте.')

        await step(`${SAMPLE_SIZE} случайных URL`, async () => {
            if (!sitemapUrls.length) throw new Error('нет адресов из sitemap')

            const picked = new Set()
            const size = Math.min(SAMPLE_SIZE, sitemapUrls.length)
            while (picked.size < size) picked.add(sitemapUrls[randomInt(sitemapUrls.length)])
            const urls = [...picked]
            sampled = urls.length

            const results = await mapLimit(urls, 5, (url) => checkUrl(url, Math.min(timeout, 20000)))
            const failed = results.filter((item) => item.status !== 200)
            if (failed.length) {
                const shown = failed.slice(0, MAX_SHOWN)
                    .map((item) => `${item.status || item.error || '—'} ${shortPath(item.url)}`)
                    .join('; ')
                throw new Error(`${failed.length} из ${urls.length} не 200: ${shown}`)
            }

            const redirected = results.filter((item) => item.redirected)
            const detail = `${urls.length} из ${urls.length} ответили 200`
            if (redirected.length) {
                const example = `${shortPath(redirected[0].url)} → ${shortPath(redirected[0].finalUrl)}`
                return {warning: true, detail: `${detail} · редиректов: ${redirected.length} (${example})`}
            }
            return detail
        }, `${SAMPLE_SIZE} случайных URL из sitemap отвечают 200 напрямую, без редиректов.`)

        await step('Offer ≈ каталог', async () => {
            if (!offers) throw new Error('нет данных: YML не получен')

            const response = await fetch(`${baseUrl}/api/getListCount`, {
                signal: AbortSignal.timeout(Math.min(timeout, 20000)),
                headers: {Accept: 'application/json'},
            })
            if (!response.ok) throw new Error(`getListCount ответил ${response.status}`)
            catalog = Number((await response.json())?.totalCount) || 0
            if (!(catalog > 0)) throw new Error(`getListCount вернул «${catalog}»`)

            const cars = await readCatalog(baseUrl, catalog, timeout)
            withPhoto = cars.withPhoto

            const detail = `offer ${offers} · авто с фото ${withPhoto} · всего в каталоге ${catalog}`
            const pctPhoto = withPhoto ? Math.abs(offers - withPhoto) / withPhoto * 100 : 100
            const pctTotal = Math.abs(offers - catalog) / catalog * 100
            const pct = Math.min(pctPhoto, pctTotal)

            if (pct <= 2) {
                if (cars.items !== catalog) {
                    return {warning: true, detail: `${detail} · при пагинации получено ${cars.items}`}
                }
                return detail
            }
            if (pct <= 10) {
                return {warning: true, detail: `${detail} · расхождение ${pct.toFixed(1)}%, фид мог не обновиться`}
            }
            throw new Error(`${detail} · расхождение ${pct.toFixed(1)}% — фид не соответствует каталогу`)
        }, 'Число <offer> в YML соответствует каталогу: расхождение с числом авто с фото или totalCount до 2%, до 10% — предупреждение.')
    } catch {
        // шаг уже записал ошибку; 아래 собираем итог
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
        sitemapUrls: sitemapUrls.length,
        offers,
        catalog,
        withPhoto,
        sampled,
        steps,
    }
}
