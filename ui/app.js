import {computed, createApp, onMounted, ref, watch} from '/vue.js'

const TEST_DEFS = [
    {key: 'availability', label: 'Доступность страниц'},
    {key: 'filter', label: 'Фильтр на главной'},
    {key: 'carsFilter', label: 'Фильтр на /cars'},
    {key: 'banners', label: 'Карусель баннеров'},
    {key: 'forms', label: 'Наличие всех заявок'},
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
        const environment = ref('local')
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
        const anyRunning = computed(() => running.value || filterRunning.value || carsFilterRunning.value || bannersRunning.value || formsRunning.value)
        const busy = computed(() => batchRunning.value || anyRunning.value)
        const selectedCount = computed(() => TEST_DEFS.filter((test) => selectedTests.value[test.key]).length)
        const batchDisabled = computed(() => busy.value || !selectedCount.value)
        const batchProgressText = computed(() => `Выполняется ${Math.min(batchDone.value + 1, batchTotal.value)} из ${batchTotal.value}`)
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

        const runAll = async () => {
            const runners = {
                availability: run,
                filter: runFilter,
                carsFilter: runCarsFilter,
                banners: runBanners,
                forms: runForms,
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
            currentBase,
            canRun,
            formatDate,
            run,
            runFilter,
            runCarsFilter,
            runBanners,
            runForms,
        }
    },
}).mount('#app')
