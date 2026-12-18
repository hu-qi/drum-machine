# Issue #3 任务拆解

- [ ] 新增 `patterns/` 曲库：index.json + 东方红/流水/摇滚/电子/嘻哈 JSON。
- [ ] 新增 `src/pattern-library.js`：schema 校验、曲目↔音序器转换、原地应用、序列化、自定义存储。
- [ ] 新增 `src/pattern-loader.js`：清单/曲目加载与内置回落。
- [ ] 修改 `src/patterns.js`：`createSequencerFromPattern` + 兼容别名。
- [ ] 修改 `src/ui.js` / `index.html` / `style.css`：Apple 风格选择控件、切换、保存/删除/导入导出。
- [ ] 修改 `src/main.js`：异步加载曲库后挂载。
- [ ] 新增测试：pattern-library、pattern-loader、页面结构。
- [ ] `npm test` 全绿并自审查。