/**
 * Student Deadline Visualizer
 * Основной JavaScript файл приложения
 * 
 * Функции безопасности:
 * - XSS защита через экранирование всего пользовательского ввода
 * - Валидация всех входных данных
 * - Sanitization HTML-контента
 * - Защита от инъекций через localStorage
 * 
 * @version 2.0.0
 */

// ============================================
// Константы и конфигурация
// ============================================
const STORAGE_KEYS = {
    TASKS: 'dedliner_v2_tasks',
    THEME: 'dedliner_v2_theme',
    FOCUS_MODE: 'dedliner_v2_focus_mode',
    USER_ID: 'dedliner_v2_user_id',
    USER_NAME: 'dedliner_v2_user_name',
    BACKUP: 'dedliner_v2_backup'
};

// Предыдущие ключи для миграции
const OLD_STORAGE_KEYS = {
    TASKS: 'deadlineVisualizerTasks',
    THEME: 'deadlineVisualizerTheme',
    FOCUS_MODE: 'deadlineVisualizerFocusMode',
    USER_ID: 'deadlineVisualizerUserId',
    USER_NAME: 'deadlineVisualizerUserName'
};

// Коэффициенты приоритетов для формулы "Паника-метр"
const PRIORITY_WEIGHTS = {
    low: 1,
    medium: 2,
    high: 3
};

// Допустимые значения приоритета (для валидации)
const VALID_PRIORITIES = ['low', 'medium', 'high'];

// Дни недели для отображения
const DAYS_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTHS_RU = [
    'Января', 'Февраля', 'Марта', 'Апреля', 'Мая', 'Июня',
    'Июля', 'Августа', 'Сентября', 'Октября', 'Ноября', 'Декабря'
];

// Максимальная длина полей (защита от переполнения)
const MAX_FIELD_LENGTHS = {
    subject: 100,
    description: 200,
    userName: 50
};

// ============================================
// Глобальное состояние
// ============================================
let tasks = [];
let isFocusMode = false;
let userId = null;
let userName = null;
let backupInterval = null;
let currentSortMode = 'deadline';

// ============================================
// Утилиты безопасности
// ============================================

/**
 * Экранирование HTML для защиты от XSS
 * Преобразует опасные символы в HTML-сущности
 * @param {string} text - Текст для экранирования
 * @returns {string} - Безопасный HTML
 */
function escapeHtml(text) {
    if (typeof text !== 'string') {
        return '';
    }
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Sanitization строки - удаление потенциально опасных символов
 * @param {string} str - Исходная строка
 * @returns {string} - Очищенная строка
 */
function sanitizeString(str) {
    if (typeof str !== 'string') {
        return '';
    }
    // Удаляем null-байты и контролирующие символы
    return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
}

/**
 * Парсинг даты в локальном часовом поясе без побочных эффектов UTC
 * @param {string} dateStr - Дата в формате YYYY-MM-DD
 * @returns {{year:number, month:number, day:number}|null}
 */
function parseDateParts(dateStr) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
    if (!match) {
        return null;
    }

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }

    return { year, month, day };
}

/**
 * Создание валидной локальной даты без смещения по UTC
 * @param {string} dateStr - Дата в формате YYYY-MM-DD
 * @param {string} [timeStr='00:00'] - Время в формате HH:MM
 * @returns {Date|null}
 */
function parseLocalDateTime(dateStr, timeStr = '00:00') {
    const dateParts = parseDateParts(dateStr);
    if (!dateParts || !isValidTime(timeStr)) {
        return null;
    }

    const [hours, minutes] = timeStr.split(':').map(Number);
    const date = new Date(
        dateParts.year,
        dateParts.month - 1,
        dateParts.day,
        hours,
        minutes,
        0,
        0
    );

    if (
        date.getFullYear() !== dateParts.year ||
        date.getMonth() !== dateParts.month - 1 ||
        date.getDate() !== dateParts.day ||
        date.getHours() !== hours ||
        date.getMinutes() !== minutes
    ) {
        return null;
    }

    return date;
}

/**
 * Форматирование даты в локальный YYYY-MM-DD
 * @param {Date} date - Дата
 * @returns {string}
 */
