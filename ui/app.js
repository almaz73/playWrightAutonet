import {computed, createApp, onMounted, ref, watch} from '/vue.js'

const TEST_DEFS = [
    {key: 'api', label: 'API и данные'},
    {key: 'card', label: 'Карточка автомобиля'},
    {key: 'city', label: 'Переключение города'},
    {key: 'feeds', label: 'Sitemap и YML-фид'},
    {key: 'seo', label: 'SEO-минимум'},
    {key: 'redirects', label: '404 и редиректы'},
    {key: 'mobile', label: 'Мобильный вид'},
    {key: 'validation', label: 'Валидация форм'},
    {key: 'availability', label: 'Доступность страниц'},
    {key: 'filter', label: 'Фильтр на главной'},
    {key: 'carsFilter', label: 'Фильтр на /cars'},
    {key: 'banners', label: 'Карусель баннеров'},
    {key: 'forms', label: 'Наличие всех заявок'},
    {key: 'subscription', label: 'Подписка на фильтр'},
    {key: 'links', label: 'Ссылки и изображения'},
    {key: 'catalog', label: 'Сортировка и пагинация'},
    {key: 'jsonld', label: 'JSON-LD разметка'},
    {key: 'perf', label: 'Производительность'},
]
const STORAGE_KEY = 'autonet-smoke-tests'

const loadSelectedTests = () => {
    const selected = Object.fromEntries(TEST_DEFS.map((test) => [test.key, true]))
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
        for (const test of TEST_DEFS) {
            if (typeof stored[test.key] === 'boolean') selected[test.key] = stored[test.key]
        }
    } catch {
        // повреждённое значение игнорируем и оставляем все тесты включёнными
    }
    return selected
}

