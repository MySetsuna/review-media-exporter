# 技术架构设计 (ARCHITECTURE)

本文档描述 **Review Media Exporter** 基于 Chrome Extension **Manifest V3 (MV3)** 的整体技术架构、模块职责、通信协议及后续扩展方案。

## 1. 系统架构概览

扩展采用标准的 Manifest V3 三层隔离架构：**Popup UI**、**Content Script** 与 **Background Service Worker**，各层之间通过 `chrome.runtime` / `chrome.tabs` 消息总线进行解耦通信。

```mermaid
flowchart LR
    User["用户操作 (Popup UI)"] -->|1. 发送 SCAN_MEDIA| Popup["src/popup/popup.js"]
    Popup -->|2. tabs.sendMessage| CS["src/content/content-script.js"]
    CS -->|3. 调用匹配适配器| Adapter["src/adapters/base-adapter.js"]
    Adapter -->|4. 提取与规范化| Utils["src/shared/media-utils.js"]
    CS -->|5. 返回媒体列表| Popup
    Popup -->|6. 发送 EXPORT_MEDIA| SW["src/background/service-worker.js"]
    SW -->|7. chrome.downloads.download| Browser["浏览器下载管理器"]
```

## 2. 核心模块职责

### 2.1 `manifest.json`
- 声明 `manifest_version: 3`。
- 最小化权限原则：
  - `activeTab`：仅在用户主动触发时访问当前标签页。
  - `scripting`：按需向当前标签页注入扫描脚本或确保内容脚本就绪。
  - `downloads`：调用浏览器原生下载 API 执行批量文件保存。
  - `storage`：持久化用户导出偏好（如默认子目录、命名规则、过滤条件）。
- Service Worker 采用 ES Module（`"type": "module"`），便于与 `src/shared/` 共享工具函数。

### 2.2 `src/popup/`（交互层）
- **`popup.html` / `popup.css`**：轻量级控制面板，展示扫描状态、媒体统计（图片数/视频数）、筛选开关与导出按钮。
- **`popup.js`**：
  - 获取当前活动标签页（`chrome.tabs.query`）。
  - 向 Content Script 发起扫描请求；若目标页尚未挂载 Content Script（例如扩展刚安装后未刷新页面），可通过 `chrome.scripting.executeScript` 动态注入后重试。
  - 渲染扫描到的媒体列表，支持勾选与一键导出。

### 2.3 `src/content/content-script.js`（采集层）
- 运行在目标网页的隔离执行环境（Isolated World）中，无法直接访问页面 JS 变量，但可安全读取与遍历 DOM。
- 监听来自 Popup 的 `SCAN_MEDIA` 消息。
- 根据当前 `window.location.hostname` 选择对应的站点适配器（Site Adapter），未命中特定站点时回退到通用适配器（`GenericReviewAdapter`）。
- 对采集结果执行 URL 规范化、去重及基础元数据补充后返回给请求方。

### 2.4 `src/adapters/`（站点适配层）
- **`base-adapter.js`**：定义统一适配器接口：
  - `match(url)`: 判断适配器是否适用于当前页面。
  - `extractMedia(document)`: 从 DOM 中提取评价区图片、视频及相关上下文（如评论 ID、作者、星级、日期等）。
  - `normalizeUrl(url)`: 将平台缩略图 URL 转换为原图 URL。
- 后续新增平台（如 `amazon-adapter.js`、`aliexpress-adapter.js`）只需实现上述接口并注册到适配器列表即可，无需改动核心调度逻辑。

### 2.5 `src/background/service-worker.js`（调度与下载层）
- 作为事件驱动的后台 Service Worker，不依赖常驻内存状态。
- 接收 `EXPORT_MEDIA` 指令，遍历待导出媒体项：
  - 使用 `media-utils.js` 清理非法文件名字符，生成有序归档路径（如 `review-media/<domain>/<timestamp>_<index>.<ext>`）。
  - 调用 `chrome.downloads.download` 将任务提交给浏览器下载器，并控制并发/节流以避免触发浏览器或目标站点限流。

### 2.6 `src/shared/`（共享层）
- **`constants.js`**：统一管理消息类型枚举（`MESSAGE_TYPES`）、媒体类型（`MEDIA_TYPES`）与存储键名（`STORAGE_KEYS`）。
- **`messaging.js`**：封装 Promise 化的 `sendToBackground` 与 `sendToTab`，统一错误处理。
- **`media-utils.js`**：提供 URL 校验与规范化、媒体去重（基于规范化后的 URL）、扩展名推断及文件名安全化等纯函数。

## 3. 消息通信协议

| 消息类型 | 发送方 | 接收方 | 载荷（Payload） | 响应 |
| :--- | :--- | :--- | :--- | :--- |
| `SCAN_MEDIA` | Popup | Content Script | `{ options?: { includeImages, includeVideos } }` | `{ ok: true, items: MediaItem[], pageTitle, url }` |
| `EXPORT_MEDIA` | Popup | Service Worker | `{ items: MediaItem[], folderName?: string }` | `{ ok: true, started: number, failed: number }` |

### `MediaItem` 数据结构
```ts
interface MediaItem {
  id: string;           // 基于 URL 生成的唯一标识
  type: 'image' | 'video';
  url: string;          // 规范化后的原始/高清资源地址
  thumbnailUrl?: string;// 缩略图地址（用于 Popup 预览）
  filename?: string;    // 建议保存的文件名
  sourceSelector?: string;
  alt?: string;
}
```

## 4. 安全与 MV3 约束考量

1. **无远程代码执行**：所有脚本均随扩展包本地分发，不使用 `eval` 或动态远程脚本。
2. **Service Worker 生命周期**：MV3 Service Worker 会在空闲时休眠，因此不依赖全局变量保存长状态，配置与队列进度应按需写入 `chrome.storage.local` 或 `chrome.storage.session`。
3. **跨域资源下载**：常规静态图片/视频通过 `chrome.downloads.download` 直接由浏览器下载栈处理；若后续引入前端 ZIP 打包，需注意 `fetch` 跨域资源的 `host_permissions` 配置。