function formatDateInputValue(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

/**
 * Форматирование даты в локальный ICS-формат YYYYMMDDTHHMMSS
 * @param {Date} date - Дата
 * @returns {string}
 */
function formatLocalIcsDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}${month}${day}T${hours}${minutes}${seconds}`;
}

/**
 * Нормализация задачи из localStorage/импорта
 * @param {Object} task - Объект задачи
 * @returns {Object|null}
 */
function normalizeTask(task) {
    if (!task || typeof task !== 'object') {
        return null;
    }

    const subject = sanitizeString(task.subject).slice(0, MAX_FIELD_LENGTHS.subject);
    const description = sanitizeString(task.description).slice(0, MAX_FIELD_LENGTHS.description);
    const deadlineDate = typeof task.deadlineDate === 'string' ? task.deadlineDate : '';
    const deadlineTime = typeof task.deadlineTime === 'string' ? task.deadlineTime : '';
    const priority = typeof task.priority === 'string' ? task.priority : '';
    const id = typeof task.id === 'string' && sanitizeString(task.id) ? sanitizeString(task.id) : generateUUID();
    const completed = task.completed === true;
    const createdAt = Number.isFinite(task.createdAt) ? task.createdAt : Date.now();

    if (!subject || !description || !isValidDate(deadlineDate) || !isValidTime(deadlineTime) || !isValidPriority(priority)) {
        return null;
    }

    return {
        id,
        subject,
        description,
        deadlineDate,
        deadlineTime,
        priority,
        completed,
        createdAt
    };
}

/**
 * Валидация строки на допустимые символы
 * @param {string} str - Строка для проверки
 * @param {number} maxLength - Максимальная длина
 * @returns {boolean} - Валидна ли строка
 */
function isValidString(str, maxLength) {
    if (typeof str !== 'string') {
        return false;
    }
    const sanitized = sanitizeString(str);
    return sanitized.length > 0 && sanitized.length <= maxLength;
}

/**
 * Валидация даты
 * @param {string} dateStr - Строка даты в формате YYYY-MM-DD
 * @returns {boolean} - Валидна ли дата
 */
function isValidDate(dateStr) {
    return parseLocalDateTime(dateStr) !== null;
}

/**
 * Валидация времени
 * @param {string} timeStr - Строка времени в формате HH:MM
 * @returns {boolean} - Валидно ли время
 */
function isValidTime(timeStr) {
    if (!/^\d{2}:\d{2}$/.test(timeStr)) {
        return false;
    }
    const [hours, minutes] = timeStr.split(':').map(Number);
    return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

/**
 * Валидация приоритета
 * @param {string} priority - Значение приоритета
 * @returns {boolean} - Валиден ли приоритет
 */
function isValidPriority(priority) {
    return VALID_PRIORITIES.includes(priority);
}

/**
 * Генерация безопасного UUID v4
 * @returns {string} - Уникальный идентификатор
 */
function generateUUID() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    // Fallback для старых браузеров
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// ============================================
// Работа с localStorage с обработкой ошибок
// ============================================

/**
 * Безопасное чтение из localStorage
 * @param {string} key - Ключ
 * @param {*} defaultValue - Значение по умолчанию
 * @returns {*} - Прочитанное значение или default
 */
function safeLocalStorageGet(key, defaultValue = null) {
    try {
        const item = localStorage.getItem(key);
        if (item === null) {
            return defaultValue;
        }
        return JSON.parse(item);
    } catch (error) {
        console.error(`Ошибка чтения localStorage[${key}]:`, error);
        return defaultValue;
    }
}

/**
 * Безопасная запись в localStorage с обработкой quota exceeded
 * @param {string} key - Ключ
 * @param {*} value - Значение
 * @returns {boolean} - Успешно ли сохранение
 */
function safeLocalStorageSet(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (error) {
        if (error.name === 'QuotaExceededError') {
            showToast('Превышен лимит хранилища. Удалите старые задачи.', 'error');
        } else {
            console.error(`Ошибка записи localStorage[${key}]:`, error);
            showToast('Ошибка сохранения данных', 'error');
        }
        return false;
    }
}

/**
 * Безопасное удаление из localStorage
 * @param {string} key - Ключ
 */
function safeLocalStorageRemove(key) {
    try {
        localStorage.removeItem(key);
    } catch (error) {
        console.error(`Ошибка удаления localStorage[${key}]:`, error);
    }
}

// ============================================
// Управление данными пользователя
// ============================================

/**
 * Миграция данных из старых ключей (v1) в новые (v2)
 * Позволяет сохранить данные пользователя при обновлении приложения
 */
function migrateData() {
    try {
        const oldUserId = safeLocalStorageGet(OLD_STORAGE_KEYS.USER_ID);
        if (!oldUserId) return;

        // Если новые данные еще не созданы, переносим старые
        if (localStorage.getItem(STORAGE_KEYS.USER_ID) === null) {
            // Перенос ID и имени
            safeLocalStorageSet(STORAGE_KEYS.USER_ID, oldUserId);
            const oldName = safeLocalStorageGet(OLD_STORAGE_KEYS.USER_NAME);
            if (oldName) safeLocalStorageSet(STORAGE_KEYS.USER_NAME, oldName);

            // Перенос настроек
            const oldTheme = safeLocalStorageGet(OLD_STORAGE_KEYS.THEME);
            if (oldTheme) safeLocalStorageSet(STORAGE_KEYS.THEME, oldTheme);

            const oldFocus = safeLocalStorageGet(OLD_STORAGE_KEYS.FOCUS_MODE);
            if (oldFocus !== null) safeLocalStorageSet(STORAGE_KEYS.FOCUS_MODE, oldFocus);

            // Перенос задач
            const oldTasksKey = `${OLD_STORAGE_KEYS.TASKS}_${oldUserId}`;
            const oldTasks = safeLocalStorageGet(oldTasksKey);
            if (oldTasks && Array.isArray(oldTasks)) {
                safeLocalStorageSet(`${STORAGE_KEYS.TASKS}_${oldUserId}`, oldTasks);
            }
            
            console.log('Данные успешно мигрированы на версию v2');
        }
    } catch (error) {
        console.error('Ошибка миграции данных:', error);
    }
}

/**
 * Инициализация пользователя (UUID + имя)
 */
function initUser() {
    // Сначала пробуем мигрировать данные
    migrateData();

    // Загрузка или генерация UUID
    userId = safeLocalStorageGet(STORAGE_KEYS.USER_ID);
    if (!userId) {
        userId = generateUUID();
        safeLocalStorageSet(STORAGE_KEYS.USER_ID, userId);
    }
    
    // Загрузка имени
    userName = safeLocalStorageGet(STORAGE_KEYS.USER_NAME, '');
    
    // Отображение в UI
    updateProfileUI();
}

/**
 * Обновление UI профиля
 */
function updateProfileUI() {
    const userIdDisplay = document.getElementById('userIdDisplay');
    const userNameInput = document.getElementById('userName');

    if (userIdDisplay) {
        userIdDisplay.value = userId || 'Не определен';
    }

    if (userNameInput) {
        userNameInput.value = userName || '';
    }
}

/**
 * Сохранение имени пользователя
 * @param {string} name - Имя
 */
function saveUserName(name) {
    const sanitizedName = sanitizeString(name).slice(0, MAX_FIELD_LENGTHS.userName);
    userName = sanitizedName;
    safeLocalStorageSet(STORAGE_KEYS.USER_NAME, sanitizedName);
    updateProfileUI();
}

/**
 * Сброс данных пользователя
 */
function resetUserData() {
    if (confirm('Вы уверены, что хотите сбросить все данные? Это действие необратимо.')) {
        // 1. Очистка задач с текущим ID (динамический ключ)
        if (userId) {
            safeLocalStorageRemove(`${STORAGE_KEYS.TASKS}_${userId}`);
            safeLocalStorageRemove(`${OLD_STORAGE_KEYS.TASKS}_${userId}`);
        }
        
        // 2. Очистка всех базовых ключей приложения (v2)
        Object.values(STORAGE_KEYS).forEach(key => {
            safeLocalStorageRemove(key);
        });

        // 3. Очистка старых ключей (v1)
        Object.values(OLD_STORAGE_KEYS).forEach(key => {
            safeLocalStorageRemove(key);
        });
        
        // 4. Очистка резервной копии
        safeLocalStorageRemove(STORAGE_KEYS.BACKUP);
        
        // Очистка локальных переменных и перезагрузка
        tasks = [];
        userId = null;
        userName = '';
        
        window.location.reload();
    }
}

// ============================================
// Экспорт и импорт данных
// ============================================

/**
 * Экспорт всех данных в JSON файл
 */
function exportData() {
    const exportData = {
        version: '2.0.0',
        exportDate: new Date().toISOString(),
        userId: userId,
        userName: userName,
        tasks: tasks
    };
    
    const jsonString = JSON.stringify(exportData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const link = document.createElement('a');
    link.href = url;
    link.download = `deadline-backup-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    
    showToast('Данные экспортированы', 'success');
}