createApp({
    setup() {
        const environments = ref([])
        const environment = ref('prod')
        const running = ref(false)
        const result = ref(null)
        const error = ref('')
        const progress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const detailsHidden = ref(false)
        let progressTimer = null
        const filterRunning = ref(false)
        const filterResult = ref(null)
        const filterError = ref('')
        const filterProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const filterDetailsHidden = ref(false)
        let filterTimer = null
        const carsFilterRunning = ref(false)
        const carsFilterResult = ref(null)
        const carsFilterError = ref('')
        const carsFilterProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const carsFilterDetailsHidden = ref(false)
        let carsFilterTimer = null
        const bannersRunning = ref(false)
        const bannersResult = ref(null)
        const bannersError = ref('')
        const bannersProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const bannersDetailsHidden = ref(false)
        let bannersTimer = null
        const formsRunning = ref(false)
        const formsResult = ref(null)
        const formsError = ref('')
        const formsProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const formsDetailsHidden = ref(false)
        let formsTimer = null
        const subscriptionRunning = ref(false)
        const subscriptionResult = ref(null)
        const subscriptionError = ref('')
        const subscriptionProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const subscriptionDetailsHidden = ref(false)
        let subscriptionTimer = null
        const apiRunning = ref(false)
        const apiResult = ref(null)
        const apiError = ref('')
        const apiProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const apiDetailsHidden = ref(false)
        let apiTimer = null
        const cardRunning = ref(false)
        const cardResult = ref(null)
        const cardError = ref('')
        const cardProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const cardDetailsHidden = ref(false)
        let cardTimer = null
        const cityRunning = ref(false)
        const cityResult = ref(null)
        const cityError = ref('')
        const cityProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const cityDetailsHidden = ref(false)
        let cityTimer = null
        const feedsRunning = ref(false)
        const feedsResult = ref(null)
        const feedsError = ref('')
        const feedsProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const feedsDetailsHidden = ref(false)
        let feedsTimer = null
        const seoRunning = ref(false)
        const seoResult = ref(null)
        const seoError = ref('')
        const seoProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const seoDetailsHidden = ref(false)
        let seoTimer = null
        const redirectsRunning = ref(false)
        const redirectsResult = ref(null)
        const redirectsError = ref('')
        const redirectsProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const redirectsDetailsHidden = ref(false)
        let redirectsTimer = null
        const mobileRunning = ref(false)
        const mobileResult = ref(null)
        const mobileError = ref('')
        const mobileProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const mobileDetailsHidden = ref(false)
        let mobileTimer = null
        const validationRunning = ref(false)
        const validationResult = ref(null)
        const validationError = ref('')
        const validationProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const validationDetailsHidden = ref(false)
        let validationTimer = null
        const linksRunning = ref(false)
        const linksResult = ref(null)
        const linksError = ref('')
        const linksProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const linksDetailsHidden = ref(false)
        let linksTimer = null
        const catalogRunning = ref(false)
        const catalogResult = ref(null)
        const catalogError = ref('')
        const catalogProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const catalogDetailsHidden = ref(false)
        let catalogTimer = null
        const jsonldRunning = ref(false)
        const jsonldResult = ref(null)
        const jsonldError = ref('')
        const jsonldProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const jsonldDetailsHidden = ref(false)
        let jsonldTimer = null
        const perfRunning = ref(false)
        const perfResult = ref(null)
        const perfError = ref('')
        const perfProgress = ref({phase: 'idle', total: 0, done: 0, current: null})
        const perfDetailsHidden = ref(false)
        let perfTimer = null
        const selectedTests = ref(loadSelectedTests())
        const batchRunning = ref(false)
        const batchCurrent = ref('')
        const batchDone = ref(0)
        const batchTotal = ref(0)

        watch(selectedTests, (value) => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
            } catch {
                // приватный режим может запрещать запись в localStorage
            }
        }, {deep: true})

        const currentBase = computed(() => environments.value.find((env) => env.value === environment.value)?.baseUrl || '')
        const canRun = computed(() => !running.value && !batchRunning.value)
        const anyRunning = computed(() => running.value || filterRunning.value || carsFilterRunning.value || bannersRunning.value || formsRunning.value || subscriptionRunning.value || apiRunning.value || cardRunning.value || cityRunning.value || feedsRunning.value || seoRunning.value || redirectsRunning.value || mobileRunning.value || validationRunning.value || linksRunning.value || catalogRunning.value || jsonldRunning.value || perfRunning.value)
        const busy = computed(() => batchRunning.value || anyRunning.value)
        const selectedCount = computed(() => TEST_DEFS.filter((test) => selectedTests.value[test.key]).length)
        const allTestsSelected = computed(() => selectedCount.value === TEST_DEFS.length)
        const noTestsSelected = computed(() => selectedCount.value === 0)
        const batchDisabled = computed(() => busy.value || !selectedCount.value)
        const batchProgressText = computed(() => `Выполняется ${Math.min(batchDone.value + 1, batchTotal.value)} из ${batchTotal.value}`)

        const selectAllTests = () => {
            for (const test of TEST_DEFS) selectedTests.value[test.key] = true
        }
        const clearAllTests = () => {
            for (const test of TEST_DEFS) selectedTests.value[test.key] = false
        }
        const hideTest = (key) => {
            if (busy.value) return
            selectedTests.value[key] = false
        }

        // пояснение к бейджу «Внимание» / «Ошибка»: как должно быть по этому шагу
        const badgeTitle = (step) => {
            if (!step || !step.expected) return null
            if (step.warning) return `Как должно быть: ${step.expected}`
            if (!step.ok) return `Ожидается: ${step.expected}`
            return null
        }

        const resultRefs = {
            api: apiResult,
            card: cardResult,
            city: cityResult,
            feeds: feedsResult,
            seo: seoResult,
            redirects: redirectsResult,
            mobile: mobileResult,
            validation: validationResult,
            availability: result,
            filter: filterResult,
            carsFilter: carsFilterResult,
            banners: bannersResult,
            forms: formsResult,
            subscription: subscriptionResult,
            links: linksResult,
            catalog: catalogResult,
            jsonld: jsonldResult,
            perf: perfResult,
        }
        const resultFor = (key) => resultRefs[key]?.value || null
        const resultStatus = (key, value) => {
            const res = value || resultFor(key)
            if (!res) return null
            if (!res.ok) return 'fail'
            return res.warnings > 0 ? 'warn' : 'ok'
        }
        const testStatus = computed(() => Object.fromEntries(TEST_DEFS.map((test) => [test.key, resultStatus(test.key)])))

        // показ только оранжевых или только красных карточек; повторный клик возвращает все
        const resultView = ref('all')
        const showResult = (key, value) => {
            const res = value || resultFor(key)
            if (!res) return false
            return resultView.value === 'all' || resultStatus(key, res) === resultView.value
        }
        const canShowWarn = computed(() => !busy.value && TEST_DEFS.some((test) => resultStatus(test.key) === 'warn'))
        const canShowFail = computed(() => !busy.value && TEST_DEFS.some((test) => resultStatus(test.key) === 'fail'))
        const toggleResultView = (mode) => {
            resultView.value = resultView.value === mode ? 'all' : mode
        }
        watch(busy, (isBusy, wasBusy) => {
            if (isBusy && !wasBusy) resultView.value = 'all'
        })
        const progressText = computed(() => {
            const state = progress.value
            if (state.phase === 'starting' || state.phase === 'discovering') return 'Читаем меню на главной…'
            if (state.total) return `Проверено ${state.done} из ${state.total}`
            return 'Проверяем…'
        })
        const filterProgressText = computed(() => {
            const state = filterProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку фильтра…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем фильтр…'
        })
        const carsFilterProgressText = computed(() => {
            const state = carsFilterProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку фильтра на /cars…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем фильтр на /cars…'
        })
        const bannersProgressText = computed(() => {
            const state = bannersProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку баннеров…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем баннеры…'
        })
        const formsProgressText = computed(() => {
            const state = formsProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку заявок…'
            if (state.total) return `Страница ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем заявки…'
        })
        const subscriptionProgressText = computed(() => {
            const state = subscriptionProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку подписки…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем подписку…'
        })
        const apiProgressText = computed(() => {
            const state = apiProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку API…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем API…'
        })
        const cardProgressText = computed(() => {
            const state = cardProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку карточки…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем карточку…'
        })
        const cityProgressText = computed(() => {
            const state = cityProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку города…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем город…'
        })
        const feedsProgressText = computed(() => {
            const state = feedsProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку фидов…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем фиды…'
        })
        const seoProgressText = computed(() => {
            const state = seoProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку SEO…'
            if (state.total) return `Страница ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем SEO…'
        })
        const redirectsProgressText = computed(() => {
            const state = redirectsProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку редиректов…'
            if (state.total) return `Проверка ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем редиректы…'
        })
        const mobileProgressText = computed(() => {
            const state = mobileProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку мобильного вида…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем мобильный вид…'
        })
        const validationProgressText = computed(() => {
            const state = validationProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку валидации форм…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем валидацию форм…'
        })
        const linksProgressText = computed(() => {
            const state = linksProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку ссылок и изображений…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем ссылки и изображения…'
        })
        const catalogProgressText = computed(() => {
            const state = catalogProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку сортировки и пагинации…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем сортировку и пагинацию каталога…'
        })
        const jsonldProgressText = computed(() => {
            const state = jsonldProgress.value
            if (state.phase === 'starting') return 'Запускаем проверку JSON-LD…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Проверяем микроразметку JSON-LD…'
        })
        const perfProgressText = computed(() => {
            const state = perfProgress.value
            if (state.phase === 'starting') return 'Запускаем замеры производительности…'
            if (state.total) return `Шаг ${Math.min(state.done + 1, state.total)} из ${state.total}`
            return 'Замеряем производительность…'
        })

        const formatDate = (value) => new Date(value).toLocaleString('ru-RU')

        const pollProgress = async () => {
            try {
                const response = await fetch('/api/progress', {cache: 'no-store'})
                if (response.ok) progress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollFilterProgress = async () => {
            try {
                const response = await fetch('/api/filter-progress', {cache: 'no-store'})
                if (response.ok) filterProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollCarsFilterProgress = async () => {
            try {
                const response = await fetch('/api/cars-filter-progress', {cache: 'no-store'})
                if (response.ok) carsFilterProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollBannersProgress = async () => {
            try {
                const response = await fetch('/api/banners-progress', {cache: 'no-store'})
                if (response.ok) bannersProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollFormsProgress = async () => {
            try {
                const response = await fetch('/api/forms-progress', {cache: 'no-store'})
                if (response.ok) formsProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollSubscriptionProgress = async () => {
            try {
                const response = await fetch('/api/subscription-progress', {cache: 'no-store'})
                if (response.ok) subscriptionProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollApiProgress = async () => {
            try {
                const response = await fetch('/api/data-progress', {cache: 'no-store'})
                if (response.ok) apiProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollCardProgress = async () => {
            try {
                const response = await fetch('/api/card-progress', {cache: 'no-store'})
                if (response.ok) cardProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollCityProgress = async () => {
            try {
                const response = await fetch('/api/city-progress', {cache: 'no-store'})
                if (response.ok) cityProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollFeedsProgress = async () => {
            try {
                const response = await fetch('/api/feeds-progress', {cache: 'no-store'})
                if (response.ok) feedsProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollSeoProgress = async () => {
            try {
                const response = await fetch('/api/seo-progress', {cache: 'no-store'})
                if (response.ok) seoProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollRedirectsProgress = async () => {
            try {
                const response = await fetch('/api/redirects-progress', {cache: 'no-store'})
                if (response.ok) redirectsProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollMobileProgress = async () => {
            try {
                const response = await fetch('/api/mobile-progress', {cache: 'no-store'})
                if (response.ok) mobileProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollValidationProgress = async () => {
            try {
                const response = await fetch('/api/validation-progress', {cache: 'no-store'})
                if (response.ok) validationProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollLinksProgress = async () => {
            try {
                const response = await fetch('/api/links-progress', {cache: 'no-store'})
                if (response.ok) linksProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollCatalogProgress = async () => {
            try {
                const response = await fetch('/api/catalog-progress', {cache: 'no-store'})
                if (response.ok) catalogProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollJsonldProgress = async () => {
            try {
                const response = await fetch('/api/jsonld-progress', {cache: 'no-store'})
                if (response.ok) jsonldProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        const pollPerfProgress = async () => {
            try {
                const response = await fetch('/api/perf-progress', {cache: 'no-store'})
                if (response.ok) perfProgress.value = await response.json()
            } catch {
                // следующий опрос повторит запрос
            }
        }

        onMounted(async () => {
            const response = await fetch('/api/options')
            const data = await response.json()
            environments.value = data.environments
        })

        const run = async () => {
            running.value = true
            error.value = ''
            result.value = null
            detailsHidden.value = false
            progress.value = {phase: 'starting', total: 0, done: 0, current: null}
            progressTimer = setInterval(pollProgress, 500)
            pollProgress()
            try {
                const response = await fetch('/api/run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                result.value = data
            } catch (runError) {
                error.value = runError.message
            } finally {
                clearInterval(progressTimer)
                progressTimer = null
                running.value = false
            }
        }

        const runFilter = async () => {
            filterRunning.value = true
            filterError.value = ''
            filterResult.value = null
            filterDetailsHidden.value = false
            filterProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            filterTimer = setInterval(pollFilterProgress, 500)
            pollFilterProgress()
            try {
                const response = await fetch('/api/filter-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                filterResult.value = data
            } catch (runError) {
                filterError.value = runError.message
            } finally {
                clearInterval(filterTimer)
                filterTimer = null
                filterRunning.value = false
            }
        }

        const runCarsFilter = async () => {
            carsFilterRunning.value = true
            carsFilterError.value = ''
            carsFilterResult.value = null
            carsFilterDetailsHidden.value = false
            carsFilterProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            carsFilterTimer = setInterval(pollCarsFilterProgress, 500)
            pollCarsFilterProgress()
            try {
                const response = await fetch('/api/cars-filter-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                carsFilterResult.value = data
            } catch (runError) {
                carsFilterError.value = runError.message
            } finally {
                clearInterval(carsFilterTimer)
                carsFilterTimer = null
                carsFilterRunning.value = false
            }
        }

        const runBanners = async () => {
            bannersRunning.value = true
            bannersError.value = ''
            bannersResult.value = null
            bannersDetailsHidden.value = false
            bannersProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            bannersTimer = setInterval(pollBannersProgress, 500)
            pollBannersProgress()
            try {
                const response = await fetch('/api/banners-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                bannersResult.value = data
            } catch (runError) {
                bannersError.value = runError.message
            } finally {
                clearInterval(bannersTimer)
                bannersTimer = null
                bannersRunning.value = false
            }
        }

        const runForms = async () => {
            formsRunning.value = true
            formsError.value = ''
            formsResult.value = null
            formsDetailsHidden.value = false
            formsProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            formsTimer = setInterval(pollFormsProgress, 500)
            pollFormsProgress()
            try {
                const response = await fetch('/api/forms-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                formsResult.value = data
            } catch (runError) {
                formsError.value = runError.message
            } finally {
                clearInterval(formsTimer)
                formsTimer = null
                formsRunning.value = false
            }
        }

        const runSubscription = async () => {
            subscriptionRunning.value = true
            subscriptionError.value = ''
            subscriptionResult.value = null
            subscriptionDetailsHidden.value = false
            subscriptionProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            subscriptionTimer = setInterval(pollSubscriptionProgress, 500)
            pollSubscriptionProgress()
            try {
                const response = await fetch('/api/subscription-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                subscriptionResult.value = data
            } catch (runError) {
                subscriptionError.value = runError.message
            } finally {
                clearInterval(subscriptionTimer)
                subscriptionTimer = null
                subscriptionRunning.value = false
            }
        }

        const runApi = async () => {
            apiRunning.value = true
            apiError.value = ''
            apiResult.value = null
            apiDetailsHidden.value = false
            apiProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            apiTimer = setInterval(pollApiProgress, 500)
            pollApiProgress()
            try {
                const response = await fetch('/api/data-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                apiResult.value = data
            } catch (runError) {
                apiError.value = runError.message
            } finally {
                clearInterval(apiTimer)
                apiTimer = null
                apiRunning.value = false
            }
        }

        const runCard = async () => {
            cardRunning.value = true
            cardError.value = ''
            cardResult.value = null
            cardDetailsHidden.value = false
            cardProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            cardTimer = setInterval(pollCardProgress, 500)
            pollCardProgress()
            try {
                const response = await fetch('/api/card-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                cardResult.value = data
            } catch (runError) {
                cardError.value = runError.message
            } finally {
                clearInterval(cardTimer)
                cardTimer = null
                cardRunning.value = false
            }
        }

        const runCity = async () => {
            cityRunning.value = true
            cityError.value = ''
            cityResult.value = null
            cityDetailsHidden.value = false
            cityProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            cityTimer = setInterval(pollCityProgress, 500)
            pollCityProgress()
            try {
                const response = await fetch('/api/city-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                cityResult.value = data
            } catch (runError) {
                cityError.value = runError.message
            } finally {
                clearInterval(cityTimer)
                cityTimer = null
                cityRunning.value = false
            }
        }

        const runFeeds = async () => {
            feedsRunning.value = true
            feedsError.value = ''
            feedsResult.value = null
            feedsDetailsHidden.value = false
            feedsProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            feedsTimer = setInterval(pollFeedsProgress, 500)
            pollFeedsProgress()
            try {
                const response = await fetch('/api/feeds-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                feedsResult.value = data
            } catch (runError) {
                feedsError.value = runError.message
            } finally {
                clearInterval(feedsTimer)
                feedsTimer = null
                feedsRunning.value = false
            }
        }

        const runSeo = async () => {
            seoRunning.value = true
            seoError.value = ''
            seoResult.value = null
            seoDetailsHidden.value = false
            seoProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            seoTimer = setInterval(pollSeoProgress, 500)
            pollSeoProgress()
            try {
                const response = await fetch('/api/seo-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                seoResult.value = data
            } catch (runError) {
                seoError.value = runError.message
            } finally {
                clearInterval(seoTimer)
                seoTimer = null
                seoRunning.value = false
            }
        }

        const runRedirects = async () => {
            redirectsRunning.value = true
            redirectsError.value = ''
            redirectsResult.value = null
            redirectsDetailsHidden.value = false
            redirectsProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            redirectsTimer = setInterval(pollRedirectsProgress, 500)
            pollRedirectsProgress()
            try {
                const response = await fetch('/api/redirects-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                redirectsResult.value = data
            } catch (runError) {
                redirectsError.value = runError.message
            } finally {
                clearInterval(redirectsTimer)
                redirectsTimer = null
                redirectsRunning.value = false
            }
        }

        const runMobile = async () => {
            mobileRunning.value = true
            mobileError.value = ''
            mobileResult.value = null
            mobileDetailsHidden.value = false
            mobileProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            mobileTimer = setInterval(pollMobileProgress, 500)
            pollMobileProgress()
            try {
                const response = await fetch('/api/mobile-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                mobileResult.value = data
            } catch (runError) {
                mobileError.value = runError.message
            } finally {
                clearInterval(mobileTimer)
                mobileTimer = null
                mobileRunning.value = false
            }
        }

        const runValidation = async () => {
            validationRunning.value = true
            validationError.value = ''
            validationResult.value = null
            validationDetailsHidden.value = false
            validationProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            validationTimer = setInterval(pollValidationProgress, 500)
            pollValidationProgress()
            try {
                const response = await fetch('/api/validation-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                validationResult.value = data
            } catch (runError) {
                validationError.value = runError.message
            } finally {
                clearInterval(validationTimer)
                validationTimer = null
                validationRunning.value = false
            }
        }

        const runLinks = async () => {
            linksRunning.value = true
            linksError.value = ''
            linksResult.value = null
            linksDetailsHidden.value = false
            linksProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            linksTimer = setInterval(pollLinksProgress, 500)
            pollLinksProgress()
            try {
                const response = await fetch('/api/links-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                linksResult.value = data
            } catch (runError) {
                linksError.value = runError.message
            } finally {
                clearInterval(linksTimer)
                linksTimer = null
                linksRunning.value = false
            }
        }

        const runCatalog = async () => {
            catalogRunning.value = true
            catalogError.value = ''
            catalogResult.value = null
            catalogDetailsHidden.value = false
            catalogProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            catalogTimer = setInterval(pollCatalogProgress, 500)
            pollCatalogProgress()
            try {
                const response = await fetch('/api/catalog-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                catalogResult.value = data
            } catch (runError) {
                catalogError.value = runError.message
            } finally {
                clearInterval(catalogTimer)
                catalogTimer = null
                catalogRunning.value = false
            }
        }

        const runJsonLd = async () => {
            jsonldRunning.value = true
            jsonldError.value = ''
            jsonldResult.value = null
            jsonldDetailsHidden.value = false
            jsonldProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            jsonldTimer = setInterval(pollJsonldProgress, 500)
            pollJsonldProgress()
            try {
                const response = await fetch('/api/jsonld-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                jsonldResult.value = data
            } catch (runError) {
                jsonldError.value = runError.message
            } finally {
                clearInterval(jsonldTimer)
                jsonldTimer = null
                jsonldRunning.value = false
            }
        }

        const runPerf = async () => {
            perfRunning.value = true
            perfError.value = ''
            perfResult.value = null
            perfDetailsHidden.value = false
            perfProgress.value = {phase: 'starting', total: 0, done: 0, current: null}
            perfTimer = setInterval(pollPerfProgress, 500)
            pollPerfProgress()
            try {
                const response = await fetch('/api/perf-run', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({environment: environment.value}),
                })
                const data = await response.json()
                if (!response.ok) throw new Error(data.error || 'Не удалось запустить проверку')
                perfResult.value = data
            } catch (runError) {
                perfError.value = runError.message
            } finally {
                clearInterval(perfTimer)
                perfTimer = null
                perfRunning.value = false
            }
        }

        const runAll = async () => {
            const runners = {
                api: runApi,
                card: runCard,
                city: runCity,
                feeds: runFeeds,
                seo: runSeo,
                redirects: runRedirects,
                mobile: runMobile,
                validation: runValidation,
                availability: run,
                filter: runFilter,
                carsFilter: runCarsFilter,
                banners: runBanners,
                forms: runForms,
                subscription: runSubscription,
                links: runLinks,
                catalog: runCatalog,
                jsonld: runJsonLd,
                perf: runPerf,
            }
            const queue = TEST_DEFS.filter((test) => selectedTests.value[test.key])
            if (!queue.length || busy.value) return

            // прошлые результаты убираем, чтобы отключённые тесты не оставались на странице
            result.value = null
            error.value = ''
            filterResult.value = null
            filterError.value = ''
            carsFilterResult.value = null
            carsFilterError.value = ''
            bannersResult.value = null
            bannersError.value = ''
            formsResult.value = null
            formsError.value = ''
            subscriptionResult.value = null
            subscriptionError.value = ''
            apiResult.value = null
            apiError.value = ''
            cardResult.value = null
            cardError.value = ''
            cityResult.value = null
            cityError.value = ''
            feedsResult.value = null
            feedsError.value = ''
            seoResult.value = null
            seoError.value = ''
            redirectsResult.value = null
            redirectsError.value = ''
            mobileResult.value = null
            mobileError.value = ''
            validationResult.value = null
            validationError.value = ''
            linksResult.value = null
            linksError.value = ''
            catalogResult.value = null
            catalogError.value = ''
            jsonldResult.value = null
            jsonldError.value = ''
            perfResult.value = null
            perfError.value = ''

            batchRunning.value = true
            batchDone.value = 0
            batchTotal.value = queue.length
            try {
                for (const test of queue) {
                    batchCurrent.value = test.label
                    await runners[test.key]()
                    batchDone.value += 1
                }
            } finally {
                batchRunning.value = false
                batchCurrent.value = ''
            }
        }

        return {
            environments,
            environment,
            testDefs: TEST_DEFS,
            selectedTests,
            allTestsSelected,
            noTestsSelected,
            selectAllTests,
            clearAllTests,
            hideTest,
            badgeTitle,
            testStatus,
            resultView,
            showResult,
            canShowWarn,
            canShowFail,
            toggleResultView,
            batchRunning,
            batchCurrent,
            batchProgressText,
            batchDisabled,
            busy,
            runAll,
            running,
            result,
            error,
            progress,
            progressText,
            detailsHidden,
            filterRunning,
            filterResult,
            filterDetailsHidden,
            filterError,
            filterProgress,
            filterProgressText,
            carsFilterRunning,
            carsFilterResult,
            carsFilterError,
            carsFilterProgress,
            carsFilterDetailsHidden,
            carsFilterProgressText,
            bannersRunning,
            bannersResult,
            bannersError,
            bannersProgress,
            bannersDetailsHidden,
            bannersProgressText,
            formsRunning,
            formsResult,
            formsError,
            formsProgress,
            formsDetailsHidden,
            formsProgressText,
            subscriptionRunning,
            subscriptionResult,
            subscriptionError,
            subscriptionProgress,
            subscriptionDetailsHidden,
            subscriptionProgressText,
            apiRunning,
            apiResult,
            apiError,
            apiProgress,
            apiDetailsHidden,
            apiProgressText,
            cardRunning,
            cardResult,
            cardError,
            cardProgress,
            cardDetailsHidden,
            cardProgressText,
            cityRunning,
            cityResult,
            cityError,
            cityProgress,
            cityDetailsHidden,
            cityProgressText,
            feedsRunning,
            feedsResult,
            feedsError,
            feedsProgress,
            feedsDetailsHidden,
            feedsProgressText,
            seoRunning,
            seoResult,
            seoError,
            seoProgress,
            seoDetailsHidden,
            seoProgressText,
            redirectsRunning,
            redirectsResult,
            redirectsError,
            redirectsProgress,
            redirectsDetailsHidden,
            redirectsProgressText,
            mobileRunning,
            mobileResult,
            mobileError,
            mobileProgress,
            mobileDetailsHidden,
            mobileProgressText,
            validationRunning,
            validationResult,
            validationError,
            validationProgress,
            validationDetailsHidden,
            validationProgressText,
            linksRunning,
            linksResult,
            linksError,
            linksProgress,
            linksDetailsHidden,
            linksProgressText,
            catalogRunning,
            catalogResult,
            catalogError,
            catalogProgress,
            catalogDetailsHidden,
            catalogProgressText,
            jsonldRunning,
            jsonldResult,
            jsonldError,
            jsonldProgress,
            jsonldDetailsHidden,
            jsonldProgressText,
            perfRunning,
            perfResult,
            perfError,
            perfProgress,
            perfDetailsHidden,
            perfProgressText,
            currentBase,
            canRun,
            formatDate,
            run,
            runFilter,
            runCarsFilter,
            runBanners,
            runForms,
            runSubscription,
            runApi,
            runCard,
            runCity,
            runFeeds,
            runSeo,
            runRedirects,
            runMobile,
            runValidation,
            runLinks,
            runCatalog,
            runJsonLd,
            runPerf,
        }
    },
}).mount('#app')
