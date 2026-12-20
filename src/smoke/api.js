import {SMOKE_ENVIRONMENTS} from './smoke.js'

const LIST_LIMIT = 100
const MAX_PROBLEMS = 8
const CURRENT_YEAR = new Date().getFullYear()

const isBlank = (value) => value === null || value === undefined || /^(null|undefined)$/i.test(String(value).trim())

const toNumber = (value) => {
    const number = Number(value)
    return Number.isFinite(number) ? number : NaN
}

const shortId = (car, index) => (car?.id ? String(car.id).slice(0, 8) : `#${index + 1}`)

async function getJson(url, timeout) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(timeout),
        headers: {Accept: 'application/json'},
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`ответ ${response.status}${text ? ': ' + text.slice(0, 100) : ''}`)
    try {
        return JSON.parse(text)
    } catch {
        throw new Error('ответ не JSON')
    }
}

// без марки/модели/ссылки карточка получает адрес /cars///... и не открывается,
// без цены она бесполезна в каталоге
function cardProblems(items) {
    const problems = []
    let total = 0
    const add = (car, index, message) => {
        total++
        if (problems.length < MAX_PROBLEMS) problems.push(`${shortId(car, index)}: ${message}`)
    }

    items.forEach((car, index) => {
        if (isBlank(car.brand)) add(car, index, 'нет марки')
        if (isBlank(car.model)) add(car, index, 'нет модели')
        if (isBlank(car.linkId)) add(car, index, 'нет ссылки')
        if (!(toNumber(car.price) > 0)) add(car, index, `цена «${car.price}»`)

        const images = Array.isArray(car.images) ? car.images.filter((src) => !isBlank(src)) : []
        if (images.some((src) => /undefined/i.test(String(src)))) add(car, index, 'битая ссылка на фото')
    })

    if (!total) return null
    const rest = total > problems.length ? `; и ещё ${total - problems.length}` : ''
    return problems.join('; ') + rest
}

// без фото карточка открывается с заглушкой: это не ошибка, но стоит предупредить
function missingPhotos(items) {
    let count = 0
    for (const car of items) {
        const images = Array.isArray(car.images) ? car.images.filter((src) => !isBlank(src)) : []
        if (!images.length) count++
    }
    return count
}

// год и пробег не критичны для открытия карточки: расхождение только предупреждает
function yearMileageWarnings(items) {
    const warnings = []
    let total = 0
    const add = (car, index, message) => {
        total++
        if (warnings.length < MAX_PROBLEMS) warnings.push(`${shortId(car, index)}: ${message}`)
    }

    items.forEach((car, index) => {
        const year = toNumber(car.yearReleased)
        if (!(Number.isInteger(year) && year >= 1950 && year <= CURRENT_YEAR + 1)) {
            add(car, index, `год «${car.yearReleased}»`)
        }
        if (!(toNumber(car.milleage) >= 0)) add(car, index, `пробег «${car.milleage}»`)
    })

    if (!total) return null
    const rest = total > warnings.length ? `; и ещё ${total - warnings.length}` : ''
    return warnings.join('; ') + rest
}