/**
 * Импорт данных из JSON файла
 * @param {File} file - JSON файл
 */
function importData(file) {
    const reader = new FileReader();
    
    reader.onload = function(e) {
        try {
            const data = JSON.parse(e.target.result);
            
            // Валидация структуры импортируемых данных
            if (!validateImportedData(data)) {
                throw new Error('Неверный формат данных');
            }
            
            // Импорт задач с валидацией
            const importedTasks = data.tasks.map(normalizeTask).filter(Boolean);
            
            if (importedTasks.length === 0 && data.tasks.length > 0) {
                showToast('Ни одна задача не прошла валидацию', 'error');
                return;
            }
            
            // Слияние задач (избегаем дубликатов по ID)
            const existingIds = new Set(tasks.map(t => t.id));
            const newTasks = importedTasks.filter(t => !existingIds.has(t.id));
            
            tasks = [...tasks, ...newTasks];
            saveTasks();
            renderAll();
            
            // Импорт имени пользователя если есть
            if (data.userName) {
                saveUserName(data.userName);
            }
            
            showToast(`Импортировано задач: ${newTasks.length}`, 'success');
        } catch (error) {
            console.error('Ошибка импорта:', error);
            showToast('Ошибка импорта: неверный формат файла', 'error');
        }
    };
    
    reader.onerror = function() {
        showToast('Ошибка чтения файла', 'error');
    };
    
    reader.readAsText(file);
}

/**
 * Валидация структуры импортируемых данных
 * @param {Object} data - Импортируемые данные
 * @returns {boolean} - Валидны ли данные
 */
function validateImportedData(data) {
    return data && 
           typeof data === 'object' && 
           Array.isArray(data.tasks) &&
           (!data.version || typeof data.version === 'string');
}

/**
 * Валидация отдельной задачи
 * @param {Object} task - Задача
 * @returns {boolean} - Валидна ли задача
 */
function validateTask(task) {
    return normalizeTask(task) !== null;
}

// ============================================
// Резервное копирование
// ============================================

/**
 * Создание резервной копии в localStorage
 */
function createBackup() {
    const backup = {
        timestamp: Date.now(),
        tasks: tasks
    };
    safeLocalStorageSet(STORAGE_KEYS.BACKUP, backup);
}

/**
 * Настройка автоматического резервного копирования (каждые 5 минут)
 */
function setupAutoBackup() {
    // Создаем резервную копию при запуске
    createBackup();
    
    // Устанавливаем интервал
    backupInterval = setInterval(createBackup, 5 * 60 * 1000);
}

/**
 * Восстановление из резервной копии
 */
function restoreFromBackup() {
    const backup = safeLocalStorageGet(STORAGE_KEYS.BACKUP);
    if (backup && Array.isArray(backup.tasks)) {
        tasks = backup.tasks.map(normalizeTask).filter(Boolean);
        saveTasks();
        renderAll();
        showToast('Данные восстановлены из резервной копии', 'info');
    }
}

// ============================================
// Инициализация приложения
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    // Инициализация пользователя
    initUser();
    
    // Загрузка данных
    loadTasks();
    loadTheme();
    loadFocusMode();
    
    // Настройка обработчиков событий
    setupEventListeners();
    
    // Настройка резервного копирования
    setupAutoBackup();
    
    // Установка минимальной даты
    setMinDate();
    
    // Первоначальный рендеринг
    renderAll();
    closeProfileSection();
    document.getElementById('themeToggle').setAttribute('aria-pressed', String(document.body.classList.contains('dark-theme')));
    document.getElementById('focusToggle').setAttribute('aria-pressed', String(isFocusMode));
});

// ============================================
// Загрузка и сохранение задач с привязкой к userId
// ============================================

/**
 * Загрузка задач из localStorage
 */
function loadTasks() {
    try {
        // Защита от null userId
        if (!userId) {
            console.warn('userId не инициализирован, пропускаем загрузку задач');
            return;
        }
        
        // Используем ключ с userId для изоляции данных
        const storageKey = `${STORAGE_KEYS.TASKS}_${userId}`;
        const stored = safeLocalStorageGet(storageKey, []);

        // Валидация загруженных задач
        tasks = Array.isArray(stored) ? stored.map(normalizeTask).filter(Boolean) : [];
    } catch (error) {
        console.error('Ошибка загрузки задач:', error);
        tasks = [];
        showToast('Ошибка загрузки данных', 'error');
    }
}

/**
 * Сохранение задач в localStorage
 */
