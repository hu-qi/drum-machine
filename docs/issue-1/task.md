# Task — Issue #1 可视化鼓机

按 TDD 红/绿拆分，每竖切片先提交失败测试再提交最小实现。

| # | 切片 | 交付物 | 验证 |
|---|------|--------|------|
| 1 | 工程骨架 | `package.json`（ESM + `npm test` = `node --test`） | `npm test` 可执行（0 tests 阶段） |
| 2 | 音序器逻辑 | `tests/sequencer.test.js`（红）→ `src/sequencer.js`（绿） | 0→15→0 循环、toggle 幂等、激活轨集合、越界拒绝 |
| 3 | 调度器 | `tests/scheduler.test.js`（红）→ `src/scheduler.js`（绿） | 按步顺序触发、停后不调度、停止取消已排程发声、非激活步不发声、多圈不漂移 |
| 4 | 音色合成 | `tests/audio.test.js`（红）→ `src/audio.js`（绿） | 三轨分派到不同合成函数 |
| 5 | 页面与交互 | `index.html` / `style.css` / `src/ui.js` | 3×16 网格、点击切换、播放/停止、当前步高亮 |

收尾：自审查（5 轴 + 增量敏感扫描）→ 建 PR（base `main`）→ Issue 评论 → A2A QA。