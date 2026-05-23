/* ============================================================
   app.js — Todo + 메모 앱 (Supabase 연동)
   ============================================================
   01. 상수 & 전역 상태
   02. Supabase 클라이언트 & 데이터 로드
   03. validateInput
   04. addTodo / editTodo / deleteTodo
   05. toggleComplete / togglePriority
   06. updateMemo
   07. clearCompleted / clearAll
   08. searchTodos
   09. renderTodos / createTodoElement
   10. updateProgress
   11. refreshView
   12. renderFooterStats
   13. launchConfetti
   14. showModal / closeModal
   15. showToast / shakeInput
   16. detectCategory
   17. 이벤트 바인딩
   18. init
   ============================================================ */


/* ────────────────────────────────────────────────────────────
   01. 상수 & 전역 상태
   ──────────────────────────────────────────────────────────── */

const PRIORITY_RANK  = { '중요': 0, '보통': 1, '낮음': 2 };
const PRIORITY_CYCLE = { '중요': '보통', '보통': '낮음', '낮음': '중요' };
const PRIORITY_LABEL = { '중요': '🔴 중요', '보통': '🟡 보통', '낮음': '🔵 낮음' };

const CATEGORY_KEYWORDS = {
  '업무': [
    '회의', '보고서', '기획', '발표', '문서', '미팅', '프로젝트',
    '이메일', '메일', '계약', '업무', '출장', '면접', '결재', '슬랙',
    'meeting', 'report', 'email', 'work', 'project', 'deadline', 'slack',
  ],
  '개인': [
    '운동', '헬스', '산책', '청소', '쇼핑', '약속', '여행',
    '병원', '요리', '영화', '독서', '취미', '게임', '친구', '가족', '마트',
    'workout', 'gym', 'shopping', 'travel', 'movie', 'hobby', 'friend',
  ],
  '공부': [
    '공부', '강의', '책', '과제', '시험', '코딩', '학습',
    '알고리즘', '프로그래밍', '자격증', '튜토리얼', '복습', '인강',
    'study', 'learn', 'coding', 'algorithm', 'programming', 'exam', 'course',
  ],
};

const state = {
  todos:     [],
  filter:    '전체',
  priFilter: '전체',
  query:     '',
};

let autoDetect   = true;
let modalResolve = null;
let wasComplete  = false;

let _nextId = Date.now();
function nextId() { return _nextId++; }

function debounce(fn, delay) {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), delay); };
}

const dom = {
  todoInput:    document.getElementById('todo-input'),
  todoCategory: document.getElementById('todo-category'),
  todoList:     document.getElementById('todo-list'),
  progressBar:  document.getElementById('progress-bar'),
  progressPct:  document.getElementById('progress-pct'),
  progressText: document.getElementById('progress-text'),
  itemCount:    document.getElementById('item-count'),
  congrats:     document.getElementById('congrats'),
  footerStats:  document.getElementById('footer-stats'),
  charCount:    document.getElementById('char-count'),
  categoryHint: document.getElementById('category-hint'),
  searchInput:  document.getElementById('search-input'),
  searchClear:  document.getElementById('search-clear'),
  modalOverlay: document.getElementById('modal-overlay'),
  modalMessage: document.getElementById('modal-message'),
  modalConfirm: document.getElementById('modal-confirm'),
  todoForm:     document.getElementById('todo-form'),
};


/* ────────────────────────────────────────────────────────────
   02. Supabase 클라이언트 & 데이터 로드
   ──────────────────────────────────────────────────────────── */

const SUPABASE_URL = 'https://hwpydqrhguqrvuspvkhf.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh3cHlkcXJoZ3VxcnZ1c3B2a2hmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1MDE2NTMsImV4cCI6MjA5NTA3NzY1M30.bnrIuOG_IfYwwM4Ahfh4xrhFviRAMXTnXDC--ufmnX0';
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

