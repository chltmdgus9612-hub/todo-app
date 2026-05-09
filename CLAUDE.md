# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the App

No build step required. Open `index.html` directly in a browser:

```
# Windows
start index.html
```

No dependencies, package managers, or bundlers.

## Architecture

The entire app lives in a single file: `index.html` — styles in `<style>`, markup in `<body>`, logic in `<script>`.

**Script section order:** 상태 & 상수 → 데이터(localStorage + 액션) → 렌더링 → 이벤트 → 초기화

**State** — two module-level variables:
- `tasks` — `{ id: number, text: string, category: '업무'|'개인'|'공부', completed: boolean, createdAt: string }[]`
- `currentFilter` — `'전체' | '업무' | '개인' | '공부'`

**Rendering rule — always call `refreshView()`, never call `renderTasks` or `updateProgress` directly:**
```
refreshView()
  ├── renderTasks(currentFilter)  — clears #todo-list, appends DOM nodes via renderTaskItem()
  └── updateProgress()            — updates progress bar width, #progress-text, #item-count, #congrats
```
Action functions only mutate state and call `saveTasks()`. All rendering goes through `refreshView()`.

**Persistence** — `localStorage` key `'todo_tasks'`. `loadTasks()` runs once at startup. If the result is an empty array (first run), `SAMPLE_TASKS` (3 items) are inserted automatically.

**Card rendering** — `renderTaskItem(task)` creates DOM elements and binds per-card event listeners directly (no event delegation). Edit uses `prompt()`, delete uses `confirm()`.

**Completed items sort** — `renderTasks` sorts filtered tasks with `.sort((a, b) => a.completed - b.completed)` so incomplete items always appear first.

**Empty input guard** — `addTask` returns `false` on blank/whitespace input. The submit handler triggers a CSS `shake` animation on `#todo-input` and aborts without adding a task.

## Data Model Functions

| Function | Description |
|---|---|
| `loadTasks()` | Read from localStorage, fallback to `[]` |
| `saveTasks()` | Serialize `tasks` to localStorage |
| `addTask(text, category)` | Push new task, save. Returns `false` if text is blank |
| `updateTask(id, newText, category)` | Mutate text + category in-place, save |
| `deleteTask(id)` | Filter out by id, save |
| `toggleComplete(id)` | Flip `completed`, save |
| `clearCompleted()` | Remove all completed tasks, save |

## Rendering Functions

| Function | Description |
|---|---|
| `refreshView()` | Single entry point — calls `renderTasks` + `updateProgress` |
| `renderTasks(filter)` | Filters + sorts tasks, builds list via `renderTaskItem()`, shows empty message if none |
| `renderTaskItem(task)` | Creates `<li>` with checkbox / badge / text / edit+delete buttons; binds events |
| `updateProgress()` | Updates `#progress-bar` width %, `#progress-text`, `#item-count`, `#congrats` visibility |

## Key Selectors

| Selector | Role |
|---|---|
| `#progress-bar` | `width` set to completion % |
| `#progress-text` | `X / Y 완료` |
| `#congrats` | Celebration banner; `.show` class toggles visibility when `pct === 100 && total > 0` |
| `#todo-form` | Submit → `addTask` |
| `#todo-input` | Text input; `.shake` class triggers error animation on blank submit |
| `#todo-category` | Category `<select>` |
| `#filters button[data-filter]` | Values: `'전체' | '업무' | '개인' | '공부'` |
| `#todo-list` | Dynamic list container |
| `.todo-item[data-id]` | Per-card `<li>`; `data-id` is numeric task id |
| `#item-count` | Remaining incomplete task count |
| `#clear-completed` | Bulk-delete completed tasks (guarded by `confirm()`) |

## CSS Notes

| Purpose | Value |
|---|---|
| Main (header, active buttons) | `#2563EB` |
| Completed left border | `#16A34A` |
| Delete hover / error | `#DC2626` |
| 업무 badge | `#1D4ED8` on `#DBEAFE` |
| 개인 badge | `#7C3AED` on `#EDE9FE` |
| 공부 badge | `#C2410C` on `#FED7AA` |

Shake animation is defined as `@keyframes shake` and applied via the `.shake` class on `#todo-input`. The class is removed on `animationend` using a `{ once: true }` listener.