function saveTasks() {
    if (!userId) {
        console.warn('Невозможно сохранить задачи без userId');
        return;
    }

    // Используем ключ с userId для изоляции данных
    const storageKey = `${STORAGE_KEYS.TASKS}_${userId}`;
    safeLocalStorageSet(storageKey, tasks);
}

/**
 * Загрузка темы из localStorage
 */
function loadTheme() {
    const savedTheme = safeLocalStorageGet(STORAGE_KEYS.THEME);
    if (savedTheme === 'dark') {
        document.body.classList.add('dark-theme');
    }

    const themeToggle = document.getElementById('themeToggle');
    if (themeToggle) {
        themeToggle.setAttribute('aria-pressed', String(savedTheme === 'dark'));
    }
}

/**
 * Сохранение темы в localStorage
 */
function saveTheme(isDark) {
    safeLocalStorageSet(STORAGE_KEYS.THEME, isDark ? 'dark' : 'light');
}

/**
 * Загрузка режима фокусировки
 */
function loadFocusMode() {
    const saved = safeLocalStorageGet(STORAGE_KEYS.FOCUS_MODE);
    isFocusMode = saved === true;
    if (isFocusMode) {
        document.body.classList.add('focus-mode');
    }

    const focusToggle = document.getElementById('focusToggle');
    if (focusToggle) {
        focusToggle.setAttribute('aria-pressed', String(isFocusMode));
    }
}

/**
 * Сохранение режима фокусировки
 */
function saveFocusMode() {
    safeLocalStorageSet(STORAGE_KEYS.FOCUS_MODE, isFocusMode);
}

// ============================================
// Установка минимальной даты (сегодня)
// ============================================
function setMinDate() {
    const today = formatDateInputValue(new Date());
    const dateInputs = document.querySelectorAll('input[type="date"]');
    dateInputs.forEach(input => {
        input.setAttribute('min', today);
    });
}

// ============================================
// Настройка обработчиков событий
// ============================================
function setupEventListeners() {
    // Форма добавления задачи
    document.getElementById('taskForm').addEventListener('submit', handleAddTask);
    
    // Форма редактирования
    document.getElementById('editForm').addEventListener('submit', handleEditTask);
    
    // Переключатель темы
    document.getElementById('themeToggle').addEventListener('click', toggleTheme);
    
    // Переключатель режима фокусировки
    document.getElementById('focusToggle').addEventListener('click', toggleFocusMode);
    
    // Переключатель профиля
    document.getElementById('profileToggle').addEventListener('click', toggleProfileSection);
    
    // Сортировка "Паника-метр"
    document.getElementById('sortByPanic').addEventListener('click', sortByPanicMeter);
    
    // Отмена редактирования
    document.getElementById('cancelEdit').addEventListener('click', closeEditModal);
    
    // Закрытие модального окна по клику вне его
    document.getElementById('editModal').addEventListener('click', (e) => {
        if (e.target.id === 'editModal') {
            closeEditModal();
        }
    });
    
    // Обработка импорта данных
    document.getElementById('importDataInput').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
            importData(file);
            e.target.value = ''; // Сброс для возможности повторного импорта
        }
    });
    
    // Экспорт данных
    document.getElementById('exportDataBtn').addEventListener('click', exportData);
    
    // Сохранение профиля
    document.getElementById('saveProfileBtn').addEventListener('click', handleSaveProfile);
    
    // Сброс данных
    document.getElementById('resetDataBtn').addEventListener('click', resetUserData);
    
    // Закрытие профиля по ESC
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeEditModal();
            closeProfileSection();
        }
    });
}

// ============================================
// Управление профилем
// ============================================

/**
 * Переключение видимости секции профиля
 */
function toggleProfileSection() {
    const section = document.getElementById('profileSection');
    section.classList.toggle('hidden');
    document.getElementById('profileToggle').setAttribute('aria-expanded', String(!section.classList.contains('hidden')));
}

/**
 * Закрытие секции профиля
 */
function closeProfileSection() {
    const section = document.getElementById('profileSection');
    section.classList.add('hidden');
    document.getElementById('profileToggle').setAttribute('aria-expanded', 'false');
}

/**
 * Обработка сохранения профиля
 */
function handleSaveProfile() {
    const nameInput = document.getElementById('userName');
    const name = nameInput.value.trim();
    
    if (name.length > MAX_FIELD_LENGTHS.userName) {
        showToast(`Имя не должно превышать ${MAX_FIELD_LENGTHS.userName} символов`, 'error');
        return;
    }
    
    saveUserName(name);
    showToast('Профиль сохранён', 'success');
}

// ============================================
// Валидация даты
// ============================================
function validateDate(input) {
    const selectedDate = parseLocalDateTime(input.value);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    if (selectedDate && selectedDate < today) {
        showToast('Дата не может быть в прошлом', 'error');
        input.value = '';
    }
}

// ============================================
// CRUD операции с задачами
// ============================================

/**
 * Обработка добавления задачи
 */