// проверка API и качества данных: контракты эндпоинтов, совпадение счётчиков,
// обязательные поля карточек в нефильтрованной и фильтрованной выдаче
export async function runApiTest({environment, timeout = 20000, onProgress} = {}) {
    const env = SMOKE_ENVIRONMENTS[environment]
    if (!env) throw new Error('Неизвестное окружение')

    const baseUrl = env.baseUrl.replace(/\/+$/, '')
    const startedAt = new Date()
    const total = 8
    const steps = []
    let cars = []
    let totalCount = 0

    const url = (path, params = {}) => {
        const target = new URL(baseUrl + path)
        for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value)
        return target.href
    }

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

    await step('/api/getList: каталог', async () => {
        const data = await getJson(url('/api/getList', {limit: LIST_LIMIT, offset: 0}), timeout)
        if (!data || !Array.isArray(data.items)) throw new Error('в ответе нет массива items')

        const count = toNumber(data.totalCount)
        if (!(count > 0)) throw new Error(`totalCount «${data.totalCount}»`)
        if (!data.items.length) throw new Error('каталог вернул пустой список')
        if (data.items.length > count) throw new Error(`items ${data.items.length} больше totalCount ${count}`)

        cars = data.items
        totalCount = count
        return `${data.items.length} из ${count}`
    }, 'Ответ 200 с валидным JSON: массив items не пуст, totalCount > 0 и не меньше числа items.')

    await step('Поля карточек', () => {
        if (!cars.length) throw new Error('нет данных: каталог не получен')
        const problems = cardProblems(cars)
        if (problems) throw new Error(problems)
        return `${cars.length} карточек · марка, модель, ссылка и цена на месте`
    }, 'У каждой машины в выдаче заполнены марка, модель, ссылка на карточку и цена.')

    await step('Фото в выдаче', () => {
        if (!cars.length) throw new Error('нет данных: каталог не получен')
        const missing = missingPhotos(cars)
        if (missing) return {warning: true, detail: `${missing} из ${cars.length} без фото · карточки откроются с заглушкой`}
        return `${cars.length} карточек · фото есть у всех`
    }, 'У всех карточек каталога есть хотя бы одно фото.')

    await step('Год и пробег', () => {
        if (!cars.length) throw new Error('нет данных: каталог не получен')
        const warnings = yearMileageWarnings(cars)
        if (warnings) return {warning: true, detail: warnings}
        return `${cars.length} карточек · годы и пробег заполнены`
    }, 'У всех машин год выпуска и пробег заполнены и находятся в разумных пределах.')

    await step('/api/getListCount: счётчик', async () => {
        const data = await getJson(url('/api/getListCount'), timeout)
        const count = toNumber(data?.totalCount)
        if (!(count > 0)) throw new Error(`totalCount «${data?.totalCount}»`)
        if (totalCount && count !== totalCount) throw new Error(`${count} против ${totalCount} в getList`)
        return String(count)
    }, 'Ответ 200, totalCount > 0 и совпадает с totalCount из /api/getList.')

    await step('/api/getCarCount: марки', async () => {
        const brands = await getJson(url('/api/getCarCount'), timeout)
        if (!Array.isArray(brands) || !brands.length) throw new Error('список марок пуст')

        const broken = brands.find((brand) => isBlank(brand?.name) || !(toNumber(brand?.count) >= 0))
        if (broken) throw new Error(`битая строка: ${JSON.stringify(broken).slice(0, 100)}`)

        const sum = brands.reduce((acc, brand) => acc + toNumber(brand.count), 0)
        const detail = `${brands.length} марок · ${sum} авто`
        if (totalCount && sum !== totalCount) {
            return {warning: true, detail: `${detail} · в каталоге ${totalCount}: есть авто без марки или кэш не обновился`}
        }
        return detail
    }, 'Список марок не пуст, у каждой марки есть название и количество; сумма количеств равна totalCount каталога.')

    await step('/api/getLatestCarArrivials: новые', async () => {
        const data = await getJson(url('/api/getLatestCarArrivials', {page: 1}), timeout)
        if (data === null) {
            return {warning: true, detail: 'нет актуальных новых авто: файл _newAutoIDS.js устарел или пуст'}
        }
        if (Array.isArray(data)) {
            if (!data.length) return {warning: true, detail: 'список новых авто пуст'}
            throw new Error('неожиданный формат: массив без items')
        }
        if (!data || !Array.isArray(data.items)) throw new Error('в ответе нет массива items')
        if (!data.items.length) return {warning: true, detail: 'список новых авто пуст'}

        const problems = cardProblems(data.items)
        if (problems) throw new Error(problems)

        const missing = missingPhotos(data.items)
        if (missing) {
            return {warning: true, detail: `${data.items.length} авто · ${missing} без фото`}
        }
        return `${data.items.length} авто · страниц ${data.totalPages ?? '—'}`
    }, 'Ответ 200 с непустым массивом items: у новых авто заполнены поля и есть фото.')

    await step('Фильтрованная выдача', async () => {
        const brand = cars.find((car) => !isBlank(car.brand))?.brand
        if (!brand) throw new Error('нет данных: не нашли марку в каталоге')

        const city = cars.find((car) => !isBlank(car.city))?.city
        const params = {brand, limit: 20, offset: 0}
        if (city) params.city = city

        const data = await getJson(url('/api/getList', params), timeout)
        const count = toNumber(data?.totalCount)
        if (!(count > 0)) throw new Error(`по фильтру ${brand}${city ? ' · ' + city : ''} ничего не найдено`)
        if (!Array.isArray(data.items) || !data.items.length) throw new Error('в ответе нет карточек')

        const problems = cardProblems(data.items)
        if (problems) throw new Error(problems)

        const missing = missingPhotos(data.items)
        const brandCity = `${brand}${city ? ' · ' + city : ''}`
        if (missing) return {warning: true, detail: `${brandCity} · ${count} авто · ${missing} без фото`}
        return `${brandCity} · ${count} авто`
    }, 'Фильтр по марке (и городу) возвращает 200 с непустой выдачей, заполненными полями и фото.')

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
        totalCars: totalCount,
        steps,
    }
}
