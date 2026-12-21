# drum-machine

使用 Grape 实现的可视化 Web 鼓机：3 轨（Kick / Snare / Hi-Hat）× 16 步音序器，默认 120 BPM 并随曲目 BPM 动态切换，内置曲库与自定义曲目管理，16 步一圈连续循环，播放中可实时编辑（未排入 lookahead 窗口的步立即生效，已排入的步下一圈生效），支持播放中原地切换曲目（不重置步进、节拍连续），当前步高亮，停止即静音。

## 运行

纯静态前端（原生 ES Modules + Web Audio API），无需构建、无第三方依赖：

```bash
# 任选一个静态服务器（ES Module 需通过 http 访问，不能直接用 file:// 打开）
python3 -m http.server 8080
# 或 npx serve .
```

浏览器打开 `http://localhost:8080/`，点击「播放」开始循环（浏览器要求用户手势后才允许发声）。

## 测试

```bash
npm test        # 等价于 node --test，使用 Node 内置测试运行器
```

覆盖：步进 0→15→0 循环、toggle 幂等、每步激活轨集合、调度按步顺序触发、停止后不调度且取消已排入时间轴的发声、非激活步不发声、三轨音色分派、页面结构与样式约定。

## 结构

| 文件 | 职责 |
|------|------|
| `index.html` / `style.css` | 页面结构与样式（3×16 网格、播放/停止、当前步高亮） |
| `src/sequencer.js` | 音序器纯逻辑：步进状态、循环推进、激活轨集合 |
| `src/scheduler.js` | Web Audio lookahead 调度（25ms 轮询、提前 0.1s，步长 `60/BPM/4`，支持 `setBpm` 动态变速） |
| `src/audio.js` | Kick / Snare / Hi-Hat 合成音色（无外部音频资源） |
| `src/ui.js` | 网格渲染、交互绑定、当前步高亮、曲目选择与自定义曲目管理、BPM 同步 |
| `src/patterns.js` | 预置基础节奏 |
| `src/pattern-library.js` | 曲目 schema 校验、曲目/音序器双向转换、序列化/解析、自定义曲目存储 |
| `src/pattern-loader.js` | 按清单加载 `patterns/` 曲库，失败时回落内置曲目 |
| `patterns/` | 内置曲库：一曲一 JSON（`dongfanghong`/`liushui`/`rock`/`electronic`/`hiphop`）+ `index.json` 清单 |
| `tests/*.test.js` | 音序器 / 调度器 / 音频 / 曲库校验与加载 / 曲目切换行为 / 页面结构测试 |