function handleAddTask(e) {
    e.preventDefault();
    
    // Очистка предыдущих ошибок
    clearFormErrors('taskForm');
    
    // Получение и санитизация данных
    const subject = sanitizeString(document.getElementById('subject').value);
    const description = sanitizeString(document.getElementById('description').value);
    const deadlineDate = document.getElementById('deadlineDate').value;
    const deadlineTime = document.getElementById('deadlineTime').value;
    const priority = document.getElementById('priority').value;
    
    // Валидация полей
    let hasErrors = false;
    
    if (!isValidString(subject, MAX_FIELD_LENGTHS.subject)) {
        showFieldError('subject', 'Введите название предмета');
        hasErrors = true;
    }
    
    if (!isValidString(description, MAX_FIELD_LENGTHS.description)) {
        showFieldError('description', 'Введите описание задачи');
        hasErrors = true;
    }
    
    if (!isValidDate(deadlineDate)) {
        showFieldError('deadlineDate', 'Выберите корректную дату');
        hasErrors = true;
    }
    
    if (!isValidTime(deadlineTime)) {
        showFieldError('deadlineTime', 'Выберите корректное время');
        hasErrors = true;
    }
    
    if (!isValidPriority(priority)) {
        showToast('Неверный приоритет', 'error');
        hasErrors = true;
    }
    
    // Валидация даты и времени (не в прошлом)
    if (!hasErrors) {
        const selectedDateTime = parseLocalDateTime(deadlineDate, deadlineTime);
        const now = new Date();
        
        if (!selectedDateTime || selectedDateTime <= now) {
            showFieldError('deadlineDate', 'Дедлайн не может быть в прошлом');
            hasErrors = true;
        }
    }
    
    if (hasErrors) {
        return;
    }
    
    // Создание задачи
    const task = {
        id: generateUUID(),
        subject: subject,
        description: description,
        deadlineDate: deadlineDate,
        deadlineTime: deadlineTime,
        priority: priority,
        completed: false,
        createdAt: Date.now()
    };
    
    tasks.push(task);
    saveTasks();
    renderAll();
    
    // Очистка формы
    document.getElementById('taskForm').reset();
    setMinDate();
    
    showToast('Задача успешно добавлена', 'success');
}

/**
 * Обработка редактирования задачи
 */
function handleEditTask(e) {
    e.preventDefault();
    
    // Очистка предыдущих ошибок
    clearFormErrors('editForm');
    
    const taskId = document.getElementById('editTaskId').value;
    const subject = sanitizeString(document.getElementById('editSubject').value);
    const description = sanitizeString(document.getElementById('editDescription').value);
    const deadlineDate = document.getElementById('editDeadlineDate').value;
    const deadlineTime = document.getElementById('editDeadlineTime').value;
    const priority = document.getElementById('editPriority').value;
    
    // Валидация
    let hasErrors = false;
    
    if (!isValidString(subject, MAX_FIELD_LENGTHS.subject)) {
        showFieldError('editSubject', 'Введите название предмета');
        hasErrors = true;
    }
    
    if (!isValidString(description, MAX_FIELD_LENGTHS.description)) {
        showFieldError('editDescription', 'Введите описание задачи');
        hasErrors = true;
    }
    
    if (!isValidDate(deadlineDate)) {
        showFieldError('editDeadlineDate', 'Выберите корректную дату');
        hasErrors = true;
    }
    
    if (!isValidTime(deadlineTime)) {
        showFieldError('editDeadlineTime', 'Выберите корректное время');
        hasErrors = true;
    }
    
    if (!isValidPriority(priority)) {
        showToast('Неверный приоритет', 'error');
        hasErrors = true;
    }
    
    if (!hasErrors) {
        const selectedDateTime = parseLocalDateTime(deadlineDate, deadlineTime);
        const now = new Date();
        
        if (!selectedDateTime || selectedDateTime <= now) {
            showFieldError('editDeadlineDate', 'Дедлайн не может быть в прошлом');
            hasErrors = true;
        }
    }
    
    if (hasErrors) {
        return;
    }
    
    const taskIndex = tasks.findIndex(t => t.id === taskId);
    if (taskIndex === -1) {
        showToast('Задача не найдена', 'error');
        return;
    }
    
    tasks[taskIndex] = {
        ...tasks[taskIndex],
        subject,
        description,
        deadlineDate,
        deadlineTime,
        priority
    };
    
    saveTasks();
    closeEditModal();
    renderAll();
    
    showToast('Задача обновлена', 'success');
}

/**
 * Удаление задачи
 */
function deleteTask(taskId) {
    const taskIndex = tasks.findIndex(t => t.id === taskId);
    if (taskIndex === -1) return;
    
    tasks.splice(taskIndex, 1);
    saveTasks();
    renderAll();
    
    showToast('Задача удалена', 'info');
}

/**
 * Переключение статуса выполнения
 */
function toggleComplete(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    task.completed = !task.completed;
    saveTasks();
    renderAll();

    const message = task.completed ? 'Задача выполнена' : 'Задача возвращена в активные';
    showToast(message, task.completed ? 'success' : 'info');
}

// ============================================
// Отображение ошибок валидации
// ============================================

/**
 * Показ ошибки для конкретного поля
 */
function showFieldError(fieldId, message) {
    const input = document.getElementById(fieldId);
    const errorElement = document.getElementById(fieldId + 'Error') || 
                         document.getElementById('edit' + fieldId.charAt(0).toUpperCase() + fieldId.slice(1) + 'Error');
    
    if (input) {
        input.closest('.form-group').classList.add('input-error');
    }
    
    if (errorElement) {
        errorElement.textContent = message;
    }
}

/**
 * Очистка ошибок формы
 */
function clearFormErrors(formId) {
    const form = document.getElementById(formId);
    if (!form) return;
    
    form.querySelectorAll('.form-group').forEach(group => {
        group.classList.remove('input-error');
    });
    
    form.querySelectorAll('.error-message').forEach(error => {
        error.textContent = '';
    });
}

// ============================================
// Рендеринг
// ============================================

/**
 * Рендеринг всех компонентов
 */
function renderAll() {
    renderTasks();
    renderHeatmap();
    updateTaskCount();
}

/**
 * Рендеринг списка задач
 */
