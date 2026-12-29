# Chrome Web Store 上架素材（v0.3.0 草稿，未提交）

## 基本信息
- 名称：Review Media Exporter — Save Buyer Photos & Videos
- 类别建议：Shopping / Productivity（提交时以商店可选类目为准）
- 语言：English（默认）+ 简体中文
- 隐私政策 URL：待托管 `docs/privacy.html` 后填入（见下「待 Jiang 拍板」）

## 简短描述（EN，≤132 字符核对后填）
Preview, filter, and batch download product review photos and videos locally from Amazon, AliExpress, and web pages. No uploads.

## 详细描述（EN）
Save real buyer photos and videos from product reviews — without saving them one by one.

Review Media Exporter scans the review section of the page you are viewing, shows thumbnails, and lets you filter by photo/video and star rating (1–3★ for defect evidence, 4–5★ for buyer showcases). Download selected media in batch, export a metadata CSV, or pack everything into one ZIP with the CSV included.

Built for cross-border sellers, product researchers, and operations teams archiving competitor buyer showcases and negative-review evidence.

Features
- Amazon and AliExpress review adapters with hi-res original image recovery
- Generic scanner for other pages with review media
- Filter by type and star rating; select all / clear / per-item selection
- Batch download with progress, failure tracking, and one-click retry
- Metadata CSV export (rating, product ID, variant, date, source URL)
- One-click ZIP (asks one-time permission for the image CDN only)
- 100% local: no account, no uploads, no analytics, no ads

How to use
1. Open a product page and scroll to the reviews section.
2. Click the extension icon, then "Scan page".
3. Filter and select, then Download / ZIP / CSV.

Notes
- Only media already rendered on the page you opened is scanned. Scroll/load more reviews first for more results.
- HLS streams (.m3u8) cannot be saved as a single file and are marked "Stream".
- Downloaded media belongs to its owners. Use for personal research and internal archiving; respect copyright and site terms.
- This extension is not affiliated with Amazon or AliExpress.

## 详细描述（中文）
一键保存商品评价区的真实买家图片与视频，不用逐张右键另存。

扫描当前页评价区并展示缩略图，可按图片/视频、星级（1–3★ 差评实拍 / 4–5★ 买家秀）筛选，批量下载，或导出元数据 CSV，或一键打包 ZIP（内含 CSV）。

面向跨境卖家、选品与运营：归档竞品买家秀与差评证据。
- Amazon / AliExpress 专用适配 + 高清原图还原，其他页面通用扫描
- 批量下载进度、失败追踪、一键重试
- 100% 本地运行：无账号、无上传、无统计、无广告
- 仅扫描你已打开页面中已渲染的媒体；请先滚动加载更多评价
- 与 Amazon、AliExpress 无隶属关系；导出内容请尊重版权与站点条款，仅供个人调研与内部归档

## 权限说明（审核填写）
- activeTab：仅在用户点击图标并扫描时临时访问当前标签页
- scripting：按需注入本地扫描脚本 content-bundle.js
- downloads：通过 Chrome 下载管理器保存用户选中的媒体并跟踪成败
- storage：本地保存筛选偏好与当前批次进度（session）
- optional host permissions（Amazon/AliExpress 图片 CDN）：仅当用户点击 ZIP 时请求，用于在本地 fetch 已选媒体打包；拒绝则 ZIP 不可用，普通下载不受影响

## 截图清单（1280×800，待真实页面实测后拍）
1. Amazon 评价页 + popup 扫描结果网格（星级标签可见）
2. 1–3★ 筛选后的差评实拍网格
3. 下载进度与失败重试状态
4. ZIP/CSV 按钮与导出结果文件夹
5. AliExpress 评价页扫描结果
禁止：用未实现功能截图、仿冒 Amazon/AliExpress 官方标识、放真实买家头像特写做宣传。

## 待 Jiang 拍板
1. Chrome 开发者账号 $5 注册（一次性）
2. 隐私政策托管：GitHub Pages（需仓库公开或另建公开页）/ 自有域名 / 其他静态托管
3. 支持邮箱（商店必填联系方式）
4. 是否先以 unlisted 链接小范围验证再公开
