# Review Media Exporter

一款基于 **Chrome Manifest V3** 的浏览器扩展，用于快速提取、筛选并批量导出商品评价区的图片与视频媒体资源（Review Media），面向跨境电商选品、竞品调研、素材归档与用户体验分析场景。

## 产品定位与核心价值

在 Amazon、AliExpress 商品详情页（其他页面通用扫描）中，买家评价区往往包含大量高价值的真实使用图片与视频，但手动逐张保存效率极低，且视频与高清原图链接通常隐藏在复杂的 DOM 或懒加载属性中。

**Review Media Exporter** 旨在提供：
- **一键嗅探**：自动识别当前页面评价区中的图片与视频资源，过滤页面装饰图与缩略图干扰。
- **原图还原**：通过可扩展的站点适配器（Site Adapters），将缩略图 URL 规范化为高清原图地址。
- **批量筛选与导出**：支持按媒体类型（图片 / 视频）、评价星级或关键词筛选，一键批量下载并按商品/日期自动命名归档。
- **本地优先、隐私安全**：所有 DOM 解析与下载均在用户本地浏览器中完成，不上传任何浏览数据至第三方服务器。

## 目标用户

- **电商运营与选品人员**：收集竞品买家秀、差评实拍图与产品痛点反馈。
- **内容创作者与设计师**：归档真实场景素材与产品细节参考。
- **产品经理与用研团队**：整理用户真实反馈中的视觉证据。

## MVP 功能规划

- [x] Manifest V3 扩展基础骨架（Popup + Content Script + Background Service Worker）
- [x] 通用媒体扫描适配器（提取页面评价区图片/视频并去重）
- [x] 批量下载队列与安全文件名生成
- [x] Amazon / AliExpress 专用适配器与高清原图还原
- [x] ZIP 打包（按需 CDN 授权）及评价元数据 CSV 导出
- [x] 评价媒体预览网格与多选/星级过滤

## 目录结构

```text
review-media-exporter/
├── manifest.json                 # Chrome Manifest V3 配置文件
├── README.md                     # 产品方向与使用说明
├── docs/
│   └── ARCHITECTURE.md           # 技术架构与模块设计文档
└── src/
    ├── adapters/
    │   └── base-adapter.js       # 站点适配器基类与通用提取实现
    ├── background/
    │   └── service-worker.js     # 后台服务：下载调度与消息路由
    ├── content/
    │   └── content-script.js     # 内容脚本：页面 DOM 扫描与媒体提取
    ├── popup/
    │   ├── popup.html            # 扩展弹出面板页面
    │   ├── popup.css             # 弹出面板样式
    │   └── popup.js              # 弹出面板交互逻辑
    └── shared/
        ├── constants.js          # 消息类型、常量与配置定义
        ├── media-utils.js        # URL 规范化、去重与文件名清理工具
        └── messaging.js          # 跨上下文消息通信封装
```

## 本地加载与调试

1. 打开 Chrome / Edge 浏览器，访问 `chrome://extensions/`。
2. 开启右上角的 **开发者模式（Developer mode）**。
3. 点击 **加载已解压的扩展程序（Load unpacked）**。
4. 选择本项目的 `dist/` 目录（先 `npm run build`），或根目录。
5. 打开任意包含图片或视频的网页，点击工具栏中的扩展图标即可开始扫描与导出。

## 后续路线图

1. **v0.1**：MV3 通信链路、通用扫描器与基础批量下载。
2. **v0.2**：Amazon / AliExpress 适配器、高清图还原、最小权限合规。
3. **v0.3（当前）**：零依赖 ZIP 打包（store 模式）+ 元数据 CSV，上架素材与实测清单（docs/STORE-LISTING.md、docs/MANUAL-TEST.md）。
4. **v0.4（交互增强）**：支持翻页自动采集、媒体去重指纹与独立侧边栏（Side Panel）视图。
