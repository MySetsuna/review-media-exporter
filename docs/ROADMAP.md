# Review Media Exporter 路线图与评审共识（ROADMAP）

本文档记录项目面向 **Chrome Web Store（CWS）正式上架获客** 的产品共识、工程决策、竞品差异与合规底线。

## 1. 双方已达成一致的决策

| 领域 | 最终共识 | 决策依据 |
| :--- | :--- | :--- |
| **产品定位** | 收敛到**跨境电商运营 / 选品 / 产品开发**，核心价值为“真实买家秀 / 差评实拍证据归档”。 | 泛“网页媒体提取”打不过通用图片嗅探器；垂直 Review Media 搜索意图明确、转化与付费意愿更高。 |
| **最小权限模型** | 移除 `<all_urls>` 静态 `content_scripts`、`web_accessible_resources` 与 `host_permissions`；仅保留 `activeTab` + `scripting` + `downloads` + `storage`。 | 避免 CWS 拒审，消除安装时“读取和更改所有网站数据”的高危警告，直接提升安装转化率。 |
| **v0.2 站点范围** | **Amazon**（多国家站点，含 `/dp/` 与 `/product-reviews/`）+ **AliExpress**。 | 集中精力把 2 个最高价值平台做到 90 分，换取首批 5 星口碑；其他站点按真实反馈排期。 |
| **统一元数据结构** | 在 v0.2 适配器层预留 `productId`、`rating`、`variant`、`reviewDate`、`author`、`reviewText`、`mediaRole`、`sourceUrl` 等可选字段。 | 提前冻结跨站一致契约，确保 v0.3 导出 `CSV/JSON` 与 ZIP 时无需重写适配器。 |
| **零依赖构建与测试** | 不引入 Vite / esbuild 等外部构建依赖；采用受控 IIFE 作用域隔离的 Node 构建脚本（`scripts/build.mjs`）打包 `dist/content-bundle.js`，测试使用 Node 内置 `node:test`。 | 当前代码量轻量且零运行时依赖，避免构建栈膨胀；通过构建期硬校验保证安全性。 |
| **下载策略** | ZIP 打包延后至 **v0.3**；v0.2 先做好原生 `chrome.downloads` **受控并发队列（3 并发 + 200ms 间隔）+ 真实成败追踪 + 失败重试**。 | ZIP 需引入跨域 `fetch`、`optional_host_permissions` 动态授权与大视频 OOM 风险；先打磨原生下载稳定性更利于冷启动上架。 |
| **第三站点排期** | **Etsy** 延后至 v0.3 候选池（与 Shopee 一并结合上线后用户反馈投票决定）。 | 防止冷启动阶段分散精力。 |

## 2. 关键工程护栏

1. **禁止“裸字符串拼接”打包**：`scripts/build.mjs` 采用显式 DAG 顺序清单 + 独立工厂函数作用域隔离（`__modules` / `__require`），并在构建结束强制执行 3 道校验：
   - `node --check dist/content-bundle.js` 语法检查；
   - 去除注释与字符串后检查零 `import` / `export` 关键字及零 `chrome.runtime.getURL`；
   - 校验 `dist/manifest.json` 无 `<all_urls>`、无 `web_accessible_resources`、无静态 `content_scripts`、图标文件齐全且 `_locales` 合法。
2. **MV3 Service Worker 休眠安全**：`chrome.downloads.onChanged` 在 `service-worker.js` 顶层同步注册；下载批次状态与进度持久化于 `chrome.storage.session`（筛选偏好存 `chrome.storage.local`），由此让 `"storage"` 权限具备明确、真实的业务用途。
3. **防“逐个询问保存位置”弹窗轰炸**：当待导出文件超过 15 个或检测到连续用户取消时，在 UI 给出关闭 Chrome “下载前询问每个文件位置”或分批导出的轻提示。
4. **可诊断但零上传**：Popup 提供“复制诊断信息”按钮，仅在本地剪贴板输出版本、适配器名、命中容器数、提取数量及错误码汇总，方便用户反馈 DOM 改版而不是打 1 星。

## 3. 竞品格局与差异化定位

| 竞品类别 | 代表产品 | 常见短板 | 本项目差异化抓手 |
| :--- | :--- | :--- | :--- |
| 单平台下载器 | AliSave / AliSave Plus / AliMedia / Amazon Review Video Downloader | 换平台需装多个插件；部分含推广/弹窗或收费门槛高；混杂主图与广告图 | 专注 **Review Media** 语义，跨站统一输出目录结构（`review-media/{site}/{productId}/`） |
| 评论导出器 | Amazon Reviews Exporter | 偏纯文本 CSV，图片/视频体验弱，部分需要登录或云端服务 | 本地优先、零账号、零服务器上传、安装无 `<all_urls>` 警告 |
| 通用嗅探器 | Fatkun / Imageye | 不懂评价区容器，抓出大量图标/主图/推荐图，无法还原高清原图 | 过滤头像/徽章、还原原图链接、保留星级与商品 ID 上下文 |

## 4. Chrome Web Store 合规与法律红线

- **Unused Permissions**：每一项声明权限都必须有真实调用并在 [PRIVACY.md](../PRIVACY.md) 逐条说明。
- **Single Purpose & 功能真实性**：商店标题、截图与描述必须与当前发布版能力 1:1 对齐，不提前宣传未上线功能（如 ZIP / CSV / 自动翻页）。
- **商标规范**：扩展名与图标不得包含或仿冒 “Amazon / AliExpress Official” 等商标标识；描述中使用 “Compatible with Amazon & AliExpress” 客观陈述并声明无隶属关系。
- **UGC 版权与平台 ToS**：仅读取用户主动打开且已渲染的页面 DOM；不绕过验证码/反爬机制、不伪造请求头、不注入广告或 Affiliate 链接；明确提示导出内容仅用于个人调研与内部分析，禁止未经授权二次商用或冒用买家肖像。
- **零远程代码执行**：所有脚本本地随包分发，无 `eval` 或远程动态代码。

## 5. 分阶段路线图

### v0.2.0（当前 — 正式上架获客版）
- 零依赖构建 + `dist.zip` 一键打包 + `node:test` 单测覆盖。
- 最小权限 MV3 Manifest + `16/32/48/128` 图标 + 中英文 `_locales`（英文默认）+ `PRIVACY.md`。
- 修复路径 `/` 消毒扁平化 Bug、适配器注册传参 Bug、消息通道悬挂 Bug。
- **Amazon + AliExpress** 专用适配器（原图还原、ASIN/商品 ID、星级提取、头像过滤、HLS `.m3u8` 不可直下标记）。
- 并发下载队列（3 并发 + 200ms 节流）+ `chrome.downloads.onChanged` 真实成败追踪 + `storage.session` 状态恢复 + 失败一键重试。
- Popup 缩略图网格预览、勾选/全选反选、类型/星级筛选、复制失败链接与复制诊断信息。

### v0.3.0（留存与付费验证）
- 引入前端 ZIP 打包（配合 `optional_host_permissions` 按站授权，**不退回** `<all_urls>`），大视频提供直下回退避免 OOM。
- 导出评价上下文元数据 `CSV / JSON`。
- 评估接入 `chrome.sidePanel`，支持跨页累积采集队列。
- 基于真实用户反馈决定第 3 适配站点（Etsy vs Shopee）。

### v0.4.0（效率进阶）
- 半自动翻页采集辅助、感知哈希/指纹跨页去重、自定义文件命名模板。
- 若引入 npm 运行时依赖、TypeScript 或超过 8–10 个适配器，评估将打包脚本平滑升级为单二进制 `esbuild`。