function renderTasks() {
    const tasksList = document.getElementById('tasksList');
    const emptyState = document.getElementById('emptyState');
    
    if (tasks.length === 0) {
        tasksList.innerHTML = '';
        emptyState.classList.add('visible');
        return;
    }
    
    emptyState.classList.remove('visible');
    
    // Сортировка по дедлайну (по умолчанию)
    const sortedTasks = [...tasks].sort((a, b) => {
        if (currentSortMode === 'panic') {
            if (a.completed && !b.completed) return 1;
            if (!a.completed && b.completed) return -1;

            const now = Date.now();
            const dateA = parseLocalDateTime(a.deadlineDate, a.deadlineTime)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const dateB = parseLocalDateTime(b.deadlineDate, b.deadlineTime)?.getTime() ?? Number.MAX_SAFE_INTEGER;
            const panicA = (dateA - now) / PRIORITY_WEIGHTS[a.priority];
            const panicB = (dateB - now) / PRIORITY_WEIGHTS[b.priority];
            return panicA - panicB;
        }

        const dateA = parseLocalDateTime(a.deadlineDate, a.deadlineTime)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dateB = parseLocalDateTime(b.deadlineDate, b.deadlineTime)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return dateA - dateB;
    });
    
    tasksList.innerHTML = sortedTasks.map(task => createTaskCard(task)).join('');
    
    // Добавляем обработчики событий на кнопки
    tasksList.querySelectorAll('.task-card').forEach(card => {
        const taskId = card.dataset.id;
        
        const completeBtn = card.querySelector('.complete-btn');
        const editBtn = card.querySelector('.edit-btn');
        const deleteBtn = card.querySelector('.delete-btn');
        const exportBtn = card.querySelector('.export-btn');
        
        if (completeBtn) completeBtn.addEventListener('click', () => toggleComplete(taskId));
        if (editBtn) editBtn.addEventListener('click', () => openEditModal(taskId));
        if (deleteBtn) deleteBtn.addEventListener('click', () => deleteTask(taskId));
        if (exportBtn) exportBtn.addEventListener('click', () => exportToIcs(taskId));
    });

    const sortButton = document.getElementById('sortByPanic');
    if (sortButton) {
        sortButton.setAttribute('aria-pressed', String(currentSortMode === 'panic'));
    }
}

/**
 * Создание HTML карточки задачи
 */
function createTaskCard(task) {
    const deadline = parseLocalDateTime(task.deadlineDate, task.deadlineTime);
    if (!deadline) {
        return '';
    }

    const now = new Date();
    const timeLeft = deadline - now;
    const hoursLeft = Math.floor(timeLeft / (1000 * 60 * 60));
    const daysLeft = Math.floor(timeLeft / (1000 * 60 * 60 * 24));
    
    // Определение срочности
    const isUrgent = hoursLeft <= 24 && hoursLeft > 0 && !task.completed;
    const isCompleted = task.completed;
    
    // Форматирование даты
    const formattedDate = formatDate(deadline);
    const formattedTime = formatTime(deadline);
    
    // Текст времени до дедлайна
    let timeLeftText;
    if (timeLeft <= 0) {
        timeLeftText = 'Просрочено';
    } else if (hoursLeft < 1) {
        const minutes = Math.floor(timeLeft / (1000 * 60));
        timeLeftText = `${minutes} мин`;
    } else if (hoursLeft < 24) {
        timeLeftText = `${hoursLeft} ч`;
    } else if (daysLeft < 7) {
        timeLeftText = `${daysLeft} дн`;
    } else {
        timeLeftText = `${Math.floor(daysLeft / 7)} нед`;
    }
    
    // Приоритет на русском
    const priorityLabels = {
        low: 'Низкий',
        medium: 'Средний',
        high: 'Высокий'
    };
    
    // SVG иконки
    const icons = {
        calendar: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" stroke="currentColor" stroke-width="2"/><path d="M16 2V6M8 2V6M3 10H21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        clock: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/><path d="M12 6V12L16 14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        check: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 6L9 17L4 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        edit: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4C3.46957 4 2.96086 4.21071 2.58579 4.58579C2.21071 4.96086 2 5.46957 2 6V20C2 20.5304 2.21071 21.0391 2.58579 21.4142C2.96086 21.7893 3.46957 22 4 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M18.5 2.5002C18.8978 2.10238 19.4374 1.87891 20 1.87891C20.5626 1.87891 21.1022 2.10238 21.5 2.5002C21.8978 2.89802 22.1213 3.43758 22.1213 4.0002C22.1213 4.56282 21.8978 5.10238 21.5 5.5002L12 15.0002L8 16.0002L9 12.0002L18.5 2.5002Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        trash: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 6H5H21" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 6V4C8 3.46957 8.21071 2.96086 8.58579 2.58579C8.96086 2.21071 9.46957 2 10 2H14C14.5304 2 15.0391 2.21071 15.4142 2.58579C15.7893 2.96086 16 3.46957 16 4V6M19 6V20C19 20.5304 18.7893 21.0391 18.4142 21.4142C18.0391 21.7893 17.5304 22 17 22H7C6.46957 22 5.96086 21.7893 5.58579 21.4142C5.21071 21.0391 5 20.5304 5 20V6H19Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        export: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 12V20C4 20.5304 4.21071 21.0391 4.58579 21.4142C4.96086 21.7893 5.46957 22 6 22H18C18.5304 22 19.0391 21.7893 19.4142 21.4142C19.7893 21.0391 20 20.5304 20 20V12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 3V16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 8L12 4L8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        fire: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2C12 2 14 6 14 9C14 10.5 13.5 12 12.5 13C13.5 12.5 15 12 16 12C17.5 12 19 13 19 15C19 17.5 16.5 20 12 22C7.5 20 5 17.5 5 15C5 13 6.5 12 8 12C9 12 10.5 12.5 11.5 13C10.5 12 10 10.5 10 9C10 6 12 2 12 2Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    };
    
    return `
        <div class="task-card priority-${task.priority} ${isCompleted ? 'completed' : ''} ${isUrgent ? 'urgent' : ''}" 
             data-id="${escapeHtml(task.id)}" role="listitem">
            <div class="task-header">
                <div class="task-title">
                    <div class="task-subject">${escapeHtml(task.subject)}</div>
                    <div class="task-description">${escapeHtml(task.description)}</div>
                </div>
                ${isUrgent ? `<span class="urgent-badge">${icons.fire}Срочно</span>` : ''}
            </div>
            <div class="task-meta">
                <div class="task-deadline ${isUrgent ? 'urgent' : ''}">
                    ${icons.calendar}
                    <span>${escapeHtml(formattedDate)}, ${escapeHtml(formattedTime)}</span>
                    <span class="time-left">(${escapeHtml(timeLeftText)})</span>
                </div>
                <span class="task-priority-badge ${task.priority}">
                    ${icons.clock}
                    ${escapeHtml(priorityLabels[task.priority])}
                </span>
            </div>
            <div class="task-actions">
                <button class="btn-icon complete-btn ${isCompleted ? 'hidden' : ''}" 
                        title="Отметить выполненным" aria-label="Отметить выполненным" type="button">
                    ${icons.check}
                </button>
                <button class="btn-icon edit-btn" title="Редактировать" aria-label="Редактировать" type="button">
                    ${icons.edit}
                </button>
                <button class="btn-icon delete-btn" title="Удалить" aria-label="Удалить" type="button">
                    ${icons.trash}
                </button>
                <button class="btn-icon export-btn" title="Экспорт в календарь" aria-label="Экспорт в календарь" type="button">
                    ${icons.export}
                </button>
            </div>
        </div>
    `;
}

