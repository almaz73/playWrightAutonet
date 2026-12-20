import {SMOKE_ENVIRONMENTS} from './smoke.js'

// старые адреса, которые должны уходить 301 на актуальный: дубль главной,
// рекламная метка Директа и кириллическая «с» внутри латинского слага
const LEGACY_URLS = [
    {path: '/index.html', target: '/', label: 'Дубль /index.html'},
    {path: '/cars?yclid=123', target: '/cars', label: 'Рекламная метка yclid'},
    {path: '/services/shinnyy-%D1%81entr', target: '/services/shinnyy-centr/', label: 'Кириллическая «с» в слаге'},
]

const stripSlash = (path) => (path.length > 1 ? path.replace(/\/+$/, '') : '/')

async function request(url, timeout) {
    const response = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
        headers: {accept: 'text/html,application/xhtml+xml,*/*;q=0.8'},
    })
    return {
        status: response.status,
        location: response.headers.get('location') || '',
        contentType: response.headers.get('content-type') || '',
        response,
    }
}

async function follow(url, timeout, limit = 5) {
    const hops = []
    let current = url
    for (let i = 0; i <= limit; i += 1) {
        const res = await request(current, timeout)
        await res.response.body?.cancel()
        hops.push({url: current, status: res.status, location: res.location})
        if (res.status >= 300 && res.status < 400 && res.location) {
            current = new URL(res.location, current).href
            continue
        }
        return {finalUrl: current, status: res.status, hops, tooMany: false}
    }
    return {finalUrl: current, status: 0, hops, tooMany: true}
}

// несуществующий путь должен отдать именно 404-страницу, а не 500 и не 200
async function checkNotFound(baseUrl, path, timeout) {
    const url = baseUrl + path
    const res = await request(url, timeout)
    const text = await res.response.text()

    if (res.status === 200) throw new Error('отвечает 200 вместо 404')
    if (res.status >= 500) throw new Error(`отвечает ${res.status} — ошибка сервера вместо 404`)
    if (res.status >= 300 && res.status < 400) throw new Error(`редирект ${res.status} вместо 404-страницы`)
    if (res.status === 410) return {warning: true, detail: '410 вместо 404'}
    if (res.status !== 404) throw new Error(`отвечает ${res.status} вместо 404`)

    const title = (text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim()
    if (!res.contentType.includes('text/html')) return {warning: true, detail: `404 · тип ${res.contentType || 'не указан'}`}
    if (!/404|не найдена/i.test(text)) return {warning: true, detail: `404 · на странице нет отметки 404${title ? ` · «${title.slice(0, 50)}»` : ''}`}
    return title ? `404 · «${title.slice(0, 60)}»` : '404'
}

// http-версия должна отдавать 301 на ту же страницу по https
async function checkUpgrade(baseUrl, timeout) {
    const base = new URL(baseUrl)
    if (base.protocol !== 'https:') return {warning: true, detail: 'локальное окружение: http→https не проверить'}

    const problems = []
    const warnings = []
    const paths = ['/', '/cars']
    let done = 0

    for (const path of paths) {
        const plain = `http://${base.host}${path}`
        const res = await request(plain, timeout)
        await res.response.body?.cancel()

        if (res.status === 308) warnings.push(`${path}: 308 вместо 301`)
        else if (res.status === 302 || res.status === 307) warnings.push(`${path}: ${res.status} (временный) вместо 301`)
        else if (res.status !== 301) {
            problems.push(`${path}: отвечает ${res.status} вместо 301`)
            continue
        }

        let target
        try {
            target = new URL(res.location, plain)
        } catch {
            problems.push(`${path}: некорректный Location`)
            continue
        }

        if (target.protocol !== 'https:') problems.push(`${path}: ведёт на ${target.protocol}//${target.host}`)
        else if (stripSlash(target.pathname) !== stripSlash(path)) problems.push(`${path}: ведёт на ${target.pathname}`)
        else if (target.host !== base.host) warnings.push(`${path}: ведёт на ${target.host}`)
        else done += 1
    }

    if (problems.length) throw new Error(problems.join('; '))
    const detail = `${done} из ${paths.length} · 301 → https`
    return warnings.length ? {warning: true, detail: `${detail} · ${warnings.join(' · ')}`} : detail
}

// старый адрес: 301 на ожидаемый путь, и сама цель должна открываться 200
async function checkLegacy(baseUrl, item, timeout) {
    const base = new URL(baseUrl)
    const url = baseUrl + item.path
    const res = await request(url, timeout)
    await res.response.body?.cancel()

    const warnings = []
    if (res.status === 308) warnings.push('308 вместо 301')
    else if (res.status === 302 || res.status === 307) warnings.push(`${res.status} (временный) вместо 301`)
    else if (res.status !== 301) throw new Error(`отвечает ${res.status} вместо 301`)
    if (!res.location) throw new Error('301 без Location')

    let target
    try {
        target = new URL(res.location, url)
    } catch {
        throw new Error(`некорректный Location «${res.location.slice(0, 60)}»`)
    }
    if (target.protocol !== base.protocol) throw new Error(`ведёт на ${target.protocol}//${target.host}`)
    if (stripSlash(target.pathname) !== stripSlash(item.target)) {
        throw new Error(`ведёт на ${target.pathname} вместо ${item.target}`)
    }
    if (target.host !== base.host) warnings.push(`ведёт на ${target.host}`)

    const final = await follow(target.href, timeout)
    if (final.tooMany) throw new Error('слишком много редиректов по цепочке')
    if (final.status !== 200) throw new Error(`цель ${target.pathname} отвечает ${final.status}`)
    if (final.hops.length > 1) warnings.push(`цепочка из ${final.hops.length} переходов`)

    const detail = `301 → ${target.pathname} · цель 200`
    return warnings.length ? {warning: true, detail: `${detail} · ${warnings.join(' · ')}`} : detail
}

export async function runRedirectsTest({environment, timeout = 30000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const requestTimeout = Math.min(timeout, 15000)
    // путь случайный, без названий марок: иначе общий 301 по марке перехватит его раньше 404
    const notFoundPath = `/page-${Math.random().toString(36).slice(2, 8)}-not-found`
    const total = 2 + LEGACY_URLS.length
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

    await step('Несуществующий путь: 404', () => checkNotFound(baseUrl, notFoundPath, requestTimeout),
        'Несуществующий путь отдаёт 404 с HTML-страницей и отметкой 404 — не 200, не 3xx и не 5xx.')
    await step('http → https: 301', () => checkUpgrade(baseUrl, requestTimeout),
        'HTTP-адреса / и /cars отвечают 301 на тот же путь по HTTPS; 308/302/307 — предупреждение, локально не проверить.')
    for (const item of LEGACY_URLS) {
        await step(`${item.label}: 301`, () => checkLegacy(baseUrl, item, requestTimeout),
            `Старый адрес ${item.path} отвечает 301 на ${item.target}, цель открывается 200, лишних редиректов нет.`)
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
