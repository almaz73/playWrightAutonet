import http from 'node:http'
import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {runSmoke, SMOKE_ENVIRONMENTS} from './src/smoke/smoke.js'
import {runFilterTest, runCarsFilterTest} from './src/smoke/filter.js'
import {runBannerTest} from './src/smoke/banners.js'
import {runFormsTest} from './src/smoke/forms.js'
import {runSubscriptionTest} from './src/smoke/subscription.js'
import {runApiTest} from './src/smoke/api.js'
import {runCardTest} from './src/smoke/card.js'
import {runCityTest} from './src/smoke/city.js'
import {runFeedsTest} from './src/smoke/feeds.js'
import {runSeoTest} from './src/smoke/seo.js'
import {runRedirectsTest} from './src/smoke/redirects.js'
import {runMobileTest} from './src/smoke/mobile.js'
import {runValidationTest} from './src/smoke/validation.js'
import {runLinksTest} from './src/smoke/links.js'
import {runCatalogTest} from './src/smoke/catalog.js'
import {runJsonLdTest} from './src/smoke/jsonld.js'
import {runPerfTest} from './src/smoke/perf.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const HOST = process.env.SMOKE_HOST || '127.0.0.1'
const PORT = Number(process.env.SMOKE_PORT || 3100)

const STATIC_FILES = {
    '/': ['ui/index.html', 'text/html; charset=utf-8'],
    '/app.js': ['ui/app.js', 'text/javascript; charset=utf-8'],
    '/vue.js': ['node_modules/vue/dist/vue.esm-browser.prod.js', 'text/javascript; charset=utf-8'],
}

let running = false
let progress = {phase: 'idle', total: 0, done: 0, current: null}
let filterRunning = false
let filterProgress = {phase: 'idle', total: 0, done: 0, current: null}
let carsFilterRunning = false
let carsFilterProgress = {phase: 'idle', total: 0, done: 0, current: null}
let bannersRunning = false
let bannersProgress = {phase: 'idle', total: 0, done: 0, current: null}
let formsRunning = false
let formsProgress = {phase: 'idle', total: 0, done: 0, current: null}
let subscriptionRunning = false
let subscriptionProgress = {phase: 'idle', total: 0, done: 0, current: null}
let apiRunning = false
let apiProgress = {phase: 'idle', total: 0, done: 0, current: null}
let cardRunning = false
let cardProgress = {phase: 'idle', total: 0, done: 0, current: null}
let cityRunning = false
let cityProgress = {phase: 'idle', total: 0, done: 0, current: null}
let feedsRunning = false
let feedsProgress = {phase: 'idle', total: 0, done: 0, current: null}
let seoRunning = false
let seoProgress = {phase: 'idle', total: 0, done: 0, current: null}
let redirectsRunning = false
let redirectsProgress = {phase: 'idle', total: 0, done: 0, current: null}
let mobileRunning = false
let mobileProgress = {phase: 'idle', total: 0, done: 0, current: null}
let validationRunning = false
let validationProgress = {phase: 'idle', total: 0, done: 0, current: null}
let linksRunning = false
let linksProgress = {phase: 'idle', total: 0, done: 0, current: null}
let catalogRunning = false
let catalogProgress = {phase: 'idle', total: 0, done: 0, current: null}
let jsonldRunning = false
let jsonldProgress = {phase: 'idle', total: 0, done: 0, current: null}
let perfRunning = false
let perfProgress = {phase: 'idle', total: 0, done: 0, current: null}

function sendJson(res, status, data) {
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'})
    res.end(JSON.stringify(data))
}

