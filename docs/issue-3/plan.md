# Issue #3 方案设计

## 架构
```
patterns/*.json + patterns/index.json
        │
   pattern-loader.js（fetch 注入，失败回落内置常量）
        │
   pattern-library.js（纯逻辑：validatePattern / patternToSequencer /
                       sequencerToPattern / applyPatternToSequencer /
                       serializePattern / createPatternStore）
        │
   patterns.js（createSequencerFromPattern + createDefaultSequencer 兼容别名）
        │
   ui.js（选择控件、原地切换、自定义曲目管理）
        │
   main.js（异步加载后挂载）
```

## 关键决策
- **原地切换**：`applyPatternToSequencer(sequencer, pattern)` 逐格 `setActive`，覆盖旧曲目；不重建实例、不调用 `advance/setCurrentStep`，因此 currentStep 与播放状态保持不变。
- **加载回落**：`loadPatternLibrary({ fetchImpl })` 依次加载清单与曲目；任一失败返回内置常量，页面与测试不依赖网络/本地服务。
- **持久化**：`createPatternStore(storage)` 以 `drum-machine:patterns:v1` 为键存放自定义曲目数组；storage 缺失或被禁用时退化为内存 Map，不抛错。
- **兼容**：`createDefaultSequencer()` 保留为默认曲目别名，现有调用与测试不变。

## 测试 seam
- 纯逻辑 seam：`pattern-library.js` 全部导出函数（注入 storage）。
- 加载 seam：`pattern-loader.js` 注入 `fetchImpl`。
- 页面 seam：`index.html` 结构断言与 `ui.js` 暴露的返回值兼容性。