/**
 * Рендеринг тепловой карты
 */
function renderHeatmap() {
    const container = document.getElementById('heatmapContainer');
    const today = new Date();
    
    // Показываем 14 дней (2 недели)
    const daysToShow = 14;
    const days = [];
    
    for (let i = 0; i < daysToShow; i++) {
        const date = new Date(today);
        date.setDate(today.getDate() + i);
        days.push(date);
    }
    
    // Подсчет задач на каждый день
    const stressLevels = days.map(date => {
        const dateStr = formatDateInputValue(date);
        const dayTasks = tasks.filter(t => t.deadlineDate === dateStr && !t.completed);
        
        // Расчет уровня стресса на основе количества и приоритета задач
        let stressScore = 0;
        dayTasks.forEach(task => {
            stressScore += PRIORITY_WEIGHTS[task.priority];
        });
        
        return {
            date,
            dateStr,
            taskCount: dayTasks.length,
            stressScore,
            stressLevel: calculateStressLevel(stressScore)
        };
    });
    
    // Генерация HTML
    container.innerHTML = days.map((day, index) => {
        const stress = stressLevels[index];
        const isToday = day.toDateString() === today.toDateString();
        const dayName = DAYS_RU[day.getDay()];
        const dayNumber = day.getDate();
        
        return `
            <div class="heatmap-day ${stress.stressLevel} ${isToday ? 'today' : ''} ${stress.taskCount === 0 ? 'no-tasks' : ''}"
                 tabindex="0"
                 role="img"
                 aria-label="${dayNumber} ${MONTHS_RU[day.getMonth()]}, задач: ${stress.taskCount}">
                ${stress.taskCount > 0 ? `<span class="task-count-badge">${stress.taskCount}</span>` : ''}
                <span class="day-number">${dayNumber}</span>
                <span class="day-label">${dayName}</span>
            </div>
        `;
    }).join('');
    
}

/**
 * Расчет уровня стресса
 */
function calculateStressLevel(score) {
    if (score === 0) return 'none';
    if (score <= 2) return 'low-stress';
    if (score <= 5) return 'medium-stress';
    if (score <= 10) return 'high-stress';
    return 'critical-stress';
}

/**
 * Получение цвета для уровня стресса
 */
function getStressColor(level) {
    const colors = {
        'none': 'var(--bg-primary)',
        'low-stress': 'var(--stress-low)',
        'medium-stress': 'var(--stress-medium)',
        'high-stress': 'var(--stress-high)',
        'critical-stress': 'var(--stress-critical)'
    };
    return colors[level] || colors['none'];
}

/**
 * Обновление счетчика задач
 */
function updateTaskCount() {
    const count = document.getElementById('taskCount');
    const activeTasks = tasks.filter(t => !t.completed).length;
    const totalTasks = tasks.length;
    
    if (totalTasks === 0) {
        count.textContent = 'Нет задач';
    } else if (activeTasks === totalTasks) {
        count.textContent = `${totalTasks} ${declension(totalTasks, ['задача', 'задачи', 'задач'])}`;
    } else {
        count.textContent = `${activeTasks}/${totalTasks}`;
    }
}

// ============================================
// Сортировка "Паника-метр"
// ============================================

/**
 * Сортировка по формуле: (Время до дедлайна) / (Приоритет)
 * Самые "горящие" задачи оказываются сверху
 */
function sortByPanicMeter() {
    currentSortMode = currentSortMode === 'panic' ? 'deadline' : 'panic';
    renderTasks();
    showToast(
        currentSortMode === 'panic' ? 'Сортировка: Паника-метр' : 'Сортировка: по дедлайну',
        'info'
    );
}

// ============================================
// Экспорт в .ics (iCalendar)
// ============================================

/**
 * Экспорт задачи в формат .ics для Google Calendar / Outlook
 */
