(() => {
  'use strict';

  const STORAGE_KEYS = {
    TASKS: 'taskflow_tasks_v1',
    PREFS: 'taskflow_prefs_v1',
  };

  const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

  // Application State
  let tasks = [];
  let prefs = {
    filter: 'all',
    sort: 'newest',
    theme: 'light',
  };
  let searchQuery = '';
  let lastDeletedTask = null;
  let toastTimer = null;

  // DOM References
  const el = {
    currentDate: document.getElementById('currentDate'),
    themeToggle: document.getElementById('themeToggle'),
    totalCount: document.getElementById('totalCount'),
    activeCount: document.getElementById('activeCount'),
    completedCount: document.getElementById('completedCount'),
    progressPercent: document.getElementById('progressPercent'),
    progressBar: document.getElementById('progressBar'),
    progressFill: document.getElementById('progressFill'),

    taskForm: document.getElementById('taskForm'),
    taskInput: document.getElementById('taskInput'),
    prioritySelect: document.getElementById('prioritySelect'),
    categorySelect: document.getElementById('categorySelect'),
    dueDateInput: document.getElementById('dueDateInput'),
    formError: document.getElementById('formError'),

    filterTabs: Array.from(document.querySelectorAll('.filter-tab')),
    tabCountAll: document.getElementById('tabCountAll'),
    tabCountActive: document.getElementById('tabCountActive'),
    tabCountCompleted: document.getElementById('tabCountCompleted'),
    searchInput: document.getElementById('searchInput'),
    sortSelect: document.getElementById('sortSelect'),

    taskList: document.getElementById('taskList'),
    emptyState: document.getElementById('emptyState'),
    emptyTitle: document.getElementById('emptyTitle'),
    emptyMessage: document.getElementById('emptyMessage'),

    itemsLeftText: document.getElementById('itemsLeftText'),
    toggleAllBtn: document.getElementById('toggleAllBtn'),
    clearCompletedBtn: document.getElementById('clearCompletedBtn'),

    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toastMessage'),
    toastUndoBtn: document.getElementById('toastUndoBtn'),
  };

  // ---------- Storage Helpers ----------

  function safeReadStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? undefined : JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEYS.TASKS, JSON.stringify(tasks));
    } catch {
      showToast('Could not save tasks to Local Storage.');
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors for UI preferences
    }
  }

  function createId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function getTodayISO() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function seedDefaultTasks() {
    const today = getTodayISO();
    const now = Date.now();
    return [
      {
        id: createId(),
        text: 'Design clean task management interface',
        completed: true,
        priority: 'medium',
        category: 'Study',
        dueDate: today,
        createdAt: now - 3600000 * 3,
      },
      {
        id: createId(),
        text: 'Test adding, editing, and deleting tasks',
        completed: false,
        priority: 'high',
        category: 'Work',
        dueDate: today,
        createdAt: now - 3600000 * 2,
      },
      {
        id: createId(),
        text: 'Refresh the page to verify Local Storage persistence',
        completed: false,
        priority: 'low',
        category: 'Personal',
        dueDate: '',
        createdAt: now - 3600000,
      },
    ];
  }

  function normalizeTask(item) {
    if (!item || typeof item.text !== 'string') return null;
    const priority = ['low', 'medium', 'high'].includes(item.priority) ? item.priority : 'medium';
    const category = typeof item.category === 'string' && item.category.trim() ? item.category.trim() : 'General';
    return {
      id: typeof item.id === 'string' ? item.id : createId(),
      text: item.text.trim(),
      completed: Boolean(item.completed),
      priority,
      category,
      dueDate: typeof item.dueDate === 'string' ? item.dueDate : '',
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    };
  }

  function loadInitialState() {
    const savedTasks = safeReadStorage(STORAGE_KEYS.TASKS);
    if (savedTasks === undefined) {
      tasks = seedDefaultTasks();
      saveTasks();
    } else if (Array.isArray(savedTasks)) {
      tasks = savedTasks.map(normalizeTask).filter(Boolean);
    } else {
      tasks = [];
    }

    const savedPrefs = safeReadStorage(STORAGE_KEYS.PREFS);
    if (savedPrefs && typeof savedPrefs === 'object') {
      if (['all', 'active', 'completed'].includes(savedPrefs.filter)) {
        prefs.filter = savedPrefs.filter;
      }
      if (['newest', 'oldest', 'priority', 'dueDate'].includes(savedPrefs.sort)) {
        prefs.sort = savedPrefs.sort;
      }
      if (['light', 'dark'].includes(savedPrefs.theme)) {
        prefs.theme = savedPrefs.theme;
      }
    }
  }

  // ---------- Date Formatting ----------

  function renderHeaderDate() {
    const formatted = new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date());
    el.currentDate.textContent = formatted;
  }

  function getDueDateInfo(dueDate, isCompleted) {
    if (!dueDate) return null;
    const today = getTodayISO();
    const [y, m, d] = dueDate.split('-').map(Number);
    if (!y || !m || !d) return null;

    const dateObj = new Date(y, m - 1, d);
    const label = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(dateObj);

    if (isCompleted) {
      return { text: `Due ${label}`, status: 'normal' };
    }
    if (dueDate < today) {
      return { text: `Overdue · ${label}`, status: 'overdue' };
    }
    if (dueDate === today) {
      return { text: 'Due Today', status: 'today' };
    }
    return { text: `Due ${label}`, status: 'normal' };
  }

  // ---------- Filtering & Sorting ----------

  function getVisibleTasks() {
    const query = searchQuery.trim().toLowerCase();

    const filtered = tasks.filter((task) => {
      if (prefs.filter === 'active' && task.completed) return false;
      if (prefs.filter === 'completed' && !task.completed) return false;
      if (query) {
        const matchText = task.text.toLowerCase().includes(query);
        const matchCategory = task.category.toLowerCase().includes(query);
        const matchPriority = task.priority.toLowerCase().includes(query);
        if (!matchText && !matchCategory && !matchPriority) return false;
      }
      return true;
    });

    return filtered.sort((a, b) => {
      switch (prefs.sort) {
        case 'oldest':
          return a.createdAt - b.createdAt;
        case 'priority': {
          const diff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
          return diff !== 0 ? diff : b.createdAt - a.createdAt;
        }
        case 'dueDate': {
          if (a.dueDate && b.dueDate) {
            const cmp = a.dueDate.localeCompare(b.dueDate);
            return cmp !== 0 ? cmp : b.createdAt - a.createdAt;
          }
          if (a.dueDate) return -1;
          if (b.dueDate) return 1;
          return b.createdAt - a.createdAt;
        }
        case 'newest':
        default:
          return b.createdAt - a.createdAt;
      }
    });
  }

  // ---------- Rendering ----------

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', prefs.theme);
    const nextLabel = prefs.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    el.themeToggle.setAttribute('aria-label', nextLabel);
    el.themeToggle.setAttribute('title', nextLabel);
  }

  function updateStats() {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.completed).length;
    const active = total - completed;
    const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

    el.totalCount.textContent = String(total);
    el.activeCount.textContent = String(active);
    el.completedCount.textContent = String(completed);
    el.progressPercent.textContent = `${percent}%`;
    el.progressFill.style.width = `${percent}%`;
    el.progressBar.setAttribute('aria-valuenow', String(percent));

    el.tabCountAll.textContent = String(total);
    el.tabCountActive.textContent = String(active);
    el.tabCountCompleted.textContent = String(completed);

    el.itemsLeftText.textContent = `${active} ${active === 1 ? 'task' : 'tasks'} left`;
    el.clearCompletedBtn.disabled = completed === 0;
    el.toggleAllBtn.disabled = total === 0;
    el.toggleAllBtn.textContent = active === 0 && total > 0 ? 'Mark all active' : 'Mark all done';
  }

  function updateControlsUI() {
    el.filterTabs.forEach((tab) => {
      const isActive = tab.dataset.filter === prefs.filter;
      tab.classList.toggle('active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });
    el.sortSelect.value = prefs.sort;
  }

  function createSvgIcon(paths) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    paths.forEach((d) => {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    });
    return svg;
  }

  function buildTaskElement(task) {
    const li = document.createElement('li');
    li.className = `task-item${task.completed ? ' completed' : ''}`;
    li.dataset.id = task.id;

    // Checkbox button
    const checkbox = document.createElement('button');
    checkbox.type = 'button';
    checkbox.className = 'task-checkbox';
    checkbox.setAttribute('aria-label', task.completed ? `Mark "${task.text}" as active` : `Mark "${task.text}" as completed`);
    checkbox.setAttribute('aria-pressed', String(task.completed));
    checkbox.appendChild(createSvgIcon(['M20 6L9 17l-5-5']));

    // Content column
    const content = document.createElement('div');
    content.className = 'task-content';

    const textSpan = document.createElement('span');
    textSpan.className = 'task-text';
    textSpan.textContent = task.text;
    textSpan.title = 'Double-click to edit';
    content.appendChild(textSpan);

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const priorityBadge = document.createElement('span');
    priorityBadge.className = `badge priority-${task.priority}`;
    priorityBadge.textContent = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
    meta.appendChild(priorityBadge);

    const categoryBadge = document.createElement('span');
    categoryBadge.className = 'badge badge-category';
    categoryBadge.textContent = task.category;
    meta.appendChild(categoryBadge);

    const dueInfo = getDueDateInfo(task.dueDate, task.completed);
    if (dueInfo) {
      const dueBadge = document.createElement('span');
      dueBadge.className = `badge badge-due${dueInfo.status !== 'normal' ? ` ${dueInfo.status}` : ''}`;
      dueBadge.textContent = dueInfo.text;
      meta.appendChild(dueBadge);
    }

    content.appendChild(meta);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'task-actions';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'action-btn edit-btn';
    editBtn.setAttribute('aria-label', `Edit "${task.text}"`);
    editBtn.title = 'Edit task';
    editBtn.appendChild(createSvgIcon([
      'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7',
      'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
    ]));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'action-btn delete-btn';
    deleteBtn.setAttribute('aria-label', `Delete "${task.text}"`);
    deleteBtn.title = 'Delete task';
    deleteBtn.appendChild(createSvgIcon([
      'M3 6h18',
      'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
      'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
      'M10 11v6',
      'M14 11v6',
    ]));

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    li.appendChild(checkbox);
    li.appendChild(content);
    li.appendChild(actions);

    return li;
  }

  function updateEmptyState(visibleCount) {
    if (visibleCount > 0) {
      el.emptyState.hidden = true;
      return;
    }

    el.emptyState.hidden = false;
    if (tasks.length === 0) {
      el.emptyTitle.textContent = 'No tasks yet';
      el.emptyMessage.textContent = 'Add your first task above to start organizing your day.';
    } else if (searchQuery.trim()) {
      el.emptyTitle.textContent = 'No matching tasks';
      el.emptyMessage.textContent = `Nothing found for "${searchQuery.trim()}". Try another search term.`;
    } else if (prefs.filter === 'active') {
      el.emptyTitle.textContent = 'All caught up!';
      el.emptyMessage.textContent = 'Every task is completed. Enjoy your progress.';
    } else {
      el.emptyTitle.textContent = 'No completed tasks yet';
      el.emptyMessage.textContent = 'Check off a task to track your accomplishments here.';
    }
  }

  function render() {
    updateStats();
    updateControlsUI();

    const visible = getVisibleTasks();
    const fragment = document.createDocumentFragment();
    visible.forEach((task) => fragment.appendChild(buildTaskElement(task)));

    el.taskList.innerHTML = '';
    el.taskList.appendChild(fragment);
    updateEmptyState(visible.length);
  }

  // ---------- Toast ----------

  function showToast(message, { undoable = false } = {}) {
    clearTimeout(toastTimer);
    el.toastMessage.textContent = message;
    el.toastUndoBtn.hidden = !undoable;
    el.toast.hidden = false;

    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
      lastDeletedTask = null;
    }, undoable ? 5000 : 2600);
  }

  // ---------- Task Actions ----------

  function clearFormError() {
    el.formError.textContent = '';
    el.taskInput.classList.remove('invalid');
  }

  function addTask(event) {
    event.preventDefault();
    const text = el.taskInput.value.trim();

    if (!text) {
      el.formError.textContent = 'Please enter a task description before adding.';
      el.taskInput.classList.remove('invalid');
      // Force reflow so shake animation replays on repeated invalid submits
      void el.taskInput.offsetWidth;
      el.taskInput.classList.add('invalid');
      el.taskInput.focus();
      return;
    }

    clearFormError();

    const newTask = {
      id: createId(),
      text,
      completed: false,
      priority: el.prioritySelect.value,
      category: el.categorySelect.value,
      dueDate: el.dueDateInput.value,
      createdAt: Date.now(),
    };

    tasks.unshift(newTask);
    saveTasks();

    // Reset form
    el.taskInput.value = '';
    el.dueDateInput.value = '';
    el.taskInput.focus();

    // Switch back from "completed" view so the newly created task is immediately visible
    if (prefs.filter === 'completed') {
      prefs.filter = 'all';
      savePrefs();
    }

    render();
    showToast('Task added.');
  }

  function toggleTask(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;

    task.completed = !task.completed;
    saveTasks();
    render();
    showToast(task.completed ? 'Task marked completed.' : 'Task marked active.');
  }

  function deleteTask(id, listItemEl) {
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) return;

    const [removed] = tasks.splice(index, 1);
    lastDeletedTask = { task: removed, index };
    saveTasks();

    const finalize = () => {
      render();
      showToast('Task deleted.', { undoable: true });
    };

    if (listItemEl) {
      listItemEl.classList.add('removing');
      setTimeout(finalize, 180);
    } else {
      finalize();
    }
  }

  function undoDelete() {
    if (!lastDeletedTask) return;
    const { task, index } = lastDeletedTask;
    const insertAt = Math.min(index, tasks.length);
    tasks.splice(insertAt, 0, task);
    lastDeletedTask = null;
    clearTimeout(toastTimer);
    el.toast.hidden = true;
    saveTasks();
    render();
  }

  function startInlineEdit(li, task) {
    if (li.querySelector('.task-edit-input')) return;
    const textEl = li.querySelector('.task-text');
    if (!textEl) return;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'task-edit-input';
    input.value = task.text;
    input.maxLength = 180;
    input.setAttribute('aria-label', 'Edit task text');

    textEl.replaceWith(input);
    input.focus();
    input.select();

    let finished = false;
    const commit = () => {
      if (finished) return;
      finished = true;
      const updated = input.value.trim();
      if (updated && updated !== task.text) {
        task.text = updated;
        saveTasks();
        showToast('Task updated.');
      }
      render();
    };

    const cancel = () => {
      if (finished) return;
      finished = true;
      render();
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    });

    input.addEventListener('blur', commit);
  }

  function clearCompleted() {
    const completedCount = tasks.filter((t) => t.completed).length;
    if (completedCount === 0) return;

    tasks = tasks.filter((t) => !t.completed);
    saveTasks();
    render();
    showToast(`Cleared ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}.`);
  }

  function toggleAllTasks() {
    if (tasks.length === 0) return;
    const allCompleted = tasks.every((t) => t.completed);
    tasks.forEach((t) => {
      t.completed = !allCompleted;
    });
    saveTasks();
    render();
    showToast(allCompleted ? 'All tasks marked active.' : 'All tasks marked completed.');
  }

  // ---------- Event Binding ----------

  function bindEvents() {
    el.taskForm.addEventListener('submit', addTask);
    el.taskInput.addEventListener('input', () => {
      if (el.formError.textContent) clearFormError();
    });

    el.themeToggle.addEventListener('click', () => {
      prefs.theme = prefs.theme === 'dark' ? 'light' : 'dark';
      savePrefs();
      applyTheme();
    });

    el.filterTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextFilter = tab.dataset.filter;
        if (!['all', 'active', 'completed'].includes(nextFilter)) return;
        prefs.filter = nextFilter;
        savePrefs();
        render();
      });
    });

    el.searchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      render();
    });

    el.sortSelect.addEventListener('change', (e) => {
      prefs.sort = e.target.value;
      savePrefs();
      render();
    });

    // Event delegation on task list
    el.taskList.addEventListener('click', (e) => {
      const li = e.target.closest('.task-item');
      if (!li) return;
      const id = li.dataset.id;

      if (e.target.closest('.task-checkbox')) {
        toggleTask(id);
      } else if (e.target.closest('.delete-btn')) {
        deleteTask(id, li);
      } else if (e.target.closest('.edit-btn')) {
        const task = tasks.find((t) => t.id === id);
        if (task) startInlineEdit(li, task);
      }
    });

    el.taskList.addEventListener('dblclick', (e) => {
      const textEl = e.target.closest('.task-text');
      if (!textEl) return;
      const li = textEl.closest('.task-item');
      if (!li) return;
      const task = tasks.find((t) => t.id === li.dataset.id);
      if (task) startInlineEdit(li, task);
    });

    el.clearCompletedBtn.addEventListener('click', clearCompleted);
    el.toggleAllBtn.addEventListener('click', toggleAllTasks);
    el.toastUndoBtn.addEventListener('click', undoDelete);

    // Sync changes across browser tabs
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEYS.TASKS) {
        loadInitialState();
        render();
      }
    });
  }

  // ---------- Initialize ----------

  function init() {
    loadInitialState();
    applyTheme();
    renderHeaderDate();
    bindEvents();
    render();
  }

  init();
})();