function readJson(req) {
    return new Promise((resolve, reject) => {
        let body = ''
        req.on('data', (chunk) => {
            body += chunk
            if (body.length > 10000) {
                reject(new Error('Слишком большой запрос'))
                req.destroy()
            }
        })
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {})
            } catch {
                reject(new Error('Некорректный JSON'))
            }
        })
        req.on('error', reject)
    })
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)

    try {
        if (req.method === 'GET' && url.pathname === '/api/filter-progress') {
            return sendJson(res, 200, {running: filterRunning, ...filterProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/cars-filter-progress') {
            return sendJson(res, 200, {running: carsFilterRunning, ...carsFilterProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/banners-progress') {
            return sendJson(res, 200, {running: bannersRunning, ...bannersProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/forms-progress') {
            return sendJson(res, 200, {running: formsRunning, ...formsProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/subscription-progress') {
            return sendJson(res, 200, {running: subscriptionRunning, ...subscriptionProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/data-progress') {
            return sendJson(res, 200, {running: apiRunning, ...apiProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/card-progress') {
            return sendJson(res, 200, {running: cardRunning, ...cardProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/city-progress') {
            return sendJson(res, 200, {running: cityRunning, ...cityProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/feeds-progress') {
            return sendJson(res, 200, {running: feedsRunning, ...feedsProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/seo-progress') {
            return sendJson(res, 200, {running: seoRunning, ...seoProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/redirects-progress') {
            return sendJson(res, 200, {running: redirectsRunning, ...redirectsProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/mobile-progress') {
            return sendJson(res, 200, {running: mobileRunning, ...mobileProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/validation-progress') {
            return sendJson(res, 200, {running: validationRunning, ...validationProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/links-progress') {
            return sendJson(res, 200, {running: linksRunning, ...linksProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/catalog-progress') {
            return sendJson(res, 200, {running: catalogRunning, ...catalogProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/jsonld-progress') {
            return sendJson(res, 200, {running: jsonldRunning, ...jsonldProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/perf-progress') {
            return sendJson(res, 200, {running: perfRunning, ...perfProgress})
        }

        if (req.method === 'GET' && url.pathname === '/api/progress') {
            return sendJson(res, 200, {running, ...progress})
        }

        if (req.method === 'GET' && url.pathname === '/api/options') {
            return sendJson(res, 200, {
                environments: Object.entries(SMOKE_ENVIRONMENTS).map(([value, env]) => ({
                    value,
                    label: env.label,
                    baseUrl: env.baseUrl,
                })),
            })
        }

        if (req.method === 'POST' && url.pathname === '/api/run') {
            if (running) return sendJson(res, 409, {error: 'Проверка уже выполняется'})

            const body = await readJson(req)
            running = true
            progress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runSmoke({
                    environment: body.environment,
                    onProgress: (state) => {
                        progress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                running = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/filter-run') {
            if (filterRunning) return sendJson(res, 409, {error: 'Проверка фильтра уже выполняется'})

            const body = await readJson(req)
            filterRunning = true
            filterProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runFilterTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        filterProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                filterRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/cars-filter-run') {
            if (carsFilterRunning) return sendJson(res, 409, {error: 'Проверка фильтра /cars уже выполняется'})

            const body = await readJson(req)
            carsFilterRunning = true
            carsFilterProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runCarsFilterTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        carsFilterProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                carsFilterRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/banners-run') {
            if (bannersRunning) return sendJson(res, 409, {error: 'Проверка баннеров уже выполняется'})

            const body = await readJson(req)
            bannersRunning = true
            bannersProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runBannerTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        bannersProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                bannersRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/forms-run') {
            if (formsRunning) return sendJson(res, 409, {error: 'Проверка заявок уже выполняется'})

            const body = await readJson(req)
            formsRunning = true
            formsProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runFormsTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        formsProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                formsRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/subscription-run') {
            if (subscriptionRunning) return sendJson(res, 409, {error: 'Проверка подписки уже выполняется'})

            const body = await readJson(req)
            subscriptionRunning = true
            subscriptionProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runSubscriptionTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        subscriptionProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                subscriptionRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/data-run') {
            if (apiRunning) return sendJson(res, 409, {error: 'Проверка API уже выполняется'})

            const body = await readJson(req)
            apiRunning = true
            apiProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runApiTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        apiProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                apiRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/card-run') {
            if (cardRunning) return sendJson(res, 409, {error: 'Проверка карточки уже выполняется'})

            const body = await readJson(req)
            cardRunning = true
            cardProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runCardTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        cardProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                cardRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/city-run') {
            if (cityRunning) return sendJson(res, 409, {error: 'Проверка города уже выполняется'})

            const body = await readJson(req)
            cityRunning = true
            cityProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runCityTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        cityProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                cityRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/feeds-run') {
            if (feedsRunning) return sendJson(res, 409, {error: 'Проверка фидов уже выполняется'})

            const body = await readJson(req)
            feedsRunning = true
            feedsProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runFeedsTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        feedsProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                feedsRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/seo-run') {
            if (seoRunning) return sendJson(res, 409, {error: 'Проверка SEO уже выполняется'})

            const body = await readJson(req)
            seoRunning = true
            seoProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runSeoTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        seoProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                seoRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/redirects-run') {
            if (redirectsRunning) return sendJson(res, 409, {error: 'Проверка редиректов уже выполняется'})

            const body = await readJson(req)
            redirectsRunning = true
            redirectsProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runRedirectsTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        redirectsProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                redirectsRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/mobile-run') {
            if (mobileRunning) return sendJson(res, 409, {error: 'Проверка мобильного вида уже выполняется'})

            const body = await readJson(req)
            mobileRunning = true
            mobileProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runMobileTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        mobileProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                mobileRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/validation-run') {
            if (validationRunning) return sendJson(res, 409, {error: 'Проверка валидации форм уже выполняется'})

            const body = await readJson(req)
            validationRunning = true
            validationProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runValidationTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        validationProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                validationRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/links-run') {
            if (linksRunning) return sendJson(res, 409, {error: 'Проверка ссылок и изображений уже выполняется'})

            const body = await readJson(req)
            linksRunning = true
            linksProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runLinksTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        linksProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                linksRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/catalog-run') {
            if (catalogRunning) return sendJson(res, 409, {error: 'Проверка сортировки и пагинации уже выполняется'})

            const body = await readJson(req)
            catalogRunning = true
            catalogProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runCatalogTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        catalogProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                catalogRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/jsonld-run') {
            if (jsonldRunning) return sendJson(res, 409, {error: 'Проверка JSON-LD уже выполняется'})

            const body = await readJson(req)
            jsonldRunning = true
            jsonldProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runJsonLdTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        jsonldProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                jsonldRunning = false
            }
        }

        if (req.method === 'POST' && url.pathname === '/api/perf-run') {
            if (perfRunning) return sendJson(res, 409, {error: 'Проверка производительности уже выполняется'})

            const body = await readJson(req)
            perfRunning = true
            perfProgress = {phase: 'starting', total: 0, done: 0, current: null}
            try {
                const result = await runPerfTest({
                    environment: body.environment,
                    onProgress: (state) => {
                        perfProgress = state
                    },
                })
                return sendJson(res, 200, result)
            } finally {
                perfRunning = false
            }
        }

        const file = STATIC_FILES[url.pathname]
        if (req.method === 'GET' && file) {
            const data = await readFile(path.join(__dirname, file[0]))
            res.writeHead(200, {'Content-Type': file[1], 'Cache-Control': 'no-store'})
            return res.end(data)
        }

        sendJson(res, 404, {error: 'Не найдено'})
    } catch (error) {
        sendJson(res, 400, {error: error.message})
    }
})

server.listen(PORT, HOST, () => {
    console.log(`Доступность страниц: http://${HOST}:${PORT}`)
})
