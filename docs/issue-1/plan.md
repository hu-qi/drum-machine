# Plan — Issue #1 可视化鼓机

## 架构

无构建依赖的静态前端（原生 ES Modules + Web Audio API），分层单向依赖：

```
ui.js  →  sequencer.js（状态读写）
       →  scheduler.js（时钟 + 步进推进 + 触发）
scheduler.js → sequencer.js（读取某步激活轨）
             → audio.js（发声，注入的 trigger 函数）
tests  →  sequencer.js / scheduler.js / audio.js 的纯逻辑接口
```

音序器与调度器均不触碰 DOM / AudioContext，测试通过注入假时钟、假 timer、假 trigger 覆盖。

## 接口（测试 seam）

### `src/sequencer.js`
```js
export const TRACKS = ['kick', 'snare', 'hat'];
export const STEPS_PER_PATTERN = 16;
export function createSequencer({ tracks = TRACKS, steps = STEPS_PER_PATTERN } = {})
// → { tracks, steps, currentStep,
//     toggle(track, step) -> boolean (切换后的状态),
//     setActive(track, step, value) -> boolean,
//     isActive(track, step) -> boolean,
//     activeTracksAt(step) -> string[],
//     advance() -> number（返回本轮步号后推进，末尾回到 0）,
//     setCurrentStep(step) -> number,
//     snapshot() -> boolean[][] }
```
越界（未知轨名 / step ∉ [0, steps)）抛 `RangeError`。

### `src/scheduler.js`
```js
export const LOOKAHEAD_MS = 25;
export const SCHEDULE_AHEAD_TIME = 0.1;
export function stepInterval(bpm = 120)             // 60 / bpm / 4
export function createScheduler({
  sequencer, bpm = 120,
  clock = { currentTime },
  schedule = { setInterval, clearInterval } | 注入式定时器,
  trigger = (track, time, step) => {},
  onStep = (step, time) => {},
})
// → { start(), stop(), isRunning(), tick(), getNextStepTime(), stepInterval }
```
- `tick()`：当 `nextStepTime < clock.currentTime + SCHEDULE_AHEAD_TIME` 时循环调度；每次从 `sequencer.advance()` 取步号、对 `activeTracksAt(step)` 逐个 `trigger(track, time, step)`，并回调 `onStep(step, time)` 供 UI 高亮。
- `stop()`：清定时器、置 `running=false`，之后 `tick()` 不产生任何 `trigger`；下次 `start()` 从步 0 重新计时。
- 定时器可注入（默认 `setInterval`/`clearInterval`），测试不依赖真实时间。

### `src/audio.js`
```js
export const VOICES = ['kick', 'snare', 'hat'];
export function createAudioEngine(context)
// → { context, trigger(track, time) }（内部按轨分派到 kick/snare/hat 合成函数）
```
合成函数 `scheduleKick(ctx, time)` / `scheduleSnare(ctx, time)` / `scheduleHiHat(ctx, time)` 只调用 Web Audio 节点参数，测试用假 context 断言分派与参数。

### `src/ui.js`
```js
export function mountDrumMachine(root, { sequencer, engine, schedulerFactory })
```
渲染 3×16 按钮网格、播放/停止按钮、步号指示；`onStep` → 移除旧 `.current`、给当前步列加 `.current`。

## 关键决策

| 决策 | 选择 | 理由 |
|------|------|------|
| 调度 | lookahead（25ms 轮询 / 0.1s 提前） | 主线程抖动不引起节奏漂移 |
| 步进源 | `scheduler` 用 `sequencer.advance()` 取步号 | 步进循环逻辑只在 sequencer 一处，可单测 |
| 定时器/时钟 | 构造参数注入 | 测试确定性、无真实等待 |
| 音色 | 合成（oscillator + noise buffer + 包络） | 零外部资源，仓库自包含 |
| 实时编辑 | 每步调度时现读 sequencer 状态 | 播放中改动在下一调度点即生效（≤0.1s） |

## 交付形态

分支 `feat/issue-1` → PR（base `main`）；提交按 TDD 红/绿拆分。