async function loadTodos() {
  try {
    const { data, error } = await db
      .from('todo')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []).map(row => ({
      id:        row.id,
      text:      row.text,
      category:  row.category,
      priority:  row.priority,
      completed: row.completed,
      memo:      row.memo || '',
      createdAt: row.created_at,
    }));
  } catch (err) {
    console.error('데이터 로드 실패:', err);
    showToast('데이터를 불러오지 못했습니다.', 'error');
    return [];
  }
}


/* ────────────────────────────────────────────────────────────
   03. 입력 검증
   ──────────────────────────────────────────────────────────── */

function validateInput(text, category) {
  const t = text.trim();
  if (t === '')               return '할 일을 입력해주세요.';
  if (t.length < 2)           return '2자 이상 입력해주세요.';
  if (t.length > 100)         return '100자 이하로 입력해주세요.';
  if (!/[가-힣a-zA-Z0-9]/.test(t))       return '한글, 영문, 숫자를 최소 1자 이상 포함해야 합니다.';
  if (/([!?@#$%^&*~`|\\/<>]{3,})/.test(t)) return '특수문자를 3회 이상 연속 입력할 수 없습니다.';

  const isDup = state.todos.some(
    (td) => td.text.toLowerCase() === t.toLowerCase() && td.category === category
  );
  if (isDup) {
    alert('이미 등록된 할 일입니다.');
    return '이미 등록된 할 일입니다.';
  }
  return null;
}


/* ────────────────────────────────────────────────────────────
   04. Todo CRUD  (낙관적 업데이트 + 백그라운드 DB 동기화)
   ──────────────────────────────────────────────────────────── */

function addTodo(text, category, priority = '보통') {
  if (validateInput(text, category)) return false;

  const todo = {
    id:        nextId(),
    text:      text.trim(),
    category,
    priority,
    completed: false,
    memo:      '',
    createdAt: new Date().toISOString(),
  };

  state.todos.push(todo);

  db.from('todo').insert({
    id:         todo.id,
    text:       todo.text,
    category:   todo.category,
    priority:   todo.priority,
    completed:  todo.completed,
    memo:       todo.memo,
    created_at: todo.createdAt,
  }).then(({ error }) => {
    if (error) {
      state.todos = state.todos.filter(t => t.id !== todo.id);
      showToast('추가에 실패했습니다.', 'error');
      refreshView();
    }
  });

  return true;
}

function editTodo(id, newText, category, priority) {
  const todo = state.todos.find((t) => t.id === id);
  if (!todo) return false;

  const trimmed = newText.trim();
  if (trimmed.length < 2) return false;

  const prev = { text: todo.text, category: todo.category, priority: todo.priority };
  todo.text     = trimmed;
  todo.category = category;
  todo.priority = priority;

  db.from('todo').update({ text: trimmed, category, priority }).eq('id', id).then(({ error }) => {
    if (error) {
      Object.assign(todo, prev);
      showToast('수정에 실패했습니다.', 'error');
      refreshView();
    }
  });

  return true;
}

function deleteTodo(id) {
  const prev  = [...state.todos];
  state.todos = state.todos.filter((t) => t.id !== id);

  db.from('todo').delete().eq('id', id).then(({ error }) => {
    if (error) {
      state.todos = prev;
      showToast('삭제에 실패했습니다.', 'error');
      refreshView();
    }
  });
}

function toggleComplete(id) {
  const todo = state.todos.find((t) => t.id === id);
  if (!todo) return;
  todo.completed = !todo.completed;

  db.from('todo').update({ completed: todo.completed }).eq('id', id).then(({ error }) => {
    if (error) {
      todo.completed = !todo.completed;
      showToast('업데이트에 실패했습니다.', 'error');
      refreshView();
    }
  });
}

function togglePriority(id) {
  const todo = state.todos.find((t) => t.id === id);
  if (!todo) return;
  const prev    = todo.priority;
  todo.priority = PRIORITY_CYCLE[todo.priority] || '보통';

  db.from('todo').update({ priority: todo.priority }).eq('id', id).then(({ error }) => {
    if (error) {
      todo.priority = prev;
      showToast('업데이트에 실패했습니다.', 'error');
      refreshView();
    }
  });
}


/* ────────────────────────────────────────────────────────────
   05. 메모
   ──────────────────────────────────────────────────────────── */

function updateMemo(id, memo) {
  const todo = state.todos.find((t) => t.id === id);
  if (!todo) return;
  const prev = todo.memo;
  todo.memo  = memo;

  db.from('todo').update({ memo }).eq('id', id).then(({ error }) => {
    if (error) {
      todo.memo = prev;
      showToast('메모 저장에 실패했습니다.', 'error');
    }
  });
}


/* ────────────────────────────────────────────────────────────
   06. 일괄 삭제
   ──────────────────────────────────────────────────────────── */

function clearCompleted() {
  const prev  = [...state.todos];
  state.todos = state.todos.filter((t) => !t.completed);

  db.from('todo').delete().eq('completed', true).then(({ error }) => {
    if (error) {
      state.todos = prev;
      showToast('삭제에 실패했습니다.', 'error');
      refreshView();
    }
  });
}

function clearAll() {
  const prev = [...state.todos];
  const ids  = prev.map(t => t.id);
  state.todos = [];
  wasComplete = false;

  if (ids.length === 0) return;
  db.from('todo').delete().in('id', ids).then(({ error }) => {
    if (error) {
      state.todos = prev;
      showToast('삭제에 실패했습니다.', 'error');
      refreshView();
    }
  });
}


/* ────────────────────────────────────────────────────────────
   07. 검색 & 정렬
   ──────────────────────────────────────────────────────────── */

function searchTodos() {
  const { todos, filter, priFilter, query } = state;
  const q = (query || '').trim().toLowerCase();

  const result = todos.filter((t) =>
    (filter    === '전체' || t.category === filter) &&
    (priFilter === '전체' || t.priority === priFilter) &&
    (!q || t.text.toLowerCase().includes(q) || (t.memo || '').toLowerCase().includes(q))
  );

  result.sort((a, b) => {
    if (a.completed !== b.completed) return a.completed - b.completed;
    const pa = PRIORITY_RANK[a.priority] ?? 1;
    const pb = PRIORITY_RANK[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  return result;
}


/* ────────────────────────────────────────────────────────────
   08. 렌더링
   ──────────────────────────────────────────────────────────── */

function renderTodos() {
  const list  = dom.todoList;
  const todos = searchTodos();

  list.innerHTML = '';

  if (todos.length === 0) {
    list.appendChild(buildEmptyState());
    return;
  }

  const frag = document.createDocumentFragment();
  todos.forEach((todo) => frag.appendChild(createTodoElement(todo)));
  list.appendChild(frag);
}

function buildEmptyState() {
  const li = document.createElement('li');
  li.className = 'empty-state';

  let icon, title, desc;

  if (state.query) {
    icon  = '🔍';
    title = '검색 결과가 없습니다';
    desc  = `"${state.query}"와 일치하는 항목이 없어요.`;
  } else if (state.priFilter !== '전체') {
    icon  = '📋';
    title = `[${state.priFilter}] 우선순위 항목이 없습니다`;
    desc  = '다른 우선순위 필터를 선택해보세요.';
  } else if (state.filter !== '전체') {
    icon  = '📭';
    title = `${state.filter} 카테고리가 비어있습니다`;
    desc  = '이 카테고리에 새 할 일을 추가해보세요!';
  } else {
    icon  = '🌟';
    title = '할 일이 없습니다';
    desc  = '위에서 새 할 일을 추가해보세요!';
  }

  const iconEl  = document.createElement('span');
  iconEl.className   = 'empty-icon';
  iconEl.textContent = icon;

  const titleEl = document.createElement('span');
  titleEl.className   = 'empty-title';
  titleEl.textContent = title;

  const descEl  = document.createElement('span');
  descEl.className   = 'empty-desc';
  descEl.textContent = desc;

  li.append(iconEl, titleEl, descEl);
  return li;
}

function createTodoElement(todo) {
  const li = document.createElement('li');
  const classes = ['todo-item', `pri-${todo.priority}`];
  if (todo.completed) classes.push('is-completed');
  li.className  = classes.join(' ');
  li.dataset.id = todo.id;

  /* ── 메인 행 ── */
  const mainRow     = document.createElement('div');
  mainRow.className = 'todo-main';

  const checkbox   = document.createElement('input');
  checkbox.type    = 'checkbox';
  checkbox.checked = todo.completed;
  checkbox.title   = '완료 토글';
  checkbox.addEventListener('change', () => { toggleComplete(todo.id); refreshView(); });

  const priBtn       = document.createElement('button');
  priBtn.className   = `btn-priority pri-${todo.priority}`;
  priBtn.textContent = PRIORITY_LABEL[todo.priority];
  priBtn.title       = '클릭하여 우선순위 변경';
  priBtn.addEventListener('click', () => { togglePriority(todo.id); refreshView(); });

  const badge       = document.createElement('span');
  badge.className   = `category-badge badge-${todo.category}`;
  badge.textContent = todo.category;

  const titleSpan       = document.createElement('span');
  titleSpan.className   = 'todo-title';
  titleSpan.textContent = todo.text;

  const btnGroup     = document.createElement('div');
  btnGroup.className = 'btn-group';

  const memoBtn       = document.createElement('button');
  memoBtn.className   = 'btn-memo' + (todo.memo ? ' has-memo' : '');
  memoBtn.textContent = '📝';
  memoBtn.title       = todo.memo ? '메모 보기/편집' : '메모 추가';

  const editBtn       = document.createElement('button');
  editBtn.className   = 'btn-edit';
  editBtn.textContent = '✏️';
  editBtn.title       = '수정';

  const deleteBtn       = document.createElement('button');
  deleteBtn.className   = 'btn-delete';
  deleteBtn.textContent = '🗑';
  deleteBtn.title       = '삭제';

  btnGroup.append(memoBtn, editBtn, deleteBtn);
  mainRow.append(checkbox, priBtn, badge, titleSpan, btnGroup);

  /* ── 메모 영역 ── */
  const memoArea     = document.createElement('div');
  memoArea.className = 'memo-area';

  const memoTA       = document.createElement('textarea');
  memoTA.className   = 'memo-textarea';
  memoTA.placeholder = '이 할 일에 대한 메모를 입력하세요...';
  memoTA.value       = todo.memo || '';

  const memoSaveBtn       = document.createElement('button');
  memoSaveBtn.className   = 'btn-memo-save';
  memoSaveBtn.textContent = '메모 저장';

  memoSaveBtn.addEventListener('click', () => {
    const newMemo = memoTA.value.trim();
    updateMemo(todo.id, newMemo);
    memoBtn.className = 'btn-memo' + (newMemo ? ' has-memo' : '');
    memoBtn.title     = newMemo ? '메모 보기/편집' : '메모 추가';
    showToast('메모가 저장되었습니다.');
  });

  memoArea.append(memoTA, memoSaveBtn);

  memoBtn.addEventListener('click', () => {
    const isOpen = memoArea.classList.toggle('is-open');
    if (isOpen) memoTA.focus();
  });

  /* ── 인라인 편집 ── */
  editBtn.addEventListener('click', () => {
    mainRow.style.display = 'none';

    const editRow     = document.createElement('div');
    editRow.className = 'todo-main edit-row';

    const editInput     = document.createElement('input');
    editInput.type      = 'text';
    editInput.className = 'edit-input';
    editInput.value     = todo.text;
    editInput.maxLength = 100;

    const editCat     = document.createElement('select');
    editCat.className = 'edit-select';
    ['업무', '개인', '공부', '기타'].forEach((cat) => {
      const opt = document.createElement('option');
      opt.value = cat; opt.textContent = cat;
      if (cat === todo.category) opt.selected = true;
      editCat.appendChild(opt);
    });

    const editPri     = document.createElement('select');
    editPri.className = 'edit-select';
    ['중요', '보통', '낮음'].forEach((pri) => {
      const opt = document.createElement('option');
      opt.value = pri; opt.textContent = PRIORITY_LABEL[pri];
      if (pri === todo.priority) opt.selected = true;
      editPri.appendChild(opt);
    });

    const saveBtn       = document.createElement('button');
    saveBtn.className   = 'btn-edit-save';
    saveBtn.textContent = '✓';

    const cancelBtn       = document.createElement('button');
    cancelBtn.className   = 'btn-edit-cancel';
    cancelBtn.textContent = '✕';

    editRow.append(editInput, editCat, editPri, saveBtn, cancelBtn);
    li.insertBefore(editRow, memoArea);
    editInput.focus();
    editInput.select();

    function doSave() {
      if (!editTodo(todo.id, editInput.value, editCat.value, editPri.value)) {
        showToast('2자 이상 입력해주세요.', 'warn');
        editInput.focus();
        return;
      }
      showToast('수정되었습니다.', 'info');
      refreshView();
    }

    function doCancel() { editRow.remove(); mainRow.style.display = ''; }

    saveBtn.addEventListener('click', doSave);
    cancelBtn.addEventListener('click', doCancel);
    editInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  doSave();
      if (e.key === 'Escape') doCancel();
    });
  });

  /* ── 삭제 ── */
  deleteBtn.addEventListener('click', async () => {
    const ok = await showModal(`정말 삭제하시겠습니까?\n\n"${todo.text}"`);
    if (!ok) return;
    deleteTodo(todo.id);
    showToast('삭제되었습니다.', 'error');
    refreshView();
  });

  li.append(mainRow, memoArea);
  return li;
}


/* ────────────────────────────────────────────────────────────
   09. 진행률 업데이트
   ──────────────────────────────────────────────────────────── */

function updateProgress() {
  const total = state.todos.length;

  let completedCount = 0;
  for (const t of state.todos) if (t.completed) completedCount++;

  const pct = total === 0 ? 0 : Math.round((completedCount / total) * 100);

  dom.progressPct.textContent  = `${pct}%`;
  dom.progressText.textContent = `${completedCount} / ${total} 완료`;
  dom.progressBar.style.width  = `${pct}%`;
  dom.itemCount.textContent    = `${total - completedCount}개 남음`;

  const isComplete = pct === 100 && total > 0;
  dom.congrats.classList.toggle('is-show', isComplete);

  if (isComplete && !wasComplete) {
    launchConfetti();
    wasComplete = true;
  } else if (!isComplete) {
    wasComplete = false;
  }
}


/* ────────────────────────────────────────────────────────────
   10. refreshView — 단일 렌더링 진입점
   ──────────────────────────────────────────────────────────── */

function refreshView() {
  renderTodos();
  updateProgress();
  renderFooterStats();
}


/* ────────────────────────────────────────────────────────────
   11. 우선순위별 통계 (푸터)
   ──────────────────────────────────────────────────────────── */

function renderFooterStats() {
  const stats = dom.footerStats;
  stats.innerHTML = '';

  const counts = { '중요': 0, '보통': 0, '낮음': 0 };
  for (const t of state.todos) {
    if (!t.completed && counts[t.priority] !== undefined) counts[t.priority]++;
  }

  const chipMap = [
    { key: '중요', cls: 'chip-high', icon: '🔴' },
    { key: '보통', cls: 'chip-mid',  icon: '🟡' },
    { key: '낮음', cls: 'chip-low',  icon: '🔵' },
  ];

  const frag = document.createDocumentFragment();
  chipMap.forEach(({ key, cls, icon }) => {
    if (counts[key] === 0) return;
    const chip = document.createElement('span');
    chip.className   = `stat-chip ${cls}`;
    chip.textContent = `${icon} ${key} ${counts[key]}`;
    frag.appendChild(chip);
  });
  stats.appendChild(frag);
}


/* ────────────────────────────────────────────────────────────
   12. Confetti — 100% 달성 폭죽 효과
   ──────────────────────────────────────────────────────────── */

function launchConfetti() {
  const COLORS = [
    '#2563EB', '#F59E0B', '#16A34A', '#EC4899',
    '#7C3AED', '#EF4444', '#06B6D4', '#84CC16', '#F97316',
  ];

  for (let i = 0; i < 72; i++) {
    setTimeout(() => {
      const el     = document.createElement('div');
      el.className = 'confetti-piece';

      const isCircle = Math.random() > 0.45;
      const size     = Math.random() * 10 + 6;
      const duration = (Math.random() * 2 + 2).toFixed(2);
      const delay    = (Math.random() * 0.4).toFixed(2);
      const left     = (Math.random() * 100).toFixed(1);
      const color    = COLORS[Math.floor(Math.random() * COLORS.length)];

      el.style.cssText = [
        `left:${left}vw`,
        `width:${size}px`,
        `height:${isCircle ? size : size * 0.4}px`,
        `background:${color}`,
        `border-radius:${isCircle ? '50%' : '2px'}`,
        `animation-duration:${duration}s`,
        `animation-delay:${delay}s`,
        `transform:rotate(${Math.random() * 360}deg)`,
      ].join(';');

      document.body.appendChild(el);
      el.addEventListener('animationend', () => el.remove());
    }, i * 22);
  }
}


/* ────────────────────────────────────────────────────────────
   13. 커스텀 모달
   ──────────────────────────────────────────────────────────── */

function showModal(message, confirmLabel = '삭제') {
  return new Promise((resolve) => {
    modalResolve = resolve;
    dom.modalMessage.textContent = message;
    dom.modalConfirm.textContent = confirmLabel;
    dom.modalOverlay.classList.add('is-show');
  });
}

function closeModal(result) {
  dom.modalOverlay.classList.remove('is-show');
  if (modalResolve) { modalResolve(result); modalResolve = null; }
}


/* ────────────────────────────────────────────────────────────
   14. 토스트 / 쉐이크
   ──────────────────────────────────────────────────────────── */

function showToast(message, type = 'success') {
  const toast       = document.createElement('div');
  toast.className   = `toast toast-${type}`;
  toast.textContent = message;
  document.getElementById('toast-container').appendChild(toast);
  setTimeout(() => toast.remove(), 2000);
}

function shakeInput() {
  const input = document.getElementById('todo-input');
  input.classList.remove('is-shake');
  void input.offsetWidth;
  input.classList.add('is-shake');
  input.addEventListener('animationend', () => input.classList.remove('is-shake'), { once: true });
  input.focus();
}


/* ────────────────────────────────────────────────────────────
   15. 카테고리 자동 감지
   ──────────────────────────────────────────────────────────── */

function detectCategory(text) {
  const lower = text.toLowerCase();
  for (const [cat, kws] of Object.entries(CATEGORY_KEYWORDS)) {
    if (kws.some((kw) => lower.includes(kw))) return cat;
  }
  return null;
}


/* ────────────────────────────────────────────────────────────
   16. 이벤트 바인딩
   ──────────────────────────────────────────────────────────── */

document.getElementById('todo-input').addEventListener('input', () => {
  const input  = document.getElementById('todo-input');
  const text   = input.value;
  const len    = text.trim().length;
  const charEl = document.getElementById('char-count');
  const hint   = document.getElementById('category-hint');

  charEl.textContent = `${len} / 100`;
  charEl.classList.toggle('is-warn',  len >= 80 && len < 95);
  charEl.classList.toggle('is-limit', len >= 95);

  if (!autoDetect) return;
  const detected = detectCategory(text);
  const select   = document.getElementById('todo-category');
  if (detected) {
    select.value     = detected;
    hint.textContent = `✨ "${detected}" 카테고리로 자동 분류됨`;
    hint.classList.add('is-visible');
  } else {
    hint.classList.remove('is-visible');
  }
});

document.getElementById('todo-category').addEventListener('change', () => {
  autoDetect = false;
  document.getElementById('category-hint').classList.remove('is-visible');
});

document.getElementById('todo-input').addEventListener('focus', () => { autoDetect = true; });

document.getElementById('todo-form').addEventListener('submit', (e) => {
  e.preventDefault();

  const input    = document.getElementById('todo-input');
  const category = document.getElementById('todo-category').value;
  const priority = document.getElementById('todo-priority').value;

  const error = validateInput(input.value, category);
  if (error) {
    shakeInput();
    if (error !== '이미 등록된 할 일입니다.') showToast(error, 'warn');
    return;
  }

  addTodo(input.value, category, priority);

  input.value = '';
  document.getElementById('char-count').textContent = '0 / 100';
  document.getElementById('char-count').classList.remove('is-warn', 'is-limit');
  document.getElementById('category-hint').classList.remove('is-visible');
  autoDetect = true;
  input.focus();

  showToast('할 일이 추가되었습니다!');
  refreshView();
});

document.getElementById('search-input').addEventListener('input', (e) => {
  state.query  = e.target.value;
  const hasTxt = state.query.length > 0;
  document.getElementById('search-clear').classList.toggle('is-visible', hasTxt);
  refreshView();
});

document.getElementById('search-clear').addEventListener('click', () => {
  const si    = document.getElementById('search-input');
  si.value    = '';
  state.query = '';
  document.getElementById('search-clear').classList.remove('is-visible');
  si.focus();
  refreshView();
});

document.getElementById('filters').addEventListener('click', (e) => {
  if (!e.target.matches('button[data-filter]')) return;
  document.querySelectorAll('#filters button[data-filter]').forEach((b) => b.classList.remove('is-active'));
  e.target.classList.add('is-active');
  state.filter = e.target.dataset.filter;
  refreshView();
});

document.getElementById('priority-filter').addEventListener('click', (e) => {
  if (!e.target.matches('button[data-pri]')) return;
  document.querySelectorAll('#priority-filter button[data-pri]').forEach((b) => b.classList.remove('is-active'));
  e.target.classList.add('is-active');
  state.priFilter = e.target.dataset.pri;
  refreshView();
});

document.getElementById('btn-clear-completed').addEventListener('click', async () => {
  if (!state.todos.some((t) => t.completed)) {
    showToast('완료된 항목이 없습니다.', 'warn');
    return;
  }
  const ok = await showModal('정말 삭제하시겠습니까?\n\n완료된 항목을 모두 삭제합니다.');
  if (!ok) return;
  clearCompleted();
  showToast('완료 항목을 삭제했습니다.', 'error');
  refreshView();
});

document.getElementById('btn-clear-all').addEventListener('click', async () => {
  if (state.todos.length === 0) { showToast('삭제할 항목이 없습니다.', 'warn'); return; }
  const ok = await showModal('정말 삭제하시겠습니까?\n\n모든 할 일이 영구 삭제됩니다.', '전체 삭제');
  if (!ok) return;
  clearAll();
  showToast('전체 삭제되었습니다.', 'error');
  refreshView();
});

document.getElementById('modal-confirm').addEventListener('click', () => closeModal(true));
document.getElementById('modal-cancel').addEventListener('click',  () => closeModal(false));
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-overlay')) closeModal(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.getElementById('modal-overlay').classList.contains('is-show')) {
    closeModal(false);
  }
});


/* ────────────────────────────────────────────────────────────
   17. 초기화
   ──────────────────────────────────────────────────────────── */

(async function init() {
  state.todos = await loadTodos();

  if (state.todos.length === 0) {
    let t = Date.now();
    const samples = [
      { id: t++, text: 'PRD 문서 검토',   category: '업무', priority: '중요', completed: false, memo: '', createdAt: new Date(t).toISOString() },
      { id: t++, text: '운동 30분',       category: '개인', priority: '보통', completed: false, memo: '', createdAt: new Date(t).toISOString() },
      { id: t++, text: 'JavaScript 공부', category: '공부', priority: '보통', completed: false, memo: '', createdAt: new Date(t).toISOString() },
      { id: t++, text: '독서 20분',       category: '개인', priority: '낮음', completed: false, memo: '', createdAt: new Date(t).toISOString() },
    ];

    state.todos = samples;

    const { error } = await db.from('todo').insert(
      samples.map(s => ({
        id:         s.id,
        text:       s.text,
        category:   s.category,
        priority:   s.priority,
        completed:  s.completed,
        memo:       s.memo,
        created_at: s.createdAt,
      }))
    );
    if (error) console.error('샘플 데이터 삽입 실패:', error);
  }

  refreshView();
})();