function exportToIcs(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) {
        showToast('Задача не найдена', 'error');
        return;
    }
    
    // Форматирование даты для iCalendar (YYYYMMDDTHHMMSS)
    const startDate = parseLocalDateTime(task.deadlineDate, task.deadlineTime);
    if (!startDate) {
        showToast('Не удалось подготовить дату для экспорта', 'error');
        return;
    }

    const endDate = new Date(startDate.getTime() + 60 * 60 * 1000); // +1 час
    
    const uid = `${task.id}@deadlinevisualizer`;
    const dtstamp = formatLocalIcsDate(new Date());
    const dtstart = formatLocalIcsDate(startDate);
    const dtend = formatLocalIcsDate(endDate);
    const safeFilenameSubject = sanitizeString(task.subject)
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/\s+/g, '-')
        .slice(0, 80) || 'task';
    
    // Создание .ics содержимого
    const icsContent = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Deadline Visualizer//RU',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${dtstart}`,
        `DTEND:${dtend}`,
        `SUMMARY:${escapeIcsText(task.subject)}: ${escapeIcsText(task.description)}`,
        `DESCRIPTION:Дедлайн: ${escapeIcsText(task.subject)}\\nЗадача: ${escapeIcsText(task.description)}\\nПриоритет: ${task.priority}`,
        `PRIORITY:${getIcsPriority(task.priority)}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
        'END:VCALENDAR'
    ].join('\r\n');
    
    // Создание и скачивание файла
    downloadFile(icsContent, `deadline-${safeFilenameSubject}.ics`, 'text/calendar');
    
    showToast('Файл .ics скачан', 'success');
}

/**
 * Получение приоритета для iCalendar (1-9, где 1 - высший)
 */
function getIcsPriority(priority) {
    const priorities = {
        high: 1,
        medium: 5,
        low: 9
    };
    return priorities[priority] || 5;
}

/**
 * Экранирование текста для iCalendar
 */
function escapeIcsText(text) {
    return text
        .replace(/\r/g, '')
        .replace(/\\/g, '\\\\')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;')
        .replace(/\n/g, '\\n');
}

/**
 * Скачивание файла
 */
function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// ============================================
// Модальное окно редактирования
// ============================================

/**
 * Открытие модального окна редактирования
 */
function openEditModal(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    
    document.getElementById('editTaskId').value = task.id;
    document.getElementById('editSubject').value = task.subject;
    document.getElementById('editDescription').value = task.description;
    document.getElementById('editDeadlineDate').value = task.deadlineDate;
    document.getElementById('editDeadlineTime').value = task.deadlineTime;
    document.getElementById('editPriority').value = task.priority;
    
    // Очистка ошибок
    clearFormErrors('editForm');
    
    // Установка минимальной даты
    setMinDate();
    
    document.getElementById('editModal').classList.add('visible');
    
    // Фокус на первое поле для доступности
    setTimeout(() => {
        document.getElementById('editSubject').focus();
    }, 100);
}

/**
 * Закрытие модального окна редактирования
 */
function closeEditModal() {
    document.getElementById('editModal').classList.remove('visible');
    document.getElementById('editForm').reset();
    clearFormErrors('editForm');
}

// ============================================
// Переключатель темы
// ============================================

/**
 * Переключение светлой/темной темы
 */
function toggleTheme() {
    const body = document.body;
    body.classList.toggle('dark-theme');
    const isDark = body.classList.contains('dark-theme');
    saveTheme(isDark);
    document.getElementById('themeToggle').setAttribute('aria-pressed', String(isDark));
    
    showToast(isDark ? 'Темная тема включена' : 'Светлая тема включена', 'info');
}

// ============================================
// Режим фокусировки
// ============================================

/**
 * Переключение режима фокусировки
 * Скрывает выполненные задачи и оставляет только срочные (< 24 часов)
 */
function toggleFocusMode() {
    isFocusMode = !isFocusMode;
    document.body.classList.toggle('focus-mode', isFocusMode);
    saveFocusMode();
    document.getElementById('focusToggle').setAttribute('aria-pressed', String(isFocusMode));
    
    showToast(isFocusMode ? 'Режим фокусировки включён' : 'Режим фокусировки выключен', 'info');
}

// ============================================
// Toast уведомления
// ============================================

/**
 * Показ toast уведомления
 */
function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    
    // SVG иконки для уведомлений
    const icons = {
        success: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M22 11.08V12C21.9988 14.1564 21.3005 16.2547 20.0093 17.9818C18.7182 19.709 16.9033 20.9725 14.8354 21.5839C12.7674 22.1953 10.5573 22.1219 8.53447 21.3746C6.51168 20.6273 4.78465 19.2461 3.61096 17.4371C2.43727 15.628 1.87979 13.4881 2.02168 11.3363C2.16356 9.18455 2.99721 7.13631 4.39828 5.49706C5.79935 3.85781 7.69279 2.71537 9.79619 2.24013C11.8996 1.7649 14.1003 1.98232 16.07 2.8592" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M22 4L12 14.01L9 11.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        error: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/><path d="M15 9L9 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M9 9L15 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        info: '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/><path d="M12 16V12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 8H12.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
    };
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.setAttribute('role', 'alert');
    toast.innerHTML = `
        <span class="toast-icon" aria-hidden="true">${icons[type] || icons.info}</span>
        <span class="toast-message">${escapeHtml(message)}</span>
        <button class="toast-close" aria-label="Закрыть уведомление" type="button">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" width="18" height="18">
                <path d="M18 6L6 18M6 6L18 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
        </button>
    `;
    
    container.appendChild(toast);
    
    // Обработчик закрытия
    toast.querySelector('.toast-close').addEventListener('click', () => {
        removeToast(toast);
    });
    
    // Автозакрытие через 4 секунды
    setTimeout(() => {
        removeToast(toast);
    }, 4000);
}

/**
 * Удаление toast уведомления
 */
function removeToast(toast) {
    toast.style.animation = 'toastSlideIn 0.4s ease reverse';
    setTimeout(() => {
        toast.remove();
    }, 400);
}

// ============================================
// Утилиты
// ============================================

/**
 * Форматирование даты
 */
function formatDate(date) {
    const day = date.getDate();
    const month = MONTHS_RU[date.getMonth()];
    const year = date.getFullYear();
    return `${day} ${month} ${year}`;
}

/**
 * Форматирование времени
 */
function formatTime(date) {
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
}

/**
 * Склонение слов по числу
 */
function declension(number, words) {
    const cases = [2, 0, 1, 1, 1, 2];
    return words[(number % 100 > 4 && number % 100 < 20) ? 2 : cases[(number % 10 < 5) ? number % 10 : 5]];
}

// ============================================
// Очистка при выгрузке страницы
// ============================================
window.addEventListener('beforeunload', () => {
    // Сохраняем резервную копию перед закрытием
    createBackup();
    
    // Очищаем интервал
    if (backupInterval) {
        clearInterval(backupInterval);
    }
});

// ============================================
// Конец файла script.js
// ============================================
