# 书架与本地电子书阅读

## 使用流程

手机 Tab 模式从「场景 → 书架」进入；桌面和手机侧边栏模式从侧栏进入。书架与资讯「稍后读」相互独立。

- 支持 PDF、EPUB 2/3（非 DRM、按阅读顺序重排）、UTF-8/UTF-16 BOM/GB18030 TXT 与 Markdown。
- 「选取文件」与「扫描文件夹」在所有 Android 版本都通过系统选择器授权。GitHub 侧载 APK 和调试包另提供「全盘扫描」：按需从系统授予共享存储权限，在设备内扫描已挂载的共享卷。文件默认不勾选，确认导入才读取原文件；不改动源文件或访问受系统保护的区域。
- Android 11 以上在应用的「所有文件访问权限」系统页授权。Android 7–9 使用系统读取权限，Android 10 仅在系统启用旧版共享存储模式时提供该入口。其他情况下保留选取文件或按目录扫描。Google Play AAB 不声明全文件权限。参考 [Android 全文件存取](https://developer.android.com/training/data-storage/manage-all-files)、[Android 存储变更](https://developer.android.com/about/versions/11/privacy/storage)和 [Google Play 权限政策](https://support.google.com/googleplay/android-developer/answer/10467955)。
- 书架按书名或作者查找；最近阅读、收藏、书墙和列表相互独立。支持修改本机书目展示信息、移除本机副本。
- EPUB、TXT、Markdown 的竖向阅读可跨章节连续滚动至原书末尾，也保留水平分页。字号、字型、留白、行距和纸张仍可独立调整。PDF 默认按页选择安全的显示方式：干净的单栏文字页可重排并继承阅读主题、字体、字号和行距；扫描、图片、复杂布局、旋转版面和注释页保持原版原色。用户始终可以选择保留原版。在 PDF 的版式设置可选择「连续滚动」或「左右翻页」。连续滚动直接跨页，无需额外操作；可通过目录和页码定位，重新打开延续书中的位置。左右翻页的原版视图默认适应整页，水平与垂直居中；连续滚动仍默认适应页宽。双指缩放、查找和标记沿用原文件的页码与文本锚点。
- 轻点书页中央进入沉浸阅读或显隐菜单；右上方显示时间和可取得的电量。左右翻页模式固定左侧上一页、右侧下一页，中部仅切换菜单。显示菜单与沉浸属于同一个阅读页面：返回键只先关闭真正打开的面板，否则直接回到书架。Android 真全屏可从系统屏幕边缘暂时呼出系统栏。支持保持亮屏，返回书架时释放。阅读页可调会话内亮度、关闭动画，支持键盘翻页和可选边缘触摸翻页。亮度只影响阅读页，不更改系统亮度。扫描版 PDF 没有文字层时可查看各页、设书签和写笔记；查字与按文字划线不依赖 OCR，不会把图像识别成文字。
- 可在当前位置设书签；选中文本可划线或摘录为笔记，支持三种标记颜色。目录、搜索结果和标记都能跳回正文，摘录可导出 Markdown。
- 原文件副本、阅读进度、书签和笔记保存在设备内；卸载应用或清除站点数据会一并清除，尚无跨设备同步。

## 书房设计与笔记

- 书房采用暖纸、实体书脊和层板、案头在读和克制的阅读工具。手机进入书房后显示「书架 / 笔记 / 阅历」三级入口；退出后回到进入前的应用标签。「阅历」基于实际翻阅、读完与收藏记录。
- EPUB 优先读取出版社声明的封面。PDF 没有通用的独立封面声明，书架按可见范围为 PDF 延后生成首个非空白的原版缩略图（最多检查前三页），文字、矢量和扫描稿使用同一策略。受密码保护、无可用页面或生成失败时保留自设计封面。用户选定的款式优先，也可以切回原版封面。封面和书籍数据全在本机。
- 书房主题同步应用全局主题。正文纸张默认「跟随应用」；手动选择白纸、暖纸、夜读或墨水纸时，保持当前阅读纸张，仍可随时切回应用主题。
- 「笔记」跨书管理书签、笔记和划线：按书目、类型或关键词筛选，编辑文字，复制与导出当前筛选结果，确认后删除，从书目入口跳回原文。正文的「标记」依然只显示当前书。笔记保存失败时保留草稿。
- 参考 `folio.html` 的暖纸密度、书脊比例、层板、案头在读和留白布局。书房只显示实际书库、进度和笔记，不预置参考稿的示例数据。应用不加载参考稿的 CDN 或在线字体。

## 沉浸式翻译

- 点正文中央唤出阅读工具，再点「译读」。TXT、Markdown、EPUB 和可重排的 PDF 文字页支持原文、逐段双语对照、仅译文。译文随纸张、字号和行距变化。查找、书签、划线和笔记以原文定位。图片、代码块和内链仍可使用。
- 保留原版排版的 PDF 通过「本页译文」阅读可提取的文字，原版画面和缩放不变。图像页无文字层时显示状态，不调用 OCR。已有 OCR 文字层且可提取的页面可在原版旁翻译。
- 复用「我的 → 设置 → 翻译」的本地或联网翻译服务。书内目标语言可独立调整。每次打开书籍从原文开始；联网服务启用前说明会发送当前阅读范围的正文，并要求确认。翻译不发送书籍文件、图像、书签或批注。关闭书籍、换目标语言或换服务后需重新确认。离线引擎需有可用的语言包；调试 Cloud 变体不包含本地翻译引擎。
- 翻译引擎在实际请求时加载，阅读本身与网络隔离。只调度当前页或章，换页后停止旧任务继续提交，已取得的译文按阅读会话在内存缓存。原文立即可读；如果服务失败，保留成功结果并重试未完成的段落。

## 架构边界

- 书架从 App 导航懒加载，阅读器和格式适配器分别懒加载；PDF.js worker、字形/字体、解码 WASM 与发行包同源。仅打开 PDF 或生成可见书目的缩略图时才初始化引擎。
- IndexedDB 将图书元数据、原文件 Blob 与批注拆分；按事务增删，写入提交后才反馈成功。使用逐块 SHA-256 指纹，不把大文件整读进 JS 堆里仅为去重。
- EPUB 只解析 OPF/导航/书脊定义的章节点，按章从归档加载。归档大小、单条解压输出、可打开索引数量均有上限。不执行文件内脚本，不加载文件内远程资源，不把 EPUB CSS 当作应用样式。只显示可确认的内嵌位图。
- Android EbookFiles 将 Storage Access Framework 只读 URI 及自托管 APK 的共享存储路径统一映射为扫描会话内的文件标识。设备扫描始于系统提供的卷根目录，忽略隐藏项目、链接和 `Android/data`、`Android/obb` 等专用目录，仅保留 Android 允许公开访问的 `Android/media`，只枚举支持扩展名的文件；读取前再次校验权限和规范路径。临时副本位于应用缓存，导入后清理。网页目录导入使用浏览器目录选择器。
- PDF、EPUB、TXT 与 Markdown 共用 TanStack Virtual 管理可见页和章节；原生滚动负责惯性，移动中推迟视窗上方的重测，最多两个 PDF 画布任务并行。正文定位、页内选字和下载资源仍由本机阅读器管理。Markdown 使用 Marked 与既有安全清理；PDF 使用 Mozilla PDF.js；EPUB 归档使用 zip.js。PDF 文字重排在本机使用 PDF.js 文本层与绘制指令，从严判断图形、栅格、双栏和隐藏 OCR 文本。重排是阅读视图，不改原文件；支持保留原版，不把原稿整页反相。对照 Apple Books 的阅读布局与 Adobe Acrobat 的原版/文字阅读分工；系统栏遵循 Android 的沉浸模式。PDF 不启动文档脚本、附件和表单交互；密码仅供当前 PDF 会话使用，不进入书架记录。
- 单文件上限：PDF 256 MB、EPUB 128 MB、TXT 24 MB、Markdown 16 MB。扫描单次最多列出 1,200 项，触及限制时提供提示，可用更小的目录继续。

## 验证

- npm run test:ebook：格式、编码、目录、路径限制、检索和阅读偏好。
- npm run build 后设置 EBOOK_TEST_PRODUCTION=1，运行 npm run test:ebook-ui：使用自建真实格式样本，检查导入、目录扫描筛选、收藏、分页、沉浸安全区、一次返回书架、实际触屏左右点按/横滑/纵滑和双指缩放、80 页 PDF 远距跳转及阅读位置恢复、PDF 文字重排与扫描原色、搜索、笔记导出及恢复。设置 BROWSER_AGENT_CHROMIUM 可指定系统浏览器。
- npm run android:sync 后，可在 android 目录运行 Gradle 的 :app:compileCloudDebugJavaWithJavac 验证桥接。原生权限选择、沉浸模式和各主流系统文件提供器仍建议在 Android 真机覆盖。PDF.js legacy 官方支持范围从 Chromium 125 起。NewsNook 在按需加载的 PDF 主线程和 PDF Worker 补齐 `Promise.withResolvers`，以支持 MuMu Android 15 实测的 WebView 110 阅读路径；此结果不代表 WebView 69 或所有旧版 PDF 功能可用。

### MuMu Android 验收（电子书改动的交付前门槛）

启动本机 MuMu 的测试实例。先用 `npm run android:sync` 和 `android\gradlew.bat :app:assembleCloudDebug` 生成独立包名的调试 APK。然后配置 PowerShell 环境（路径替换成实际安装目录）：

```powershell
$env:EBOOK_MUMU_MANAGER = 'D:\Program Files\NetEase\MuMu\nx_main\MuMuManager.exe'
$env:ANDROID_HOME = 'C:\Android\Sdk'
$env:EBOOK_MUMU_AAPT = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0\aapt.exe'
$env:EBOOK_MUMU_INDEX = '0'
npm run test:ebook-mumu -- android/app/build/outputs/apk/cloud/debug/app-cloud-debug.apk
```

修改书房设计时在运行前设置 `$env:EBOOK_MUMU_FOLIO='1'`，验证应用联动明暗、封面更换、实际新增和编辑笔记、原文跳转，以及确认删除的业务路径。

验收 PDF 居中及设备扫描时，使用已导入自制测试书的 MuMu：设置 `EBOOK_MUMU_STORAGE_ONLY=1` 和已知 `EBOOK_MUMU_FIXTURE_ID`。脚本校验整页双轴居中、进入真实系统权限页、拒绝/授权流程（权限尚未开启时）、扫描和勾选导入。经授权，可设置 `EBOOK_MUMU_REAL_COVERS=1` 本机验证已导入的实际 PDF 封面，不导出原文件。

修改译读时在运行前设置 `$env:EBOOK_MUMU_TRANSLATION='1'`，同时验证 EPUB 双语与仅译文切换、首次联网确认、固定 PDF 本页译文、扫描图像页不请求及 Android 返回栈。验收使用自制书籍和临时翻译服务响应，不调用外部服务，也不保存测试翻译配置。

脚本从 MuMu 管理器确认实例和本机 ADB 端口，用隔离的 `com.aizeek.newsnook.debug` 原位更新测试包，校验模拟器内 APK 的 SHA-256。它只导入自制 PDF 和 EPUB，检查 PDF 正文像素、纵向滚动、目录跳页、一次 Android 返回，以及无须菜单的 EPUB 跨章滚动；输出 `mumu-check.json`、测试书页截图和 Android 帧时间。未读取其他书籍或账号数据。按本次改动范围额外实测相关格式、手势和界面。使用专门的 MuMu 验收实例；默认不清除既有应用数据，重复测试后可从测试书架移除带 `NewsNook-QA-` 前缀的样本。若未执行 MuMu，应明确标为待验收，不可只报桌面和编译绿灯。

在经过兼容验证的旧 Android WebView（Chromium 120 之前），原版画面优先由应用无权限隔离进程中的 Android 系统 PdfRenderer 渲染；系统渲染不支持的页面退回 PDF.js，密码保护的文档仍由 PDF.js 解锁和渲染。只通过文件描述符传入应用私有缓存；无网络、无共享目录权限。文字层单独完成，慢速或损坏的选字资源不遮住已有图像；确认为原稿白页时保留原页和页码。

Tab 栏固定为「速闻 / 场景 / 我的」；「场景 → 书架」进入本地书库，退出返回进入前的页面，桌面或抽屉模式继续使用侧栏书架入口。

PDF 原版支持以两指实时中点缩放和移动。触摸期间每帧仅合成当前挂载画面，松手在一个显示周期内接上以同一焦点为基准的新布局，再后台替换清晰位图；连续模式保留触摸所在页，缩到文档边沿时按可滚动范围限制位置。参考 [Android 缩放手势与焦点](https://developer.android.com/develop/ui/views/touch-and-input/gestures/scale)及 [Mozilla PDF.js 客户端缩放原点](https://github.com/mozilla/pdf.js/pull/21659)。

单页阅读保留上一幅实际画面直至目标页像素到位。仅读取空闲时预热当前阅读方向的紧邻页；缓存按文档、页号、视口及缩放区分，上限 3 页/20 MiB，关闭书籍释放，不把用户 PDF 写入持久缓存。设计参照 [Mozilla 视区优先渲染队列](https://github.com/mozilla/pdf.js/blob/master/web/pdf_rendering_queue.js) 和 [Android 位图内存缓存](https://developer.android.com/topic/performance/graphics/cache-bitmap)。
