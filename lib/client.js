window.__ModuleLoader__.load({
  id: "dsh-motion",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;

    // ══════════════════════════════════════════════════════════════════════════
    //  dsh-motion —— DSH Web UI 弹窗动效
    //
    //  两类弹窗，两套做法：
    //
    //  ① 远距弹窗（设置窗口 / shell 通用确认弹窗）
    //     弹窗离触发点远，观感要「浮出」：纯位移浮出，不淡入淡出。
    //     纯 CSS：这些弹窗挂载即播放动画，不需要任何 JS 监听。
    //     选择器用 :where() 把特异性压到 0 —— 任何自带动效的第三方弹窗都能盖过我们。
    //     运动规格照抄用户 fish-term 项目（鸿蒙 bindSheet(CENTER) 的复刻）。
    //
    //  ② 近距弹窗（输入框的模型选择器）
    //     贴着触发点，观感要「从按钮里长出来」：
    //       · 材质：**与 wallpaper 插件同源同配方**（同一组 --we-* 变量、同一条
    //         backdrop-filter、同一个高光/阴影），不自己发明观感 —— 见 ⑥
    //       · 动效：真弹簧采样成 CSS `linear()` 缓动，由合成器逐帧求值（见 ①）
    //
    //  ⚠ 性能红线（AGENTS.md §5：上一版 dsh-motion 因全局 MutationObserver +
    //     TreeWalker 全页扫描被移除）：
    //       · 观察器**只盯 document.body 的 childList**（不开 subtree）——
    //         实测模型弹窗是直接 portal 到 body 的，所以完全不需要子树扫描
    //       · 默认材质档是 blur，不做任何逐帧 SVG 滤镜；位移图只在「实验档」才生成
    //       · 不做任何轮询、不做全页 getComputedStyle
    //
    //  ⚠ 包含块红线（AGENTS.md §4.3）：backdrop-filter / filter / transform 会让元素
    //     成为 position:fixed 后代的包含块。实测模型弹窗的直接父节点就是 body，
    //     且子菜单是独立 portal ⇒ 不存在把浮层关进盒子的风险。
    //     远距弹窗只动 dialog 自身，绝不给 overlay/root 加 transform/opacity。
    // ══════════════════════════════════════════════════════════════════════════

    const STYLE_ID = "dsh-motion-style";
    const SVG_ID = "dsh-motion-filters";
    const ATTR_ON = "data-dshm";
    const ATTR_FAR = "data-dshm-far";
    const ATTR_MARK = "data-dshm-glass";
    const ATTR_ANIM = "data-dshm-anim";   // 仅「远距浮出动画进行中」这一小段时间挂上
    const SHADE_ATTR = "data-dshm-shade"; // 近距弹窗的「阴影代理」元素
    // 悬浮预览卡（会话/工作区行的官方 HoverCard）：换行时做「连贯气泡」的 carry 标记，
    // 见 isHoverPreviewCard() / hoverCarryGeo() 的长注释。
    const CARRY_ATTR = "data-dshm-carry";
    // r66：悬浮预览卡的**标识属性**。旧版靠 `body > [data-dshm-glass][kind=menu][role=button]`
    // 这条结构选择器给它单独配速；dsh 0.2.1 之后宿主把卡包进 `body > span._portal_*`，
    // 结构路径整条失效（卡片掉回 438ms 菜单弹簧）。改为 mark() 里按 isHoverPreviewCard()
    // 主动打这个属性 —— CSS 不再依赖父节点层级，也不依赖 role（空标题行没有 role=button）。
    const HOVER_ATTR = "data-dshm-hovercard";
    // r73：预览小窗「滚轮滚动 ⇒ 立即收回」的标记。用户 m00001：「小窗位置尽量不移动，且
    //   滚轮滚动时，小窗就应该直接收回，等待鼠标位置稳定了，再出现新的小窗，不然就会很卡」。
    //   打上后样式表直接 visibility:hidden + animation:none（不绘制、不跑任何动画），停滚 +
    //   指针稳定后再由 tryHoverReveal() 摘掉、用 cheap veil 淡入。见 ④f 区。
    const HOVER_HIDE_ATTR = "data-dshm-hoverhide";
    const HOVER_SETTLE_MS = 220;      // 最后一次 wheel 之后多久算「停滚」
    const HOVER_PTR_STABLE_MS = 120;  // 指针静止多久算「稳定」（用户：等鼠标位置稳定了再出现）
    // r74/r75：预览小窗「钉位切换」标记（用户 m00462：「如果两个预览小窗临近，位置合理，
    //   就不改变小窗的位置，只改变内容」）。宿主换行是同一帧删旧卡 + 加新卡，新卡按自己那一行
    //   place() 摆放 ⇒ 相邻行也会跳几 px 到几十 px（底部 clamp 时最多 58px）。这里在 onMutations
    //   预扫（浏览器绘制之前）就把新卡用行内 transform 钉在旧卡位置 —— 位置不动、内容直接换，
    //   与官方 navbar 预览「同一元素、内容即换」等价。远距换行不钉，仍走 r27 的 carry 纯平移。
    //   ⚠ r75（用户 m00650「会出现两个窗口重叠」）：钉位切换**不许**再留任何副本
    //   （旧卡垫层 / 克隆淡出都会和新卡同时可见 = 两个窗口）；旧卡当场消失。
    const HOVER_PIN_ATTR = "data-dshm-hoverpin";
    const HOVER_PIN_DX = 24;         // 水平差 ≤24px 才算「位置合理」
    const ATTR_DBG = "data-dshm-debug";   // 诊断高亮总开关（挂 <html>，r20）
    const CFG_KEY = "dsh.motion.v1";
    const VERSION = "r123";   // 设置页第一行会显示，用户可直接读给我

    // ── 「近距弹窗」的识别口径（第七轮：从「只有模型选择器」推广到全部）──────────
    // 用户要求：「找到更多像是模型选择器弹窗这样的弹窗，都加上统一的动效和质感 …
    //            不只是单击出现的弹窗，只要是符合类似的交互逻辑的，靠近点击
    //            （左键、右键、鼠标悬浮等）位置的小弹窗都加上同样的效果」
    //
    // 第七轮普查（probes/motion-popup-survey.mjs / survey2.mjs / popup-ancestry.mjs）实测出的
    // **各族浮层的真实 DOM 契约**（都记在这里，别再靠猜）：
    //   ① 模型选择器      `div[role=menu]._7KE1Ra_menu` 248×88  position:fixed  父亲=body
    //                     aria-controls → `button._7KE1Ra_trigger`（语义锚点，唯一一个带它的）
    //   ② 官方共享 Menu   `div[role=menu]._list_1nxmc_8._portal_1nxmc_44`  position:fixed 父亲=body
    //                     来源已定位：`dsh-web-frontend` 里的 Menu 原语 —
    //                     `.list`/`.submenu` 都带 `role="menu"`，`.portal` 时 createPortal 到 body。
    //                     使用者：工作区选择（218×537）、模式座席（332×572）、设置窗内下拉（218×128）。
    //                     **没有** aria-controls —— 只能靠指针/aria-expanded 定位锚点。
    //   ③ 命令面板/斜杠   `div._3e4SsG_menu`（**无 role**、877×328、position:absolute）
    //                    内层 `div[role=listbox]._3e4SsG_viewport`（static）。
    //                     所以「表面」要比 role 节点**往上提一层** —— 见 surfaceOf()。
    //   ④ 悬浮提示        `span[role=tooltip]._bubble_1nw3t_1` 88×26  position:fixed，
    //                     材质是深色实心（--dsw-specific-tooltip-bg），与菜单**不是**同一杯玻璃。
    //   ⑤ 设置窗          `div[role=dialog].VOzbGW_panel` 800×800 —— 远距档，这里**必须排除**。
    //   官方右键上下文菜单：会话区/左栏/输入框三处都实测**没有**（见 survey2 的 R: 场景全为空）；
    //   第三方的 role=menu 菜单会自然被这条口径收进来（better-sidebar 的菜单源码注释就写着
    //   `div[role="menu"] div[role="menu"]`）。
    //
    // 第八轮补全（probes/motion-structure-dump.mjs + motion-health.mjs 实测）—— 用户点名的三族：
    //   ⑥ 会话顶部「13 subagents」  `div.ZKlsPq_menu` 336×N **role="tree"** position:fixed
    //   ⑦ 会话顶部「8 background jobs」`ul.QsffPG_menu` 336×N **无 role**   position:absolute
    //   ⑧ 会话列表行的悬浮小窗      `div._card_1b2ny_13._copyable_1b2ny_25` role=button
    //                              position:fixed，**背景是硬编码不透明 `rgb(44,44,46)`**
    //   ⑥⑦⑧ 三族的共同点：**背景吃了 `--dsw-specific-menu` 的色，但 computed `backdrop-filter` = none**
    //   —— 因为 `dsh-glass-patch` 只给 `:is([role=menu],[role=listbox],[role=tooltip],[role=alertdialog],
    //   [data-trigger-menu])` 加毛玻璃，`role=tree` / 无 role / `role=button` 全都不在名单里。
    //   这就是用户报的「背景没有模糊」。⇒ 第八轮起：**打标时若表面自己没有毛玻璃，就补上同一档配方**
    //   （见 markMaterialGap / `[data-dshm-nobf]` 规则），材质仍从同一个 `--dsp-*` / `--we-*` 派生。
    const NEAR_SEL = '[role="menu"],[role="listbox"],[role="tooltip"],[role="tree"],'
      + '[class*="menu" i],[class*="popover" i],[class*="popup" i],[class*="dropdown" i],'
      // r121：宿主 HoverCard 的内容层（navbar/会话行预览）不一定 portal 到 body，
      //   过去只有 body 级形状识别能抓到它。把内容层本身纳入候选，交给 isHoverPreviewCard 接管。
      + '[class*="hoverContent" i],[data-vlln-preview],'
      + '[class*="opPanel"],[id*="preset-panel"]';
    // r21 之前是 '[class*="_menu"],[class*="_popover"],[class*="_dropdown"]'（下划线前缀）。
    // 2026-09-15 普查（/tmp/popup-audit.txt，45 个 bundle）：连字符命名（dsh-rewind-popover、
    // .dsh-ig-pill-menu）、无分隔命名（nUhMVa_opPanel = 插件市场 Tasks 面板、Jh0q7G_selectPopup、
    // better-sidebar selectionPopup）、id 命名（tavern-session-preset-panel = 酒馆预设选择）全都漏网。
    // 它们共同的病：背景吃 --dsw-alias-bg-layer-1/2/3，而设置对话框把这三个 token 重定义成
    // 近乎透明的玻璃色薄膜（layer-1 = 玻璃色 × α×0.9 ≈ 14%）⇒ 对话框里的子浮窗纯透明、无 bf、无动效。
    // 修法不是逐个点名，而是把识别口径从「下划线命名」放宽到「不分大小写子串」+ 预设面板 id，
    // 误伤由 consider() 里的三道闸门兜住（role=dialog 自身 / 自己非定位 / dsh-pet 与 tlui- 画布）。
    // `[class*="_menu"]` 会把 `cubgiG_menuAnchor` / `uV2eYG_overlayAnchor` 这类**锚点占位元素**也匹配进来
    // —— 它们尺寸正常（154×28）却根本不是浮层。按名字挡掉。
    const ANCHOR_NAME = /Anchor|_anchor/;
    const KIND_TIP = "tip", KIND_MENU = "menu";
    // 悬浮提示的时长不能跟菜单一样：菜单是「点开留着看」，提示是「手一过就出现、手一移就走」，
    // 438ms 的过冲弹簧会显得又慢又黏。同一条弹簧解析式，只是 response 短、不过冲。
    const TIP_RESPONSE = 150, TIP_ZETA = 1.0;
    // 指针锚点的时间窗：太久以前的点击与这块新冒出来的浮层无关，宁可退回 aria/焦点。
    const PTR_FRESH_MS = 2500;

    const DEFAULTS = {
      on: true,           // 总开关
      far: true,          // 远距弹窗浮出
      glass: true,        // 近距弹窗（菜单/列表/命令面板）
      tips: true,         // 悬浮提示（role=tooltip）—— 快速档，见 TIP_RESPONSE
      unifySolid: true,   // 不透明底的浮层（如会话行悬浮卡 #2C2C2E）也换成菜单那杯玻璃底色
      spring: true,       // 弹簧入场（关掉则用短促淡入）
      // ── 动效风格（r112，用户「参考 iOS 的方式，单独设立一个模式」）──
      //   "classic" = 现有 dsh-motion 弹簧液态（clip + tf 两条 CSS 动画，参数可调）。
      //   "ios"     = iOS 26 菜单液滴：固定用 glisse 实测弹簧（600/46）与
      //               FALL/INSET/TILT 形态曲线，由 WAAPI 逐帧驱动；响应/过冲滑杆
      //               在这一档不参与（预览与设置页会注明）。
      motionStyle: "classic",
      exit: true,         // 消失动效（卸载瞬间克隆播反向，见 ④b）
      // r69（用户 m00590：「这样的小弹窗也需要修复一下，消失动效不完善，而且会出现重复的
      //   不同样式的弹窗」+ 截图：composer 用量环上方两个叠层气泡）：第三方插件的**微型提示**
      //   （dsh-opencode-go-quota 的 `.dsh-ocg-tip` 115×43、dsh-file-drop 的 `.dsh-paperclip-tip`）
      //   既没有 role=tooltip 也不在 NEAR_SEL 里 ⇒ 既没有进出场动画；提供方还把同一段文字
      //   写进 anchor 的 `title` ⇒ 浏览器原生黑色 title 气泡与自绘浅色气泡叠在一起，逐字重复。
      //   ④g 接管这两件事：给它们淡入淡出 + 搬走重复的 title（退出时还原）。
      //   false = 完全回到原行为（不碰第三方提示、不碰 title）。
      tipMini: true,
      debug: false,       // 诊断高亮（设置页开关）：红框=已打标浮层，绿框=正在被收窄；默认关
      // ── 镜面白（泛白）总量：0.5 = wallpaper 原配方的一半（当前默认）──
      //   它归 glass-patch 的 `--dsp-sheen` 消费；这里留着是为了在设置页给一个滑杆
      //   （否则用户只能手敲 CSS 变量）。0 = 全去掉；1 = wallpaper 原配方；>1 更亮。
      //   用户 2026-09-15 先要求「去掉泛白」（当时设 0），随后改口径
      //   「加回来，但是参数减半」⇒ 0.5。
      sheen: 0.5,
      // 斜杠菜单「专属基色层」已在第十七轮**整体删除**：用户口径是「统一 = 同源，
      // 不接受另加一层自算的底色」，而实测证明删掉之后斜杠菜单 / 模型选择器 /
      // 对话输入框四字段（bg/bgi/bf/box-shadow）逐字段相同（probes/glass-round34.mjs）。
      // 所以这里不再有 menuFloor 开关，跨插件的 data-dsp-menufloor 属性也一并撤掉。
      tokens: true,       // 补齐 --ds-transition-duration-normal / --ds-ease-out 等空 token
      // ── 材质 ──
      // ── 材质：默认什么都不写 ──
      //   inherit = 完全不碰材质，交给 wallpaper + dsh-glass-patch（它们本来就是一整套、
      //             并且是**从 wallpaper 设置派生**的）。这样模型弹窗与其它所有菜单/浮层
      //             逐像素同源 —— 这才是真正的「统一」。
      //   window  = 照抄 wallpaper「设置窗口」那一杯玻璃（1.3.x 变量：--we-surface-tint-* /
      //             --we-settings-window-alpha / --we-settings-window-blur，见 WL_* 注释）；
      //             ⚠ 玻璃颜色若是深色，小弹窗会变成深色半透明，见 stats().mat 说明。
      //   refract = 实验：SVG 位移折射 + 色散（会掉帧）。
      //   ios26   = iOS 26 弹窗液态玻璃：Snell 斜面折射 + 镜面边缘光 + 色散
      //             （借鉴 0kzh/glisse 的 MIT 实现，见 ② 区注释）。
      // ── r105 材质总闸（2026-12-08，用户原话「停掉对 wallpaper 玻璃质感打补丁的地方，
      //    只保留动效部分」）──
      //   false = 本插件**不写任何材质**：不补 bf、不换底、不解祖先 backdrop root、
      //   不补 r102–r104 / 侧栏 / 子智能体面板的玻璃、不写 --dsp-sheen。
      //   动效（进出场、形变、连贯气泡、收窄、滚动归一化）全部照旧。
      //   true  = 恢复旧行为（material 关时 mat 档位被忽略）。
      material: false,
      mat: "inherit",
      // ── 会话行标题跑马灯（r107，用户 2026-12-08「能不能关掉这个跑马灯的效果」）──
      //   false = 悬停时标题不再滚动：既不禁用宿主 useHoverMarquee 的前提（enter 照旧），
      //   而是在 CSS 层把 `[data-marquee]` 的动画/遮罩/裁剪还原成普通省略号，并且本插件
      //   的 scrollLeft 兜底跑马灯（navPrevMarqueeStart）也直接不启动。
      //   true  = 恢复 r101 的行为（宿主 CSS 跑马灯 + 自研兜底）。
      marquee: false,
      // ── 侧栏开合/拖拽期间的 :has() 静默窗口（r113b）──
      //   true = 轨道动画/拖拽的几百毫秒里把 :has() 规则临时从 CSSOM 摘下，结束原样插回。
      //   实测右栏展开窗口 UpdateLayoutTree 399–440ms → 113–219ms。false = 旧行为。
      sidebarQuiet: true,
      // ── 交互期的 :has() 静默（r113f，2026-12-09 用户选定）──
      //   true = 滚轮/按键等交互期间沿用同一套摘除窗口：活动期间续期，停手 1.4s 后一次性恢复。
      //   依据：页面还有 :has() 时每次 DOM 变更约 47.5ms，摘光后约 0.55ms（历史实测）。
      //   默认关；`__dshMotion.set({quietAll:true})` 打开。pointerdown 刻意不触发（见 NOTES）。
      quietAll: false,
      alphaGain: 1,       // 仅 window 档：玻璃不透明度倍率（1 = 完全跟随 --we-settings-window-alpha）
      // ── 运行中会话的「降级纯色底」不透明度（r62，用户要求「独立选项 + 较大范围」）──
      //   null = 还没在本页调过 ⇒ 沿用 dsh-paint-budget 自己的 tintAlpha（老配置不丢）；
      //   一旦拖过滑杆就以此值为准，并在挂载时反推给 paint-budget（它只负责把值写进
      //   CSS 变量 --dsh-ppb-tint-alpha，不参与决策）。
      //   ⚠ 与壁纸的「玻璃透明度」**无关**：壁纸只提供玻璃色（--we-surface-tint-*），
      //     浓淡完全由这一个 0–1 标量决定 —— 0 = 全透明，1 = 实心色块。
      degradeAlpha: null,
      // ── 入场：直接采用 Apple SwiftUI 弹簧的**同一组参数** ──
      //   spring(response:dampingFraction:)  ω = 2π/response，ζ = dampingFraction
      //   时长不再手填，由弹簧的稳定时间算出（手填一个和弹簧不匹配的时长 = 曲线被截断/拉平）。
      // ⚠ 几何：iOS 26 的菜单**不是 uniform scale**。逐帧提取 Apple WWDC25 官方演示（§docs/
      //   ios26-liquid-glass-motion-research.md）看到的是：从触发控件位置生出一个 ~30px 的
      //   近圆气泡 → 长大 → 中途把形状松弛成圆角矩形，**圆角独立插值**，而**文字从不被缩放**。
      //   所以这里用 clip-path: inset(... round ...) 做真实 rect morph；scale 只留作附加手感。
      // ⚠ 用户 2026-09-13 追加要求：弹窗要「从按钮里出来（有位移）」+「有扭曲」。
      //   纯 clip morph 只有「展开」没有「位移」，也没有液体形变 —— 这里补上两者。
      from: 0.90,         // 起始缩放（配合 warp 做非等比，就是「扭曲」）
      warp: 0.26,         // 扭曲强度 0–0.5：横向比纵向多压 (1-warp)，长出时是各向异性形变 = 液体感
      lift: 18,           // 起始位移 px，方向朝触发按钮（贴边锚点 ⇒ 从里面升起来）
      bubble: 34,         // 起始气泡直径 px（以锚点为中心的小圆）
      // ⚠ 2026-09-13 用户第二次否掉观感：「还是没有 iOS 那般 q 弹，需要强化」。
      //   过冲量 = exp(-πζ/√(1-ζ²))：ζ=1.0 → 0%（第一版，物理正确但当当的没弹性）、
      //   ζ=0.58 → 10.7%（现值）、ζ=0.5 → 16.3%。iOS `.bouncy` 的 bounce=0.3 ⇒ ζ=0.7 ≈ 4.6%。
      //   ⚠ 但要诚实记一笔：§docs/ios26-liquid-glass-motion-research.md §3 的逐帧证据里
      //     **看不到 classic squash-and-stretch 的反向挤压**（iOS 是「圆→扁」的单向形变）。
      //     所以「q 弹」是用户要的手感、不是 iOS 的实际规格 —— 因此它必须是可调的：
      //     ζ 滑杆 0.5–1.0，随时能退回物理正确的 0 过冲。
      //   ζ<1 的过冲落在哪：`transform: scale()` 会**超过 1**（弹一下再收回来）——这就是「q 弹」；
      //   而 `clip-path` 的过冲只会伸到盒子外，**视觉上什么都没有**，反而会在欠冲段把阴影
      //   一闪一闪地露出来 ⇒ clip 单独用**截顶到 1** 的曲线（见 springCurve 的 clampAt1）。
      response: 280,      // ms（Apple `spring(response:)`；`.smooth/.snappy/.bouncy` 预设都是 0.5s）
      // ── q 弹程度：两个字段必须成对，见 syncSpring() ──
      //   overshoot = 过冲百分比（**用户直接调的那一个**），damping = Apple 的 dampingFraction。
      //   二者是同一个自由度的两种说法：O = exp(-πζ/√(1-ζ²))。用百分比当旋钮更好用
      //   —— 「0% = 物理正确但没弹性、10.7% = 默认、25% = 很蹦」比 ζ 的 0.58 直观得多。
      //   ⚠ 2026-09-13 用户点名要求「过冲参数要可调整」⇒ 把 ζ 滑杆换成过冲(%)滑杆，
      //     范围 0–25%（原来 ζ 0.5–1.0 只能到 16%）。set({damping}) 仍兼容（自动反解）。
      overshoot: 10.69,   // %（与下面的 damping 0.58 严格对应）
      damping: 0.58,      // dampingFraction。0.58 + response 280 ⇒ 过冲 10.7%、实际时长 438ms
                          //（WWDC25 逐帧量到的 iOS 26 菜单入场总时长就是 430–500ms）。
      // 系统开了「减少动效」时，本插件的**全部几何**（位移/扭曲/缩放/弹簧/气泡）都会让路，
      // 只剩 120ms 淡入 —— 这是有意为之的无障碍降级。但它有个副作用：材质照常变，
      // 几何一动不动，看起来就像「参数改了没反应」。所以给一个显式覆盖开关。
      forceMotion: false,
      // ── 并行动画预算（2026-10-21 性能优化）──────────────────────────────
      //  用户报「动效很容易卡顿」，要求限制并行动画数量。这里对**真正跑 clip morph +
      //  阴影代理**的那一档设硬上限（full 档每帧都要重采样 backdrop-filter，成本随
      //  「同时在播 × 面积」上涨）。超预算的浮层**不排队**（排队 = 晚入场 = 看得见
      //  的位置跳动），改播 only-opacity 的 cheap 档：同帧出现、合成器动画、
      //  零 backdrop 重采样；材质完全不变。cf. .probe/motion-jank-baseline.mjs
      maxAnim: 5,
      //  消失动效（r67）：**只有**「气泡 morph（clip-path + 阴影代理）」这一档是每帧重绘的，
      //  才吃 maxExit 硬预算；超预算不再「直接消失」，而是降级为纯 opacity 淡出（见 exitCheap）。
      maxExit: 3,
      exitCheap: 6,       // 纯淡出/位移档（合成器动画）并发上限：远距下沉、遮罩层拆件、大面板、
                          //   以及超 maxExit 预算后降级的 morph —— 成本与入场 cheap 档同级，故给更高并发。
      exitReuse: true,    // r67：退场鬼影默认**复用被删的原节点**（省 deep clone + 逐后代盖章）。
                          //   设 false 回退旧的 cloneNode 路径（A/B 取证用，勿在文档里宣传）。
      // ── 流式/高负载自适应降级（2026-10-21 第二轮）────────────────────────
      //  用户报「会话内容更新时（agent 正在思考/执行、消息刷新）弹窗动效明显卡顿」。
      //  流式期间应用层 React commit / 布局 / 绘制会持续占用主线程，而 clip-path morph
      //  是**非合成器**动画（每帧重画裁剪区域），一遇长任务就停顿；阴影代理/退出克隆还会
      //  再叠一层复制与绘制。这里在检测到压力时自动降级为合成器友好的 cheap（只 opacity）
      //  并跳过代理/克隆；压力消失自动恢复液态形变。不改变材质。
      busyGuard: true,
      // ── 仅透镜档（refract / ios26）有效 ──
      disp: 1.15,         // 折射强度倍率
      blur: 0.6,          // ⚠ 必须极小：模糊会先把可被位移的高频细节抹平
      sat: 1.8,
      tint: 0.46,
      aberration: 2,      // 色散强度
      glassMode: "lens",  // 透镜档内部：aberration = 三通道色散；lens = 2 原语精简
      // ios26 档的镜面边缘光强度（0 = 只折射不发光）。0.3 是 glisse 在 iOS 26.1
      // 3× 截图上量到的浅色页数值；暗色页按同一比例降到约 0.13（内部 ×0.43）。
      rim: 0.3
    };

    let cfg = Object.assign({}, DEFAULTS);
    try { Object.assign(cfg, JSON.parse(localStorage.getItem(CFG_KEY) || "{}")); } catch (e) { }
    // 兼容旧配置：老版本只存了 damping，没有 overshoot
    if (!isFinite(cfg.overshoot)) cfg.overshoot = +overshootForZeta(cfg.damping).toFixed(2);
    function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { } }

    const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
    const clamp01 = (v) => Math.max(0, Math.min(1, v));

    // ──────────────────────────────────────────────────────────────────────────
    //  ① 真弹簧 → CSS `linear()` 缓动
    //
    //     阻尼谐振子：u(t) = e^(-ζωt)·( cos(ω_d t) + (ζω/ω_d)·sin(ω_d t) )，u(0)=1、u(∞)=0
    //     进度 e(t) = 1 - u(t)：e(0)=0、随着 u 穿负而 e>1（这就是过冲）。
    //
    //     ⚠ 为什么不再用「采样成 26 个关键帧 + linear 计时」：
    //       那种写法把曲线切成 26 段直线，每段约 15ms，速度在段界处是**不连续**的
    //       —— 60Hz 下勉强看不出，120Hz 或帧间隔抖动时就是可见的「台阶感」。
    //       `linear()` 是**一个**缓动函数，由浏览器（合成器）按帧求值，
    //       任意刷新率下都是连续曲线，且只占用一条 animation 声明。
    // ──────────────────────────────────────────────────────────────────────────
    function springCurve(responseMs, zeta, N, clampAt1) {
      const sp = springSampler(responseMs, zeta);
      // clampAt1：给 clip-path 用的「截顶」版本 —— 过冲与欠冲都压到 1。
      // 理由见 DEFAULTS 注释：clip 的过冲没有视觉意义，而欠冲会让被裁掉的外阴影一闪一闪。
      // ⚠ r50：必须是**单调不减**（cumulative max）。旧版只做 min(1,v)：弹簧峰后回落到 <1 时
      //   裁剪盒会重新缩回 ~0.5px（面板已铺满又缩一下、四个角跟着回缩再复原），用户报的
      //   「四个角的问题」就是它。单调化后 clip 一旦到 1 就永久保持，角不再抖。
      let monoClip = 0;
      const f = clampAt1
        ? ((v) => { monoClip = Math.max(monoClip, Math.min(1, v)); return monoClip; })
        : ((v) => v);
      const pts = [];
      for (let i = 0; i <= N; i++) pts.push(i === 0 ? 0 : i === N ? 1 : +f(sp.x((i / N) * sp.settle)).toFixed(4));
      return { easing: "linear(" + pts.join(",") + ")", durationMs: Math.round(sp.settle * 1000), overshootPct: Math.round((sp.peak - 1) * 10000) / 100, zeta: sp.zeta };
    }

    // 弹簧采样器：`springCurve`（面板的两条动画）与 `shadeKeyframes`（阴影代理的复合曲线）
    // **必须**共用同一个解析式 —— 两条路径算出不同的弹簧，代理就会与面板脱节（第五轮的真实故障）。
    function springSampler(responseMs, zeta) {
      const response = Math.max(0.08, num(responseMs, 350) / 1000);
      const z = Math.max(0.35, Math.min(1.2, num(zeta, 0.85)));
      const omega = (2 * Math.PI) / response;
      const wd = omega * Math.sqrt(Math.max(1e-9, 1 - z * z));
      const x = (t) => 1 - Math.exp(-z * omega * t) * (Math.cos(wd * t) + (z * omega / wd) * Math.sin(wd * t));
      // 稳定时间 = **最后一次**偏离 1 超过 0.2% 之后（不是第一次接近 1）
      let last = response, peak = 0;
      for (let t = 0; t < 8; t += 0.002) { const v = x(t); if (v > peak) peak = v; if (Math.abs(v - 1) >= 0.002) last = t; }
      return { x, settle: last + 0.002, zeta: z, peak };
    }

    // ── 阴影代理的关键帧：把「transform × clip」的**乘积**烘成逐帧值（第六轮）──
    //   为什么不能用一条缓动：可见轮廓 = M(t)(C(t))，其中
    //     · M(t) = 面板的 transform（原始弹簧，含过冲）
    //     · C(t) = 裁剪盒（截顶弹簧，从气泡长到整盒）
    //   代理的盒子取面板盒 B，要渲染成同一轮廓就要 P(t)(B) = M(t)(C(t))，即
    //     K(t) = S(t)·k(t)、t_vec(t) = d(t) + S(t)·(C(t) − A) + A·K(t)
    //   这两条都是**两个弹簧的乘积**，而且 t_vec 可以「起点 0 → 中间鼓起来 → 终点 0」——
    //   任何单条缓动都表达不了（缓动只做 from→to 的线性映射，from=to=0 就恒为 0）。
    //   实测：喂原始弹簧 → 代理最大外溢 **30.6px**；改喂拟合的复合缓动仍有最坏 10px（极端档）。
    //   所以这里直接按解析式烘 N+1 个关键帧、段间 linear —— 逐帧值就是真值本身，误差只剩
    //   弦长误差（N=32 / 438ms 时 <0.5px，落在一团模糊阴影里完全不可见）。
    function shadeKeyframes(g) {
      // ⚠ 弹簧参数必须来自 `g`（打标时定格的），不能现读 cfg：悬浮提示用的是**另一条**
      //   短弹簧（TIP_RESPONSE），代理若照菜单那条算，相位一对不上就又出圈。
      const sp = springSampler(g.resp, g.zeta);
      const eT = (t) => sp.x(t);                    // 面板 transform 的进度（含过冲）
      // ⚠ r50：与 springCurve(clampAt1) 完全同源 —— 单调不减；否则代理轮廓会在动画尾部抖一下
      let ecMono = 0;
      const eC = (t) => { const v = Math.min(1, sp.x(t)); if (v > ecMono) ecMono = v; return ecMono; };  // clip 的进度（单调，防尾部回缩）
      const sx = (t) => g.sx0 + (1 - g.sx0) * eT(t);
      const sy = (t) => g.sy0 + (1 - g.sy0) * eT(t);
      const kx = (t) => g.k0x + (1 - g.k0x) * eC(t);
      const ky = (t) => g.k0y + (1 - g.k0y) * eC(t);
      const cx = (t) => g.bx * (1 - eC(t)), cy = (t) => g.by * (1 - eC(t));
      const N = 32, kf = [];
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * sp.settle;
        const KX = sx(t) * kx(t), KY = sy(t) * ky(t);
        const TX = g.dx * (1 - eT(t)) + sx(t) * (cx(t) - g.ax) + g.ax * KX;
        const TY = g.dy * (1 - eT(t)) + sy(t) * (cy(t) - g.ay) + g.ay * KY;
        // ⚠ 2026-10-21：**不再逐帧插值 border-radius**。半径每帧变 ⇒ 代理每帧都要重画
        //   圆角路径（非合成器属性），32 帧 × 每个浮层；而代理画的是**一团模糊外阴影**，
        //   半径差几像素完全不可见（transform 的 scale 本来就会把静态圆角一起缩放）。
        //   只烘焙 transform 后，这条 WAAPI 全程走合成器。
        kf.push({
          offset: +(i / N).toFixed(5),
          transform: "translate3d(" + TX.toFixed(2) + "px," + TY.toFixed(2) + "px,0) scale("
            + KX.toFixed(5) + "," + KY.toFixed(5) + ")"
        });
      }
      kf[N] = { offset: 1, transform: "none" };
      return { keyframes: kf, durationMs: Math.round(sp.settle * 1000) };
    }

    // ── 过冲(%) ⇄ dampingFraction 的互解 ────────────────────────────────────────
    //   O = exp(-πζ/√(1-ζ²))、反解 ζ = -ln(O)/√(π² + ln²O)。
    //   两个方向都只依赖这一个自由度，所以 `overshoot` 与 `damping` 必须**成对**维护：
    //   用户给哪个就用哪个当输入，另一个现算 —— 绝不允许两个字段各自漂移。
    //   否则「滑杆显示 10.7% 而实际跑的是别的 ζ」这种鬼故事就会出现。
    function overshootForZeta(z) {
      const zz = Math.max(0, Math.min(1, num(z, 0.58)));
      if (zz >= 1) return 0;
      const d = Math.sqrt(Math.max(1e-12, 1 - zz * zz));
      return Math.exp(-Math.PI * zz / d) * 100;
    }
    function zetaForOvershoot(o) {
      const p = Math.max(0, Math.min(40, num(o, 10.69)));
      if (p <= 0.01) return 1;                       // 0% ⇒ 临界阻尼
      const L = Math.log(p / 100);
      return -L / Math.sqrt(Math.PI * Math.PI + L * L);
    }
    // patch 里显式给了哪一边就以哪一边为准；两边都给（「恢复默认」）则原样采纳，不反解。
    function syncSpring(patch) {
      if (!patch) return;
      const hasO = "overshoot" in patch, hasD = "damping" in patch;
      if (hasO && !hasD) cfg.damping = +zetaForOvershoot(cfg.overshoot).toFixed(4);
      else if (hasD && !hasO) cfg.overshoot = +overshootForZeta(cfg.damping).toFixed(2);
      if (!isFinite(cfg.overshoot)) cfg.overshoot = +overshootForZeta(cfg.damping).toFixed(2);
      if (!isFinite(cfg.damping)) cfg.damping = +zetaForOvershoot(cfg.overshoot).toFixed(4);
    }

    // 一个浮层这一代用的弹簧：菜单/列表走用户那组；悬浮提示走短档（见 TIP_RESPONSE）。
    // ⚠ 面板的 CSS 关键帧、代理的烘焙关键帧、stats 三处都必须从这里取，不能各读各的。
    function springPair(kind) {
      return kind === KIND_TIP
        ? { resp: TIP_RESPONSE, zeta: TIP_ZETA }
        : { resp: cfg.response, zeta: cfg.damping };
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ①b 阴影代理：把「外阴影」从被 clip 的面板搬到旁边一个不裁切的兄弟元素上
    //
    //     问题（用户 2026-09-13 报）：`clip-path` 会把元素**自己的外阴影一起裁掉**，
    //     而入场期间裁剪盒始终 ≤ 面板盒 ⇒ 阴影在整个入场过程里都是不可见的，
    //     直到动画结束 clip 被撤掉才「啪」地出现。用户的原话：「弹窗完全出现之后才会
    //     给后面的背景加上阴影，表示窗口上下级关系的阴影不是实时渲染的」。
    //
    //     做法：mark() 时算好「面板盒 → 起始气泡盒」的仿射变换，动画一开始就把外阴影
    //     复制到一个 `position:fixed`、与面板同盒同 z-index、DOM 上紧挨在面板前面的
    //     兄弟元素上，让它按同一条弹簧曲线从气泡长成整块 —— 阴影因此是**实时**的。
    //     面板自己的阴影全程被 clip 裁着（不可见），动画一结束代理即撤、阴影由面板接管
    //     （两者同值同盒，交接那一帧看不出差别）。
    //
    //     ⚠ 只复制**外层**阴影层（丢掉 `inset` 层）：代理是透明盒子，inset 阴影会在
    //       面板半透明玻璃底下透出来 = 平白多一道内描边。
    //     ⚠ 代理只做 `transform`（合成器动画），不逐帧改 left/top/width/height
    //       —— 后者每帧都要重排。
    // ──────────────────────────────────────────────────────────────────────────
    const shadeInfo = new WeakMap();   // 面板 → { r, tx, ty, kx, ky, origin, shadow }
    const shades = new WeakMap();      // 面板 → 代理元素
    let shadesAlive = 0;

    function splitShadow(s) {
      const out = []; let d = 0, cur = "";
      for (const ch of s) { if (ch === "(") d++; else if (ch === ")") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; }
      out.push(cur);
      return out.map((x) => x.trim()).filter(Boolean);
    }
    // ⚠ `inset` 在 Chrome 的**计算值**里是被规范化到**末尾**的：
    //   `rgba(255,255,255,.22) 0px 1px 0px 0px inset` —— 不能只判开头（第一版就栽在这，
    //   结果把两圈内高光也画到了代理上，会从半透明面板底下透出来）。
    const outerShadow = (s) => (!s || s === "none") ? "" : splitShadow(s).filter((l) => !/\binset\b/i.test(l)).join(", ");

    // 撤代理：`deferred` 时延后一帧。动画结束那一帧面板自己的阴影随 clip 一起回来，
    // 延后一帧 ⇒ 中间不会出现「两个都没有」的空帧（两者同值同盒，重叠也看不出来）。
    function removeShade(el, deferred) {
      const p = shades.get(el);
      if (!p) return;
      shades.delete(el);
      if (shadesAlive > 0) shadesAlive--;
      const kill = () => { try { p.remove(); } catch (e) { } };
      if (deferred) { try { requestAnimationFrame(kill); return; } catch (e) { } }
      kill();
    }

    // r65（性能）：`position:fixed` + 祖先链无「fixed 包含块创建者」时，代理写入的 left/top
    //   就是它的视口矩形（fixed 的包含块 = 视口）⇒ 插入后那次 `p.getBoundingClientRect()`
    //   补偿**可证明是 no-op**。而这次测量会强制整页布局：实测单个浮层 33–60ms（headless，
    //   并行动画 5 个合计 ≈272ms），是并行入场时最大的单笔主线程开销。
    //   ⇒ 安全情形跳过测量；不安全情形（面板自身 absolute/sticky，或祖先带
    //   transform/translate/rotate/scale/filter/backdrop-filter/perspective/contain/
    //   container-type/will-change/content-visibility:auto）保留原补偿路径 —— 落点逐像素不变。
    //   祖先判定按节点缓存 1s（与 unrootAncestors 同口径），连续入场命中零 gCS。
    const CB_CACHE = new WeakMap();   // 祖先节点 → { t, v }：v = 该节点自身**不**创建 fixed 包含块
    const CB_TTL = 1000;
    function selfMakesFixedCB(cs) {
      const notNone = (v) => v !== undefined && v !== "none";
      if (notNone(cs.transform) || notNone(cs.translate) || notNone(cs.rotate) || notNone(cs.scale)) return true;
      if (notNone(cs.filter) || notNone(cs.backdropFilter) || notNone(cs.webkitBackdropFilter) || notNone(cs.perspective)) return true;
      try {
        const c = cs.contain;
        if (c && c !== "none" && /(^|\s)(layout|paint|strict|content)(\s|$)/.test(c)) return true;
      } catch (e) { }
      try { if (cs.containerType !== undefined && cs.containerType !== "normal") return true; } catch (e) { }
      try { if (cs.contentVisibility === "auto") return true; } catch (e) { }
      try {
        const w = cs.willChange;
        if (w && w !== "auto" && /(^|,)\s*(transform|translate|rotate|scale|filter|backdrop-filter|perspective)\b/i.test(w)) return true;
      } catch (e) { }
      return false;
    }
    function fixedCbFree(start) {
      const t = performance.now();
      for (let n = start; n && n.nodeType === 1; n = n.parentElement) {
        let rec = CB_CACHE.get(n);
        if (!rec || t - rec.t > CB_TTL) {
          let v = false;
          try { v = !selfMakesFixedCB(getComputedStyle(n)); } catch (e) { v = false; }
          rec = { t: t, v: v };
          CB_CACHE.set(n, rec);
        }
        if (!rec.v) return false;
        if (n === document.documentElement) return true;
      }
      return false;   // 链被截断（shadow root 等）⇒ 走测量路径，稳妥优先
    }

    // ── r66-perf：代理「先量后插 + 同帧批量」────────────────────────────────
    //  并行动画（同帧多个浮层入场）时，每个 animationstart 里插入代理都会让布局失效；
    //  下一个浮层的 handler 里读 getAnimations()/gCS 就把这次失效**同步 flush** 掉
    //  （实测每个浮层 40–60ms，5 个 ≈200–300ms，是并行入场最大的主线程开销）。
    //  ⇒ 把「测量 + 插入」都延后到一个 rAF：先对整批做测量（DOM 未变 ⇒ 无失效），
    //    再整批插入、整批起动画 ⇒ 一批只产生一次布局失效，且落在下一帧正常的
    //    样式/布局阶段（本来就要做，不多花钱）。
    //  ⚠ 视觉代价：代理比面板晚 ≤1 帧进入 DOM。逐帧采样（.probe/verify-r65-batch-visual.mjs）
    //    显示基线在首帧同样没有代理（animationstart 处理器被长任务推迟），批量版没有
    //    增加「面板已动而代理缺席」的绘制帧。
    const pendingShadeEls = [];
    let pendingShadeRaf = 0;
    function queueShade(el) {
      if (!el || shades.get(el) || !shadeInfo.has(el)) return;
      if (pendingShadeEls.indexOf(el) >= 0) return;
      pendingShadeEls.push(el);
      if (!pendingShadeRaf) {
        try { pendingShadeRaf = requestAnimationFrame(runShadeBatch); } catch (e) { pendingShadeRaf = 0; }
      }
    }
    function runShadeBatch() {
      pendingShadeRaf = 0;
      const els = pendingShadeEls.splice(0);
      const items = [];
      for (let i = 0; i < els.length; i++) {
        const it = prepareShade(els[i]);
        if (it) items.push(it);
      }
      commitShades(items);
    }
    // 测量阶段（不碰 DOM 树）：建 detach 代理、写静态样式、算关键帧/相位。
    // 相位读真实 currentTime，**不能**用 animationstart 的 event.timeStamp 推：
    //   实测 event.timeStamp 是「事件派发时刻」而不是动画起点（startTime=234.5 /
    //   timeStamp=253 / handler 内 currentTime=16.6），忙时派发晚 ~190ms ⇒ 阴影会
    //   整整落后一两百毫秒（视觉可辨，已否决）。读 currentTime 会 flush 一次样式，
    //   所以必须排在插入之前（整批测量完才插入）。
    function prepareShade(el) {
      if (shades.get(el)) return null;
      const g = shadeInfo.get(el);
      if (!g || !g.shadow || !g.r.width || !g.r.height || !el.isConnected || !el.parentNode) return null;
      let p = null;
      try {
        // r79：阴影代理必须用 <span>，不能用 <div>。
        // wallpaper 1.4.3 给 HoverCard 补霜的新规则是 `[role="dialog"] > div`
        // 无差别命中直接子 div；代理是透明阴影壳，被涂成玻璃后会变成
        // 面板内缩 6px 的第二张玻璃卡（子智能体目录等无 aria-modal 的
        // role=dialog 弹窗）。span 不匹配 `> div`，且绝对定位后照样 blockify。
        p = document.createElement("span");
        p.setAttribute(SHADE_ATTR, "");
        const st = p.style;
        // ⚠ 定位方案与坐标系必须跟面板完全一致：抄面板自己的 position（兄弟节点 ⇒ 包含块相同）。
        //   r65d：position / zIndex 用 mark() 定格在 shadeInfo 里的值（那一拍 layout 干净），
        //   这里再读 computed style 会强制 style/layout flush。
        let shadePos = g.pos, shadeZ = g.z;
        if (shadePos === undefined) {
          try { const c0 = getComputedStyle(el); shadePos = c0.position; shadeZ = c0.zIndex; } catch (e) { }
        }
        shadePos = (shadePos === "absolute" || shadePos === "sticky") ? shadePos : "fixed";
        st.position = shadePos;
        st.left = g.r.left.toFixed(2) + "px";
        st.top = g.r.top.toFixed(2) + "px";
        st.width = g.r.width.toFixed(2) + "px";
        st.height = g.r.height.toFixed(2) + "px";
        st.borderRadius = g.r1;                 // 固定终值圆角（WAAPI 只烘 transform，不逐帧插值半径）
        st.boxShadow = g.shadow;
        st.pointerEvents = "none";
        st.transformOrigin = g.origin;
        if (shadeZ && shadeZ !== "auto") st.zIndex = shadeZ;
        // 安全判定在插入之前做：fixed + 祖先链无 fixed 包含块创建者 ⇒ 落点恒等于写入值，
        // 插入后那次 gBCR 补偿可证明是 no-op（r65 fast path，慢路径在 commit 里保留）。
        const shadeFast = shadePos === "fixed" && fixedCbFree(el.parentNode);
        const SE = shadeKeyframes(g);
        let lag = 0;
        try {
          const list = el.getAnimations ? el.getAnimations() : [];
          for (let i = 0; i < list.length; i++) {
            if (list[i].animationName === "dshm-glass-clip" && typeof list[i].currentTime === "number") { lag = list[i].currentTime; break; }
          }
        } catch (e) { }
        return { el: el, p: p, g: g, st: st, shadeFast: shadeFast, SE: SE, lag: lag };
      } catch (e) { if (p) { try { p.remove(); } catch (e2) { } } return null; }
    }
    // 落盘阶段：整批插入 → 整批慢路径补偿（一次 flush 覆盖全部）→ 整批起动画/登记。
    function commitShades(items) {
      if (!items.length) return;
      const placed = [];
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        // 排队期间可能已被 unmark/卸载 ⇒ 不再插入，避免留下孤儿代理
        if (shades.get(it.el) || !it.el.isConnected || !it.el.parentNode || !it.el.hasAttribute(ATTR_MARK)) {
          try { it.p.remove(); } catch (e) { }
          continue;
        }
        try { it.el.parentNode.insertBefore(it.p, it.el); placed.push(it); } catch (e) { try { it.p.remove(); } catch (e2) { } }
      }
      if (!placed.length) return;
      for (let i = 0; i < placed.length; i++) {
        const it = placed[i];
        if (it.shadeFast) continue;
        try {
          const pr = it.p.getBoundingClientRect();
          const dx = it.g.r.left - pr.left, dy = it.g.r.top - pr.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            it.st.left = (parseFloat(it.st.left) + dx).toFixed(2) + "px";
            it.st.top = (parseFloat(it.st.top) + dy).toFixed(2) + "px";
          }
        } catch (e) { }
      }
      for (let i = 0; i < placed.length; i++) {
        const it = placed[i];
        if (typeof it.p.animate === "function") {
          try { it.p.animate(it.SE.keyframes, { duration: it.SE.durationMs, easing: "linear", fill: "backwards", delay: -it.lag }); } catch (e) { }
        }
        shades.set(it.el, it.p);
        shadesAlive++;
      }
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ② 实验档：SDF 位移图（圆角矩形 → 朝中心的径向收缩 → RGBA 位移场）
    //
    //     ⚠ 默认**不启用**。实测它在真机（浏览器所在的那台鸿蒙 PC）上入场期间
    //       会掉帧：位移图 + 三次 feDisplacementMap + 色彩矩阵每帧都要重跑，
    //       且弹窗一出现就要同步跑一次 canvas 生成，正好卡在动画第一帧上。
    //       用户 2026-09-13 判定「太差」，改为默认走 wallpaper 同源材质。
    // ──────────────────────────────────────────────────────────────────────────
    function buildMap(W, H, radius) {
      const q = Math.max(1, Math.round(Math.max(W, H) / 128)); // 降采样：位移图本身是平滑场
      const mw = Math.max(8, Math.ceil(W / q));
      const mh = Math.max(8, Math.ceil(H / q));
      const r = Math.max(1, Math.min(radius / q, Math.min(mw, mh) / 2 - 0.5));

      const c = document.createElement("canvas");
      c.width = mw; c.height = mh;
      const cx = c.getContext("2d");
      const img = cx.createImageData(mw, mh);
      const raw = new Float32Array(mw * mh * 2);

      // 透镜模型（对齐 shuding/liquid-glass + rdev/liquid-glass-react 的公开实现）：
      // 「朝中心的径向收缩」——每个像素从更靠中心的位置采样，越靠边收得越多 ⇒ 边缘放大。
      // 过渡用 smoothstep 铺到很宽的一条带上（不是窄带里的 t²），这是像不像透镜的关键。
      const hw = mw / 2, hh = mh / 2;
      const band = Math.max(3, Math.min(hw, hh) * 0.30);
      const sdf = (x, y) => {
        const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r);
        return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
      };
      let maxAbs = 1e-6, k = 0;
      for (let y = 0; y < mh; y++) {
        for (let x = 0; x < mw; x++) {
          const ix = x + 0.5 - hw, iy = y + 0.5 - hh;
          let t = 1 + sdf(ix, iy) / band;
          t = t < 0 ? 0 : (t > 1 ? 1 : t);
          t = t * t * (3 - 2 * t);                  // smoothstep
          const dx = -ix * t, dy = -iy * t;         // 朝中心收缩
          if (Math.abs(dx) > maxAbs) maxAbs = Math.abs(dx);
          if (Math.abs(dy) > maxAbs) maxAbs = Math.abs(dy);
          raw[k++] = dx; raw[k++] = dy;
        }
      }
      let j = 0;
      for (let i = 0; i < img.data.length; i += 4) {
        img.data[i] = (raw[j++] / maxAbs) * 127.5 + 127.5;      // R = 横向位移
        const g = (raw[j++] / maxAbs) * 127.5 + 127.5;          // G = 纵向位移
        img.data[i + 1] = g;
        img.data[i + 2] = g;                                    // B 同 G：对齐 yChannelSelector="B"
        img.data[i + 3] = 255;
      }
      cx.putImageData(img, 0, 0);
      return { url: c.toDataURL(), mw: mw, mh: mh };
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ②b iOS 26 弹窗透镜（借鉴 0kzh/glisse，MIT License，© 2026 Kelvin Zhang）
    //
    //     glisse 把 iOS 26.1 的玻璃逐帧量过，这里只搬与弹窗材质有关的静态部分：
    //      ① 边缘不是「朝中心收缩」，而是像光穿过一圈圆角斜面（bezel）：
    //         沿边缘法线、越靠边折得越多，按 Snell 定律（n=1.5）随 squircle
    //         表面斜率衰减；过渡带约 0.3 个短边宽、最多 36px；
    //      ② 玻璃边缘有一道 1.22px 镜面高光 + 0.5px 描边（左上受光）；
    //      ③ 过渡带之外完全不动 —— 位移图里必须精确是 128，否则整块内容被推移。
    //     原实现是 React + WebGL/SVG 混合，这里只保留 CSS 弹窗用得上的 2D 路径。
    // ──────────────────────────────────────────────────────────────────────────
    // 斜面折射率表：射线穿过 squircle 表面、按 n=1.5 折射后，落在更里面的位置。
    const BEZEL = (() => {
      const samples = new Float32Array(256);
      let most = 0;
      for (let i = 0; i < samples.length; i++) {
        const t = Math.max(0.004, i / (samples.length - 1));
        const surface = Math.pow(1 - Math.pow(1 - t, 4), 0.25);
        const incident = Math.atan(Math.pow(1 - t, 3) / Math.pow(surface, 3));
        const refracted = Math.asin(Math.sin(incident) / 1.5);
        samples[i] = Math.tan(incident - refracted) * (0.6 + surface);
        most = Math.max(most, samples[i]);
      }
      for (let i = 0; i < samples.length; i++) samples[i] /= most;
      return samples;
    })();
    function bezelAt(t) {
      const at = Math.max(0, Math.min(1, t)) * (BEZEL.length - 1);
      const lo = Math.floor(at), a = BEZEL[lo];
      return a + (BEZEL[Math.min(lo + 1, BEZEL.length - 1)] - a) * (at - lo);
    }
    // 圆角矩形的距离场与向外法线（x/y 是相对中心的本地像素）。
    function edgeAt(x, y, hw, hh, r, out) {
      const qx = Math.abs(x) - hw + r;
      const qy = Math.abs(y) - hh + r;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        out.d = len - r; out.x = qx / len; out.y = qy / len;
      } else if (qx > qy) { out.d = qx - r; out.x = 1; out.y = 0; }
      else { out.d = qy - r; out.x = 0; out.y = 1; }
      return out;
    }
    // 位移图：R = 横向、G/B = 纵向（128 = 不动）。maxBend 是元素像素里的最大位移，
    // 供滤镜 scale = 2 × maxBend 使用（feDisplacementMap 把通道值当 ±0.5 用）。
    function bezelMap(W, H, radius) {
      const q = Math.max(1, Math.round(Math.max(W, H) / 160));   // 平滑场，降采样
      const mw = Math.max(8, Math.ceil(W / q)), mh = Math.max(8, Math.ceil(H / q));
      const hw = mw / 2, hh = mh / 2;
      const rr = Math.max(0, Math.min(radius / q, Math.min(hw, hh) - 0.01));
      const depth = Math.min(Math.min(W, H) * 0.3, 36) / q;      // 过渡带（图内 px）
      const maxBend = Math.min(Math.min(W, H) * 0.3, 24);        // 最大位移（元素 px）
      const c = document.createElement("canvas");
      c.width = mw; c.height = mh;
      const cx = c.getContext("2d");
      const img = cx.createImageData(mw, mh);
      const at = { d: 0, x: 0, y: 0 };
      for (let row = 0; row < mh; row++) {
        const y = row + 0.5 - hh;
        for (let col = 0; col < mw; col++) {
          const x = col + 0.5 - hw;
          edgeAt(x, y, hw, hh, rr, at);
          let dx = 0, dy = 0;
          const inside = -at.d;
          if (at.d < -0.5 && inside < depth) {
            const amt = bezelAt(inside / depth);
            dx = -Math.sign(x || 1) * at.x * amt;
            dy = -Math.sign(y || 1) * at.y * amt;
          }
          const i = (row * mw + col) * 4;
          img.data[i] = Math.round(dx * 127.5 + 127.5);
          img.data[i + 1] = Math.round(dy * 127.5 + 127.5);
          img.data[i + 2] = img.data[i + 1];   // B 同 G：兼容 yChannelSelector="B"
          img.data[i + 3] = 255;
        }
      }
      cx.putImageData(img, 0, 0);
      return { url: c.toDataURL(), mw: mw, mh: mh, maxBend: maxBend };
    }

    // 镜面边缘光：沿边缘 1.22px 的白线（左上受光）+ 0.5px 描边，画成带 alpha 的
    // PNG，作为弹窗自己的 background-image 铺在底色之上、内容之下。
    const RIM_W = 1.22, RIM_EDGE = 0.5;
    const rimCache = new Map();
    function rimPicture(W, H, radius, shine, edgeRGBA, widthScale) {
      const density = Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(600000 / Math.max(1, W * H))));
      const ws = widthScale === undefined ? 1 : Math.max(0.1, Math.min(2, +widthScale));
      const rw = RIM_W * ws, re = RIM_EDGE * ws;
      const key = [Math.round(W), Math.round(H), Math.round(radius * 10), shine.toFixed(3),
        edgeRGBA.join(","), density.toFixed(2), ws.toFixed(2)].join("|");
      const hit = rimCache.get(key);
      if (hit !== undefined) return hit;
      const columns = Math.max(1, Math.round(W * density));
      const rows = Math.max(1, Math.round(H * density));
      const data = new Uint8ClampedArray(columns * rows * 4);
      const hw = W / 2, hh = H / 2;
      const corner = Math.max(0, Math.min(radius, Math.min(hw, hh)));
      const half = 0.5 / density;
      const at = { d: 0, x: 0, y: 0 };
      const band = 2 * rw + 2 / density;
      for (let row = 0; row < rows; row++) {
        const y = ((row + 0.5) / rows) * H - hh;
        const down = hh - Math.abs(y);
        // 中间那几列离四条边都超过过渡带 ⇒ 整段跳过（只量边缘）。
        const inner = down > band ? hw - Math.max(band, down < corner ? corner : 0) : 0;
        const from = inner > 0 ? Math.ceil(((hw - inner) / W) * columns) : columns;
        const to = columns - from;
        for (let column = 0; column < columns; column++) {
          if (column === from && to > from) column = to;
          const x = ((column + 0.5) / columns) * W - hw;
          edgeAt(x, y, hw, hh, corner, at);
          const depth = -at.d;
          if (depth < -half || depth > 2 * rw) continue;
          const nx = (x >= 0 ? 1 : -1) * at.x;
          const ny = (y >= 0 ? 1 : -1) * at.y;
          // 1 在受光的直边，√2 在它们相接的角上（角上的光略宽）。
          const facing = Math.abs(nx + ny);
          const along = Math.max(0, depth) / (rw * Math.sqrt(Math.max(1, facing)));
          const cover = Math.max(0, Math.min(1, (depth + half) * density));
          const lined = Math.max(0, Math.min(1,
            (Math.min(re, depth + half) - Math.max(0, depth - half)) * density));
          const light = along < 1 ? shine * Math.pow(Math.min(1, facing), 1.5)
            * (1 - Math.pow(along, 1.5)) * cover : 0;
          const line = (edgeRGBA[3] / 255) * lined * (1 - light);
          const alpha = light + line;
          if (alpha <= 0) continue;
          const i = (row * columns + column) * 4;
          for (let ch = 0; ch < 3; ch++) {
            data[i + ch] = Math.round((255 * light + edgeRGBA[ch] * line) / alpha);
          }
          data[i + 3] = Math.round(255 * alpha);
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = columns; canvas.height = rows;
      const cx = canvas.getContext("2d");
      const img = cx.createImageData(columns, rows);
      img.data.set(data);
      cx.putImageData(img, 0, 0);
      const url = canvas.toDataURL();
      rimCache.set(key, url);
      if (rimCache.size > 80) rimCache.delete(rimCache.keys().next().value);
      return url;
    }

    const SVGNS = "http://www.w3.org/2000/svg";
    const svgN = (n, attrs) => {
      const e = document.createElementNS(SVGNS, n);
      if (attrs) for (const k in attrs) if (attrs[k] !== undefined) e.setAttribute(k, String(attrs[k]));
      return e;
    };
    const CH = ["R", "G", "B"];

    const filterIds = new Map();
    let filterSeq = 0, svgEl = null, defsEl = null;

    function ensureSvg() {
      if (svgEl && svgEl.isConnected) return svgEl;
      svgEl = document.createElementNS(SVGNS, "svg");
      svgEl.id = SVG_ID;
      svgEl.setAttribute("aria-hidden", "true");
      svgEl.setAttribute("style", "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none");
      defsEl = document.createElementNS(SVGNS, "defs");
      svgEl.appendChild(defsEl);
      document.body.appendChild(svgEl);
      return svgEl;
    }

    function ensureFilter(W, H, radius, forceSimple) {
      const isIos = cfg.mat === "ios26";
      // 大面积时强制单通道（见 r111 材质区注释）：滤镜图结构不同 ⇒ 必须进 key。
      const useAb = cfg.glassMode === "aberration" && !forceSimple;
      const key = Math.round(W) + "x" + Math.round(H) + "r" + Math.round(radius)
        + ":" + cfg.mat + ":" + (useAb ? "ab" + cfg.aberration : "lens");
      const hit = filterIds.get(key);
      if (hit) return hit;
      ensureSvg();
      const map = isIos ? bezelMap(W, H, radius) : buildMap(W, H, radius);
      const id = "dshm-f" + (++filterSeq);
      const f = document.createElementNS(SVGNS, "filter");
      f.setAttribute("id", id);
      f.setAttribute("x", "0"); f.setAttribute("y", "0");
      f.setAttribute("width", "100%"); f.setAttribute("height", "100%");
      f.setAttribute("color-interpolation-filters", "sRGB");
      // ios26：位移图最大值为 1，feDisplacementMap 的有效位移 = scale/2 ⇒ scale = 2×maxBend。
      //   rec.base 不含 disp（disp 由 refreshFilters / 下面的首次 scale 乘一次）。
      const S0 = isIos
        ? 2 * map.maxBend * cfg.disp
        : Math.max(4, Math.min(18, Math.min(W, H) * 0.17)) * cfg.disp;
      const base = isIos ? 2 * map.maxBend : S0;
      const AB = Math.max(0, cfg.aberration);
      const rec = { id: id, key: key, w: W, h: H, base: base, disp: +S0.toFixed(2), map: map.mw + "x" + map.mh, nodes: [], el: f, ios: isIos };
      const push = (n, a) => { const e = svgN(n, a); f.appendChild(e); return e; };

      if (useAb) {
        // 色散滤镜图（照抄 rdev/liquid-glass-react 的公开实现）：
        // ① 从位移图推导边缘掩膜 ② 三次 feDisplacementMap 做 R/G/B 分离
        // ③ feBlend screen 合回 ④ 中心用未位移原图 + 反相掩膜
        // ios26 用 glisse 的色散比例：红比绿多折 20%·ab、绿比蓝多 10%·ab。
        const ab = isIos ? AB * 0.12 : AB;
        push("feImage", { href: map.url, x: 0, y: 0, width: W, height: H, preserveAspectRatio: "none", result: "MAP" });
        push("feColorMatrix", { in: "MAP", type: "matrix", result: "EDGE_I",
          values: "0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 1 0" });
        const ctf = push("feComponentTransfer", { in: "EDGE_I", result: "EDGE_MASK" });
        ctf.appendChild(svgN("feFuncA", { type: "discrete", tableValues: "0 " + (ab * 0.05).toFixed(3) + " 1" }));
        push("feOffset", { in: "SourceGraphic", dx: 0, dy: 0, result: "CENTER" });
        const spectrum = isIos ? [1 + 0.2 * ab, 1 + 0.1 * ab, 1] : [1, 1 - AB * 0.05, 1 - AB * 0.10];
        for (let ci = 0; ci < 3; ci++) {
          const dn = "D" + CH[ci];
          const dmn = push("feDisplacementMap", { in: "SourceGraphic", in2: "MAP", xChannelSelector: "R", yChannelSelector: "B",
            scale: (S0 * spectrum[ci]).toFixed(2), result: dn });
          rec.nodes.push({ node: dmn, k: spectrum[ci] });
          const m = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0];
          m[ci * 5 + ci] = 1;
          push("feColorMatrix", { in: dn, type: "matrix", values: m.join(" "), result: CH[ci] + "C" });
        }
        push("feBlend", { in: "GC", in2: "BC", mode: "screen", result: "GBC" });
        push("feBlend", { in: "RC", in2: "GBC", mode: "screen", result: "RGBC" });
        push("feGaussianBlur", { in: "RGBC", stdDeviation: Math.max(0.15, 0.45 - ab * 0.1).toFixed(2), result: "AB" });
        push("feComposite", { in: "AB", in2: "EDGE_MASK", operator: "in", result: "EDGE_AB" });
        const inv = push("feComponentTransfer", { in: "EDGE_MASK", result: "INV" });
        inv.appendChild(svgN("feFuncA", { type: "table", tableValues: "1 0" }));
        push("feComposite", { in: "CENTER", in2: "INV", operator: "in", result: "CLEAN" });
        push("feComposite", { in: "EDGE_AB", in2: "CLEAN", operator: "over", result: "BASE" });
      } else {
        // 精简档（2 个原语）：位移图 → 位移。顺序不能反，SVG 滤镜按原语顺序求值。
        push("feImage", { href: map.url, x: 0, y: 0, width: W, height: H, preserveAspectRatio: "none", result: "MAP" });
        const dmn = push("feDisplacementMap", { in: "SourceGraphic", in2: "MAP",
          xChannelSelector: "R", yChannelSelector: "B", scale: S0.toFixed(2), result: "BASE" });
        rec.nodes.push({ node: dmn, k: 1 });
      }
      // r112：ios26 的调色也在这条滤镜里做完（见 iosToneMatrix），CSS 侧只剩 url(#f)。
      if (isIos) {
        push("feGaussianBlur", { in: "BASE", stdDeviation: "0.3", result: "SOFT" });
        push("feColorMatrix", { in: "SOFT", type: "matrix", values: iosToneMatrix(), result: "OUT" });
      }

      defsEl.appendChild(f);
      filterIds.set(key, rec);
      return rec;
    }

    // r112：把霜化后的调色（饱和/亮度/对比）烘进同一个 SVG 滤镜，省掉
    //   `backdrop-filter` 后面每多一个 CSS 滤镜函数就多一遍 backdrop 采样。
    //   saturate(s) → brightness(b) → contrast(c) 合成一条 5×4 矩阵：
    //   y = c·b·S·x + (0.5 − 0.5c)
    function iosToneMatrix() {
      const s = isFinite(+cfg.sat) ? Math.max(0, +cfg.sat) : 1.8;
      const k = 1.18 * 1.05;                 // contrast × brightness
      const o = 0.5 - 0.5 * 1.18;            // 对比度围绕 0.5 的中心偏移
      const base = [
        [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
        [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
        [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]
      ];
      return base.map((row) => row.map((v) => (v * k).toFixed(6)).join(" ") + " 0 " + o.toFixed(6))
        .join("  ") + "  0 0 0 1 0";
    }

    // 切换滤镜模式必须整批重建：滤镜图结构不同，改属性救不回来
    function purgeFilters() {
      for (const rec of filterIds.values()) { try { rec.el.remove(); } catch (e) { } }
      filterIds.clear();
    }

    // 改了「折射强度」要同步已缓存的滤镜，否则滑块只对新尺寸生效
    function refreshFilters() {
      for (const rec of filterIds.values()) {
        const s = rec.base * cfg.disp;
        for (const n of rec.nodes) { try { n.node.setAttribute("scale", (s * n.k).toFixed(2)); } catch (e) { } }
        rec.disp = +s.toFixed(2);
      }
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ③ 目标识别（第七轮：通用化）
    // ──────────────────────────────────────────────────────────────────────────

    // 指针轨迹：最后被按下/右键/悬浮到的元素。这是**唯一**一条对所有各族都成立的锚点线索
    // —— 官方共享 Menu（②）既不写 aria-controls 也不写 aria-owns，但它的锚点
    // 就是「用户刚点的那个按钮」，这正好是用户说的「靠近点击位置」。
    const ptr = { x: 0, y: 0, el: null, at: -1e9 };

    // 从指针落点向上找「可当锚点」的那个元素（拿 button 的矩形，而不是里面那个 span 的）。
    const ANCHORISH = 'button,a,[role="button"],[role="menuitem"],[role="option"],[role="tab"],summary,input,textarea,select';
    function nearestAnchor(el) {
      for (let n = el, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i++) {
        try { if (n.matches(ANCHORISH)) return n; } catch (e) { }
      }
      return el && el.nodeType === 1 ? el : null;
    }

    function kindOf(el) {
      const r = (el.getAttribute("role") || "").toLowerCase();
      if (r === "tooltip") return KIND_TIP;
      if (r === "menu" || r === "listbox" || r === "tree") return KIND_MENU;
      return null;
    }

    // 这个节点是「靠 role 认定的」还是「靠类名认定的」？
    // 类名认定必须**额外**要求一个锚点（指针 2.5s 内 / aria 展开 / 语义链接），否则
    // 页面上任何叫 `*_menu*` 的静态容器都会被误标 —— 这是这一层唯一的保险。
    function byRole(el) {
      const r = (el.getAttribute("role") || "").toLowerCase();
      return r === "menu" || r === "listbox" || r === "tooltip" || r === "tree";
    }

    // 「像一块浮层表面」：必须自己有可见的底 / 毛玻璃 / 阴影。
    // 挡掉 `cubgiG_menuAnchor`（锚点占位）、透明包装层之类。
    function looksLikeSurface(el) {
      let cs = null; try { cs = getComputedStyle(el); } catch (e) { return false; }
      const bg = cs.backgroundColor || "";
      const alpha = (() => {
        const m = /rgba?\(([^)]+)\)/.exec(bg);
        if (!m) return bg === "transparent" ? 0 : 1;
        const p = m[1].split(/[,\s/]+/).filter(Boolean);
        return p.length >= 4 ? parseFloat(p[3]) : 1;
      })();
      return alpha > 0.02 || cs.backdropFilter !== "none" || cs.boxShadow !== "none" || cs.backgroundImage !== "none";
    }

    // 角色节点 → **表面元素**（承载背景/圆角/阴影/裁切的那一层）。
    // 只有命令面板需要往上提（role=listbox 在内层 viewport 上）；模型菜单与共享 Menu
    // 自己就是表面。上提的边界由 data-slot / role / 子节点数三重兜住 —— 再多提一层
    // 就会提进 composer 的 card 里（实测祖先链：`_3e4SsG_menu` → `[data-slot=conversation.input.overlay]`
    // → `uV2eYG_overlayAnchor` → `uV2eYG_card`，第 1 层就带 data-slot，正好停住）。
    function surfaceOf(el) {
      let best = el;
      for (let p = el.parentElement, i = 0; p && i < 3; p = p.parentElement, i++) {
        if (p === document.body || p === document.documentElement) break;
        if (p.hasAttribute("data-slot") || p.getAttribute("role")) break;
        if (p.childElementCount > 2) break;
        let cs = null; try { cs = getComputedStyle(p); } catch (e) { break; }
        if (cs.backgroundColor !== "rgba(0, 0, 0, 0)" || cs.backdropFilter !== "none" || cs.boxShadow !== "none") best = p;
      }
      return best;
    }

    // 语义锚点：aria-controls / aria-owns / aria-labelledby 指回来的那个元素（模型选择器走这条）
    function ownerFor(el) {
      if (!el.id) return null;
      for (const a of ["aria-controls", "aria-owns", "aria-labelledby"]) {
        try { const o = document.querySelector("[" + a + "=" + CSS.escape(el.id) + "]"); if (o) return o; } catch (e) { }
      }
      return null;
    }

    // ── r89：CSS Anchor 定位的浮层（子智能体目录）────────────────────────────────
    //   宿主把触发器的 `anchor-name: --dsh-subagents-N` 写进行内样式，面板的
    //   `position-anchor` 指回它。这类面板的触发器 **aria-expanded 恒为 false**（悬停也要开），
    //   面板自己也没有 aria-controls 指回去 ⇒ 现有四档（语义/展开触发器/指针/焦点）全都
    //   找不到锚点，动效起点会落到面板中心。按 anchor-name 反查是这里唯一稳定的来源。
    //   ⚠ 只在元素真的带 `position-anchor` 时返回；其它浮层拿到 null，既有断言零影响。
    function cssAnchorOwner(el) {
      let st = "";
      try { st = el.getAttribute("style") || ""; } catch (e) { return null; }
      const m = /(?:^|;)\s*position-anchor\s*:\s*(--[A-Za-z0-9_-]+)/.exec(st);
      if (!m) return null;
      const re = new RegExp("(?:^|;)\\s*anchor-name\\s*:\\s*" + m[1] + "\\s*(?:;|$)");
      let cands = [];
      try { cands = document.querySelectorAll('[style*="anchor-name"]'); } catch (e) { return null; }
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        if (c === el) continue;
        let s2 = "";
        try { s2 = c.getAttribute("style") || ""; } catch (e) { continue; }
        if (re.test(s2)) return c;
      }
      return null;
    }

    // 锚点优先级：① 语义链接 → ② 页面上「展开着」的 aria-haspopup 触发器（取离浮层最近的那个）
    //              → ③ 指针最后触碰的元素 → ④ 焦点元素
    // ⚠ ① 必须排在 ②③ 之前：模型选择器的既有断言（motion-morph-verify / overshoot-verify …）
    //   全都基于「锚点 = `button._7KE1Ra_trigger` 的矩形」，换源就会让那些冻结帧数值漂移。
    function anchorEl(el) {
      // r89：CSS Anchor 显式声明了锚点关系的（子智能体目录）先认它 —— 这是宿主自己给的
      //   权威关系，比任何启发式都硬；不是这类浮层时 cssAnchorOwner 返回 null，行为不变。
      const ca = cssAnchorOwner(el);
      if (ca) return ca;
      const o = ownerFor(el);
      if (o && o !== el) return o;
      const r = el.getBoundingClientRect();
      let best = null, bd = Infinity;
      try {
        const ex = document.querySelectorAll('[aria-haspopup][aria-expanded="true"]');
        for (let i = 0; i < ex.length; i++) {
          const b = ex[i].getBoundingClientRect();
          if (b.width < 1 || b.height < 1) continue;
          // ── r22 邻接闸门：锚点必须与浮层**同轴相邻或重叠** ──────────────────
          //  实测（/tmp/r22b.mjs）酒馆预设面板的锚点被判成了**左下角的 Settings 按钮**
          //  （x10–270 / y948，面板在 x629–883 / y272–447）：全页只有这一个
          //  `[aria-haspopup][aria-expanded=true]`，中心距 1225 < 1400 的距离闸门就放行了
          //  ⇒ origin 算成「面板左下角」、位移朝下 —— 用户看到的「动效出现的位置不对」。
          //  浮动定位的物理事实是：触发器与面板**必然共享一条边或一列**（贴边/对齐）。
          //  完全不相交的一对就不是一对；这条闸门比距离阈值稳得多（距离要多少才够，
          //  在 800px 对话框和 1600px 页面上根本不是同一个数）。
          const hOv = Math.min(b.right, r.right) - Math.max(b.left, r.left);
          const vOv = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
          // 三条放行路径（任一即可）：① 水平投影重叠 ② 垂直投影重叠
          // ③ 对角相近（两轴间隙都 ≤ 24px —— 提示/卡片挂在按钮右下角那种）
          if (!(hOv > 0 || vOv > 0 || (hOv > -24 && vOv > -24))) continue;
          const d = Math.abs(b.left + b.width / 2 - (r.left + r.width / 2)) + Math.abs(b.top + b.height / 2 - (r.top + r.height / 2));
          if (d < bd) { bd = d; best = ex[i]; }
        }
      } catch (e) { }
      if (best && bd < 1400) return best;
      if (ptr.el && ptr.el.isConnected && (performance.now() - ptr.at) < PTR_FRESH_MS) {
        const a = nearestAnchor(ptr.el);
        if (a && a !== el && !el.contains(a)) return a;
      }
      const ae = document.activeElement;
      if (ae && ae !== el && ae !== document.body && ae.getBoundingClientRect) return ae;
      return null;
    }

    // 是不是「块状浮层」而不是遮罩/整页容器
    function isFloating(el) {
      let n = el;
      for (let i = 0; n && i < 4; n = n.parentElement, i++) {
        let cs = null; try { cs = getComputedStyle(n); } catch (e) { return false; }
        if (cs.position === "fixed" || cs.position === "absolute") return true;
      }
      return false;
    }

    // 元素是不是「还没排好版」—— 官方有菜单是 `visibility:hidden;top:0;left:0` 先挂载、
    // 量完尺寸再摆位（`Oe.menu` + `data-dockkit-tab-menu`）。这种必须先等一帧再打标，
    // 否则会把 0×0 的矩形当成面板盒、把气泡算到角落里去。
    function notReady(el) {
      if (!el.isConnected) return true;
      let cs = null; try { cs = getComputedStyle(el); } catch (e) { return true; }
      if (cs.visibility === "hidden" || cs.display === "none") return true;
      const r = el.getBoundingClientRect();
      return r.width < 8 || r.height < 8;
    }

    // 面板自己用行内 transform 定位/居中时**不能**接管 transform
    // （我们的关键帧会把那个 transform 覆盖掉 ⇒ 浮层瞬移到 (0,0)）。
    // 命中就退到「只淡入」档：观感仍统一，几何让给框架。
    function usesInlineTransform(el) {
      const t = el.style && el.style.transform;
      return !!t && t !== "none";
    }

    // ── r58：作者（宿主 CSS module）自带的定位 transform ────────────────────────────
    //   实测（2026-10-27 用户：「现在悬浮提示动效最开始提示的出现位置和最后的位置不一致，
    //   导致动画完成之后会闪现到最终位置」，附 composer「+」按钮气泡截图）：
    //   宿主 Tooltip 气泡 `._bubble_*[data-side=*]` 用 **类名** 上的
    //   `transform:translate(-50%,-100%)`（或 translateY(-50%)）做居中对齐，行内只有
    //   left/top/visibility。而我们的 `dshm-glass-tf` 关键帧是**整条替换** transform
    //   （translate3d(dx,dy) scale(...) → scale(1,1)）⇒ 动画期间作者那条居中位移被丢掉，
    //   气泡落在 left/top 原点（实测就是「压在按钮右下」），动画结束 transform 回落到
    //   作者声明 ⇒ 最后 1 帧「闪现」到最终位置。同一处还有两个连带：
    //     ① clip 起点：clip-path 的 inset 在**元素本地坐标**里解释，而 getBoundingClientRect
    //        是视觉坐标（已含作者平移）⇒ 起始裁剪盒要减掉平移量才落在按钮上；
    //     ② 退场鬼影：WAAPI 首帧 `transform:none` 同样丢掉居中位移 ⇒ 鬼影整块偏移。
    //   修法：把「纯平移类」作者变换记成 {css,tx,ty}，关键帧里作为**最外层前缀**与我们的
    //   delta 复合（先跑我们的位移/缩放，再套作者的居中/翻转；CSS transform 列表最左侧最外层
    //   ⇒ 等价于「在作者的坐标系内部做动画」），几何按平移量换算到本地坐标。
    //   ⚠ 只接管纯平移：含旋转/缩放/斜切时复合顺序会改观感，且「视觉矩形 − 平移 = 本地矩形」
    //     不再成立（比例/斜切要求逆矩阵），这一族仍按旧口径（不做 base，保留旧行为）。
    function baseTransformOf(el) {
      let t = "";
      try { t = getComputedStyle(el).transform; } catch (e) { return null; }
      if (!t || t === "none") return null;
      let m = null;
      try { m = new DOMMatrixReadOnly(t); } catch (e) { return null; }
      if (!m) return null;
      if (Math.abs(m.m11 - 1) > 1e-3 || Math.abs(m.m22 - 1) > 1e-3
        || Math.abs(m.m12) > 1e-3 || Math.abs(m.m21) > 1e-3 || Math.abs(m.m33 - 1) > 1e-3) return null;
      return { css: t, tx: m.m41, ty: m.m42 };
    }
    // 矩形整体平移（只用于「视觉坐标 ⇄ 本地坐标」换算，尺寸不变）
    function shiftRect(rc, dx, dy) {
      const o = { left: rc.left + dx, top: rc.top + dy, right: rc.right + dx, bottom: rc.bottom + dy,
        width: rc.width, height: rc.height, x: (rc.x || rc.left) + dx, y: (rc.y || rc.top) + dy };
      return o;
    }

    // ── r56：玻璃弹窗（dialog）内部的**独立浮层**也要被接管（2026-10-26）────────────
    //   用户原话（PUA 风味下拉）：「修改过后的材质和动效都没有被统一，应当是 dsh-motion 与
    //   wallpaper 统一的玻璃材质与液体动效才对」。
    //   根因：pua 的原生 <dialog>（createPortal 到 body + showModal）被形状路径打上
    //   data-dshm-glass（它自己走近距液态入场）；而 consider() / isTarget() 的
    //   「最近打标祖先 ⇒ 不重复动画」早退，把 dialog 里**独立弹出**的 host Menu 也当成
    //   嵌套层跳过了 ⇒ 下拉既没有 438ms 液态入场，还会被 glass-patch 的内层复位当成
    //   「内层」刷透明。判据：只有最近一层打标祖先**不是**玻璃弹窗（dialog /
    //   role=dialog / aria-modal=true）时才跳过；真正的嵌套浮层（菜单里的子菜单、
    //   悬浮卡里的菜单）仍按原口径跳过。
    function isGlassDialog(el) {
      if (!el || el.nodeType !== 1) return false;
      try {
        if (el.tagName === "DIALOG") return true;
        const role = el.getAttribute("role");
        if (role === "dialog" || role === "alertdialog") return true;
        if (el.getAttribute("aria-modal") === "true") return true;
        return !!(el.matches && el.matches("dialog"));
      } catch (e) { return false; }
    }
    // r106：远距 dialog 的统一查询口径。入场 CSS 早就认 `dialog:modal`，但退场记账/拆件
    //   只认 `[role="dialog"]` 属性 ⇒ 原生 <dialog> 有进场没退场。属性选择器覆盖不了
    //   「隐式 role」，所以查询时把标签名也列上，判定统一走 isGlassDialog。
    const DIALOG_SEL = '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog';
    const isDialogEl = (el) => isGlassDialog(el);
    // 最近一层打标祖先是不是「玻璃弹窗」（glass dialog 内部的内联浮层专用判据）
    function insideMarkedDialog(el) {
      try {
        const a = el && el.parentElement ? el.parentElement.closest("[" + ATTR_MARK + "]") : null;
        return !!(a && isGlassDialog(a));
      } catch (e) { return false; }
    }
    function popupGlassAncestor(el) {
      let p = el && el.nodeType === 1 ? el.parentElement : null;
      let guard = 0;
      while (p && guard++ < 8) {
        let a = null;
        try { a = p.closest("[" + ATTR_MARK + "]"); } catch (e) { a = null; }
        if (!a) return null;
        if (!isGlassDialog(a)) return a;
        p = a.parentElement;           // 玻璃弹窗只是容器：继续看它上面还有没有真浮层祖先
      }
      return null;
    }

    // ⚠ 这里**不再**重复校验 `NEAR_SEL`：传进来的是 `consider()` 提上来的**表面元素**，
    //   而命令面板的表面（`_3e4SsG_menu`）**自己没有 role** —— 再校一次就会把它丢掉。
    //   语义判定已在 `consider()` 用 `kindOf()` 做过。
    function isTarget(el, clsMatched) {
      if (!el || el.nodeType !== 1) return false;
      if (el.hasAttribute(SHADE_ATTR)) return false;              // 自己的阴影代理
      if (el.hasAttribute("data-dshm-exit") || el.hasAttribute("data-dshm-ghost")) return false;        // ④b 自己的消失克隆（不打标，否则播完又生、无限级联）
      if (el.classList && el.classList.contains("dshm-pv")) return false; // 设置页预览
      if (el.hasAttribute(ATTR_MARK)) return false;               // 已打标
      let anc = null; try { anc = popupGlassAncestor(el); } catch (e) { anc = null; }
      if (anc) return false;                                      // 祖先已是浮层 ⇒ 不重复动画（玻璃弹窗内部的内联菜单除外，见 popupGlassAncestor）
      const cn = typeof el.className === "string" ? el.className : "";
      if (ANCHOR_NAME.test(cn)) return false;                     // 锚点占位元素，不是浮层
      if (!isFloating(el)) return false;
      // r19：role 认定的浮层跳过「像个表面」闸门 —— 原生透明底 + 无 bf/bgi/shadow 的
      // role=menu/listbox/tree/tooltip 即使用户看着是「纯透明」，它仍然是浮层：
      // 放行后 markMaterialGap/❷ 收敛才会接手给它玻璃 + clamp。类名/形状两条路径
      // 的闸门保留（那是唯一的误伤保险），只对 byRole 放行。
      if (!byRole(el) && !looksLikeSurface(el)) return false;
      // ⚠ 尺寸闸门：挡掉全屏遮罩 / 整页容器。视口 85% 以上的一律不是「小弹窗」。
      let r = null; try { r = el.getBoundingClientRect(); } catch (e) { return false; }
      if (r.width > innerWidth * 0.85 && r.height > innerHeight * 0.85) return false;
      // ⚠ 类名 / 形状认定的必须**真的靠近一个锚点**（这是用户给的定义，也是唯一的误伤保险）。
      if (clsMatched && !anchorEl(el)) return false;
      return true;
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ④ 打标 / 还原
    //     ⚠ 材质（背景/描边/阴影）走**样式表**而不是行内样式：
    //       行内样式会压过 wallpaper 与 dsh-glass-patch 的规则，而明暗两套的
    //       默认玻璃色不同（#ffffff / #0d1524），只能靠级联选。行内只留
    //       与几何有关的 transform-origin / --dshm-lift。
    // ──────────────────────────────────────────────────────────────────────────
    const snapshots = new WeakMap();
    let markedCount = 0, skipped = 0;
    // r113 诊断：mark() 分段耗时（几何 / 材质 / 动画 / 其余）。stats().markPerf 可读，
    //   用来回答「卡顿到底花在哪一段」，不参与任何决策。
    const markPerf = { n: 0, ms: 0, max: 0, geo: 0, mat: 0, anim: 0, r1: 0, r2: 0, r3: 0, r4: 0 };
    let carryCount = 0, carrySkipped = 0;   // r27：悬浮预览卡换行的「连贯气泡」次数（见 hoverCarryGeo）
    let tipSwapCount = 0, tipFirstCount = 0; // r28：上下文洞察 hovertip 跨格「连贯气泡」次数（见 tipCarryGeo）
    // r71：滚动风暴下的悬浮卡性能（见 scrollStorm / hoverSwap）
    let hoverSwapCount = 0, hoverFastCount = 0;

    // ── 并行动画预算（2026-10-21 性能优化）──────────────────────────────────
    //  真机「卡顿」的放大器：一次交互里同时跑多个 clip-path rect morph。每个 morph
    //  每帧都要对 backdrop-filter 重新采样（裁剪盒变 ⇒ 采样区域变），成本随
    //  「同时播放数 × 面积」线性上涨。这里给 full 档（morph + 阴影代理）一个硬上限；
    //  超预算不排队，直接降级（见 mark() 与 buildCss() 末尾的 cheap 档）。
    const animActive = new Set();
    let animPeak = 0, animSkipped = 0;
    const animStartAt = new WeakMap();
    const animTimers = new Map();
    let animDurMs = 438;               // buildCss() 每次重算时同步（与面板动画同一条弹簧）

    // ── 流式/主线程压力检测（2026-10-21 第二轮）──────────────────────────────
    //  两个信号：① LongTask（浏览器 >=50ms 的任务；流式 commit 的典型形态）
    //            ② 元素节点新增速率（流式 markdown 重渲染持续插入元素）+ characterData 计数
    //  任一命中就认为「现在忙」，窗口 900ms（一次长任务之后通常还有连续的绘制/布局排队）。
    let lastLongAt = -1e9, lastLongMs = 0;
    const longTs = [];
    try {
      if (typeof PerformanceObserver === "function") {
        new PerformanceObserver((list) => {
          const es = list.getEntries();
          for (let i = 0; i < es.length; i++) if (es[i].duration >= 80) {
            lastLongAt = performance.now(); lastLongMs = es[i].duration;
            longTs.push({ t: lastLongAt, d: es[i].duration });
            if (longTs.length > 32) longTs.shift();
          }
        }).observe({ entryTypes: ["longtask"] });
      }
    } catch (e) { }
    // ⚠ 慢信号（longtask）单独用不够：**打开一个弹窗自己就有 ~52ms 的 React 挂载任务**
    //   ⇒ 单次 50ms 会把后面 900ms 的弹窗全部误降级（实测 idle 也 42/42 cheap）。
    //   所以：① 长任务要「≥150ms 单次」或「1.2s 内 ≥3 个 ≥80ms」；
    //         ② 真正的流式信号是 characterData 速率（token 更新；开弹窗不产生）
    //            与元素新增速率（markdown 重渲染）。
    let winStart = 0, winEl = 0, winChar = 0, elRate = 0, charRate = 0, longN = 0;
    let busyDegraded = 0, busyExitSkips = 0;

    // ── 主线程帧节奏饱和检测（r31，2026-10-21 第三轮）──────────────────────────
    //  用户反馈（本轮）：「正在运行的会话里消息不停加载滚动时，所有动画都非常卡顿」。
    //  实测根因（headless Chromium 138 + 真流式，探针 `.probe/repro-r31-stream2.mjs`）：
    //  0.2.1-rc.2 的流式渲染是「千刀万剐型」——React 把一帧 100ms+ 的渲染/布局拆成
    //  多个 20–40ms 的任务，于是：
    //    · LongTask API 抓不到（r25 的 ≥300/600ms 门永远不亮）；
    //    · DOM 更新被批成 ~8 次/秒（charRate 7/s ≪ 阈值 25/s，elRate 1/s ≪ 180/s）；
    //  ⇒ **r25 的 busyGuard 在真机上从未触发**，流式期间新开的浮层照样播满成本
    //    clip-path rect morph（paint 属性，每帧主线程重画），与应用的 commit 抢线程。
    //  实测：流式 15s 内主线程占 69%（Script 49%），p95 帧 66ms、43 帧 >50ms；
    //  长会话更差（p50 帧 116ms、单帧 max 1.1s）；同一时刻 motion-off 只有 p95 33ms。
    //  这里直接量用户真正感知的东西：**帧间隔**。它与 DOM 更新形态无关，
    //  成本 = 每帧 1 次写环形缓冲 + 每 30 帧排序 60 个数（微秒级，不碰 DOM）。
    //  判据（2026-10-21 实测）：idle/滚动 p50 16.7 / p95 16.7；
    //  流式 p50 16.7–116.7、p95 50–283；切会话冷启动有单帧 100–150ms 尖刺
    //  ⇒ 必须「持续」才判饱和：连续 2 个评估窗口命中（≈1s）才置位，置位后保持
    //  1200ms（动画 160–438ms，保证整段进场都走 cheap），之后自动回摆。
    //  只降级**动画形态**（opacity 合成器动画），不改几何、不写布局，回归风险低。
    let satAt = -1e9, satP50 = 0, satP95 = 0, satSlow = 0, satHits = 0, satMiss = 0;
    const satGaps = new Float32Array(64);
    const satTimes = new Float64Array(64);
    let satN = 0, satHead = 0, satEvalAt = 0, satLast = -1, satRaf = 0, satLoopOn = false;
    function satNow() {
      if (!cfg.on || !cfg.busyGuard) return false;
      return performance.now() - satAt < 1200;
    }
    function satEval() {
      // ⚠ 取「最近 1000ms 内的帧间隔」，不是「最近 60 帧」：低帧率下 60 帧会横跨好几秒，
      //   旧快帧会把当前的慢帧稀释掉 —— 首版实测 p50 116ms 却没置位，就是栽在这。
      const now = performance.now();
      const a = [];
      const rec = []; // 最近 ~400ms（用于快速释放）
      for (let i = 0; i < satN; i++) {
        const idx = (satHead - 1 - i + 64) % 64;
        const age = now - satTimes[idx];
        if (age > 1200) break;
        a.push(satGaps[idx]);
        if (age <= 420) rec.push(satGaps[idx]);
      }
      // 快速释放：最近 400ms 连续健康（每帧 <45ms）⇒ 两次评估（≈500ms）后清掉饱和，
      // 不等 1.2s 窗口自然排空（否则流式刚结束那一秒多的弹层会白白降级、还拖测试）。
      // 释放时同时清空环，防止残留的旧慢帧把下一拍立刻重新判成 bad（抖动）。
      if (rec.length >= 2 && rec.every((g) => g < 45)) {
        if (++satMiss >= 2) { satAt = -1e9; satMiss = 0; satHits = 0; satN = 0; satHead = 0; return; }
      } else satMiss = 0;
      // 极端负载下（实测 4x CPU 节流，帧间隔 116–183ms）1.2s 窗口里只剩 4–6 个样本，
      // 旧阈值 <6 会直接不评估 ⇒ sat 反复释放、菜单会漏降级。降到 4。
      if (a.length < 4) return;
      // 慢帧占比：12000–14000ms 实测是「双峰」形态（大多数 16.7ms + 每秒 5–8 个 100–133ms
      // 的停顿），中位数看起来正常，但动画肉眼可见地一卡一卡 ⇒ 必须按占比判。
      let slow = 0;
      for (let i = 0; i < a.length; i++) if (a[i] > 50) slow++;
      satSlow = slow / a.length;
      a.sort((x, y) => x - y);
      satP50 = a[Math.floor(a.length * 0.5)];
      satP95 = a[Math.min(a.length - 1, Math.floor(a.length * 0.95))];
      // 判据（实测标定）：中位帧 >36ms（持续低于 28fps）或 1.2s 内 >22% 的帧 >50ms（明显卡顿），
      // 或「长尾 + 少量慢帧」（p95>66 且慢帧 >10%）—— 覆盖双峰卡顿形态。
      const bad = satP50 > 36 || satSlow > 0.22 || (satP95 > 66 && satSlow > 0.1);
      if (bad) { if (++satHits >= 2) { satAt = now; satHits = 0; } }
      else satHits = 0;
    }
    function satFrame(t) {
      if (!satLoopOn) return;
      satRaf = requestAnimationFrame(satFrame);
      if (satLast > 0) {
        satGaps[satHead] = t - satLast;
        satTimes[satHead] = t;
        satHead = (satHead + 1) % 64;
        if (satN < 64) satN++;
      }
      satLast = t;
      // 每 250ms 评估一次（不是每 8 帧）：低帧率下按帧评估会把「连续 2 次」拖到 2s 以上，
      // 用户点开浮层时饱和还没被确认 —— 实测首版就是这样漏掉 6–14s 的整段卡顿。
      if (t - satEvalAt >= 250) { satEvalAt = t; satEval(); }
    }
    function satStart() {
      if (satLoopOn) return;
      satLoopOn = true; satLast = -1; satN = 0; satHead = 0; satEvalAt = 0; satMiss = 0;
      try { satRaf = requestAnimationFrame(satFrame); } catch (e) { }
    }
    function satStop() {
      satLoopOn = false;
      try { cancelAnimationFrame(satRaf); } catch (e) { }
    }
    // ⚠ 文本更新有两条路径：characterData（直接改 nodeValue）与「Text 节点被替换/追加」
    //   （React 的 markdown 重渲染、textContent= 都是这一类）⇒ 两条都算流式信号。
    function noteMutations(elN, txtN) {
      const now = performance.now();
      if (!winStart || now - winStart > 1000) { winStart = now; winEl = 0; winChar = 0; }
      winEl += elN; winChar += txtN;
      const w = Math.max(0.25, (now - winStart) / 1000);
      elRate = winEl / w; charRate = winChar / w;
    }
    function busyNow() {
      if (!cfg.busyGuard) return false;
      const now = performance.now();
      while (longTs.length && now - longTs[0].t > 1500) longTs.shift();
      longN = longTs.length;
      // r31：帧节奏饱和 —— 0.2.1-rc.2 的流式是「千刀万剐型」，长任务/DOM 速率信号都抓不到。
      if (satNow()) return true;
      // 长任务门控（不要误伤「刚打开会话」）：一次 ≥400ms（切会话/冷启动级冻结），
      // 或 1.5s 内 ≥2 个 ≥300ms（持续重渲染）。单个 80–300ms 的 commit/会话打开不算 ——
      // 打开一个弹窗自己就 ~52ms，误判会让正常使用里第二个弹窗直接掉档。
      let heavy = 0;
      for (let i = 0; i < longTs.length; i++) {
        if (longTs[i].d >= 600) return true;
        if (longTs[i].d >= 300) heavy++;
      }
      if (heavy >= 2) return true;
      // 阈值实测（2026-10-21）：idle 时本工作区仍有插件周期性插 60 个节点/秒
      //（elRate 基线 ~60），所以元素速率阈值必须显著高于它；流式 markdown 重渲染通常
      // 数百/秒。characterData 是最干净的流式信号：idle 0–4/s，流式 20–60/s。
      if (charRate > 25) return true;
      if (elRate > 180) return true;
      return false;
    }
    function animCap() { return Math.max(1, Math.min(32, Math.round(num(cfg.maxAnim, 5)))); }
    function animAcquire(el) {
      if (animActive.size >= animCap()) return false;
      animActive.add(el);
      if (animActive.size > animPeak) animPeak = animActive.size;
      animStartAt.set(el, performance.now());
      // 兜底释放：animationend 被中断（元素被移除/display:none）时不能把名额漏掉。
      const t = setTimeout(() => animRelease(el), animDurMs + 500);
      animTimers.set(el, t);
      return true;
    }
    function animRelease(el) {
      if (!animActive.has(el)) return;
      animActive.delete(el);
      const t = animTimers.get(el);
      if (t) { try { clearTimeout(t); } catch (e) { } animTimers.delete(el); }
      animStartAt.delete(el);
    }
    // clamp 保护窗（2026-10-21 审查修）：不只 full 档 —— cheap（160ms veil）/ slide（280ms）/
    //  nomorph（fade）也都是「入场动画进行中」，期间写 max-width/translate 一样会中途重排
    //  ⇒ 用户看到「弹窗先出现、再跳一下」。按档位给保护窗，窗口内 tryClamp 只推迟不写。
    const clampHold = new WeakMap();
    function animBusy(el) {
      if (animActive.has(el)) return true;
      const t = clampHold.get(el);
      return !!t && performance.now() < t;
    }
    function animRemain(el) {
      const now = performance.now();
      const t0 = animStartAt.get(el);
      const a = t0 ? Math.max(0, animDurMs - (now - t0)) : 0;
      const h = clampHold.get(el) || 0;
      return Math.max(a, h > now ? h - now : 0);
    }

    const TOUCHED = ["background-color", "background-image", "backdrop-filter", "-webkit-backdrop-filter",
      "box-shadow", "transform-origin", "--dshm-lift", "--dshm-from",
      "--dshm-tf-base",   // r58：作者定位变换（逐元素），unmark 必须一并归还
      "--dshm-ci-top", "--dshm-ci-left", "--dshm-ci-right", "--dshm-ci-bottom", "--dshm-ci-r0", "--dshm-r1", "max-width",
      // r106：mark() 写的位移/缩放变量也在 SHORT 里，但一直没进 TOUCHED ⇒ unmark 后留在行内。
      "--dshm-dx", "--dshm-dy", "--dshm-sx", "--dshm-sy"];
    const SHORT = {
      "background-color": "bg", "background-image": "bgi", "backdrop-filter": "bf",
      "-webkit-backdrop-filter": "wbf", "box-shadow": "sh", "transform-origin": "to",
      "--dshm-lift": "lift", "--dshm-from": "from", "--dshm-tf-base": "tfb",
      "--dshm-ci-top": "cit", "--dshm-ci-left": "cil", "--dshm-ci-right": "cir",
      "--dshm-ci-bottom": "cib", "--dshm-ci-r0": "cir0", "--dshm-r1": "r1", "max-width": "mw",
      "--dshm-dx": "dx", "--dshm-dy": "dy", "--dshm-sx": "sx", "--dshm-sy": "sy"
    };

    function snap(el) {
      const o = {};
      for (const k of TOUCHED) { o[SHORT[k]] = el.style.getPropertyValue(k); o[SHORT[k] + "P"] = el.style.getPropertyPriority(k); }
      snapshots.set(el, o);
    }

    function unmark(el) {
      el.removeAttribute(ATTR_MARK);
      el.removeAttribute("data-dshm-nomorph");
      el.removeAttribute("data-dshm-geo");
      try { delete el.__dshmPending; } catch (e) { }
      try { delete el.__dshmClamped; } catch (e) { }
      try { if (clamp0.has(el)) { const o = clamp0.get(el); if (o) el.style.setProperty("max-width", o); else el.style.removeProperty("max-width"); clamp0.delete(el); } } catch (e) { }
      try { if (shift0.has(el)) { const o = shift0.get(el); if (o) el.style.setProperty("translate", o); else el.style.removeProperty("translate"); shift0.delete(el); } } catch (e) { }
      // r19：unmark 必须同时归还 translate 位移 —— 旧代码只还了 max-width，
      // 元素在「被平移进视口」的状态下卸载/还原会把 translate 遗留成行内样式。
      try { if (el.__dshmRoots) { for (let i = 0; i < el.__dshmRoots.length; i++) norootOff(el.__dshmRoots[i]); delete el.__dshmRoots; } } catch (e) { }
      el.removeAttribute("data-dshm-kind");
      el.removeAttribute("data-dshm-slide");   // r20 斜杠滑入标记，还原时一并去掉
      el.removeAttribute("data-dshm-clamped"); // r20 诊断标记（绿框），还原时去掉
      el.removeAttribute("data-dshm-nobf");
      el.removeAttribute("data-dshm-solid");
      el.removeAttribute("data-dshm-ios26");
      el.removeAttribute("data-dshm-iosmotion");
      el.removeAttribute("data-dshm-hold");
      try { if (el.__dshmHoldRaf) { cancelAnimationFrame(el.__dshmHoldRaf); el.__dshmHoldRaf = 0; } } catch (e) { }
      try { if (el.__dshmIosAnim) { el.__dshmIosAnim.cancel(); el.__dshmIosAnim = null; } } catch (e) { }
      el.removeAttribute("data-dshm-cheap");
      el.removeAttribute("data-dshm-noanim");
      el.removeAttribute("data-dshm-noclip");
      el.removeAttribute(CARRY_ATTR);
      if (el.hasAttribute(HOVER_ATTR)) { hoverLiveSet.delete(el); if (hoverLiveN > 0) hoverLiveN--; }   // r73：预览卡在管数
      el.removeAttribute(HOVER_ATTR);   // r66：预览卡提示档标识（unmark 必须一并归还）
      el.removeAttribute(HOVER_HIDE_ATTR);   // r73：滚轮收回标记（还原后不许留在属性上）
      // r74：钉位切换标记 + 行内 transform（TOUCHED 不含 transform ⇒ 必须显式还原）
      if (el.hasAttribute(HOVER_PIN_ATTR)) {
        el.removeAttribute(HOVER_PIN_ATTR);
        try { el.style.removeProperty("transform"); } catch (e) { }
      }
      // r28：hovertip 的「滑移过渡」只在对齐落位之后才打开（见 armTipGlide），还原时收掉。
      el.removeAttribute(TIPGLIDE_ATTR);
      try { if (el.__dshmTipGlide) { clearTimeout(el.__dshmTipGlide); delete el.__dshmTipGlide; } } catch (e) { }
      clampHold.delete(el);
      animRelease(el);
      removeShade(el);
      shadeInfo.delete(el);
      const s = snapshots.get(el);
      for (const k of TOUCHED) {
        const kk = SHORT[k];
        const v = s ? s[kk] : "";
        const p = s ? s[kk + "P"] : "";
        if (v) el.style.setProperty(k, v, p); else el.style.removeProperty(k);
      }
      snapshots.delete(el);
      if (markedCount > 0) markedCount--;
    }

    // ── 材质补齐（第八轮）──────────────────────────────────────────────────────
    // 判据只两条，挂在属性上让样式表接手（**不写行内**，否则会压过 glass-patch）：
    //   `data-dshm-nobf`  底是半透明的、但没有毛玻璃  ⇒ 补上菜单那一档 backdrop-filter
    //   `data-dshm-solid` 底是**完全不透明**的        ⇒ 换成菜单那杯玻璃的底色 + 毛玻璃
    // 实测来源见 probes/motion-health.mjs：`role=tree` / 无 role / `role=button` 的三族
    // 都吃了 `--dsw-specific-menu` 的色却 `backdrop-filter: none`（glass-patch 的 role 名单之外）。
    // ⚠⚠ 必须同时认 `rgb()/rgba()` 与 `color(srgb r g b / a)` 两种序列化 ——
    //   第一版只写 `rgba?()`，而 Chrome 把小弹窗的底色序列化成
    //   `color(srgb 0.620392 0.632941 0.656471 / 0.83)` ⇒ 正则不匹配就当成「不透明」，
    //   于是模型选择器 / 命令面板也被打上 `data-dshm-solid`（会把它们的底色换掉）。
    //   实测就是这么被抓出来的（probes/motion-round8-verify.mjs 的 `solid=` 读数）。
    function alphaOf(bg) {
      if (!bg || bg === "transparent") return 0;
      let m = /^rgba?\(([^)]+)\)$/.exec(bg);
      if (m) { const p = m[1].split(/[,\s/]+/).filter(Boolean); return p.length >= 4 ? parseFloat(p[3]) : 1; }
      m = /^color\(([^)]+)\)$/.exec(bg);
      if (m) {
        const p = m[1].split(/[\s/]+/).filter(Boolean);   // [srgb, r, g, b, (a)]
        return p.length >= 5 ? parseFloat(p[4]) : 1;
      }
      return 1;
    }
    function markMaterialGap(el, csOf) {
      if (!cfg.material) return;            // r105：材质总闸关闭 ⇒ 只做动效，不补 bf / 不换底
      if (cfg.mat !== "inherit") return;      // window / refract 档自己会写材质，别叠加
      let cs = null; try { cs = csOf ? csOf() : getComputedStyle(el); } catch (e) { return; }
      const bf = cs.backdropFilter || "none";
      const a = alphaOf(cs.backgroundColor);
      if (bf === "none" && a > 0.02 && a < 0.99) el.setAttribute("data-dshm-nobf", "");
      else if (a >= 0.99 && cs.backgroundImage === "none" && cfg.unifySolid) el.setAttribute("data-dshm-solid", "");
    }

    // ── r111：iOS 26 弹窗材质（配方与取证见 ②b）────────────────────────────────
    //  r112（用户：「玻璃质感会在弹窗出现之后才完全出现」）：透镜**首帧就挂**，
    //  不再等入场结束。代价是 clip morph 期间每帧重采样 backdrop，所以按面积设闸：
    //  小弹窗（绝大多数菜单/提示）全程透镜；超大面板只霜化（首帧即一致，不后期跳变）；
    //  三通道色散只在中小面积上跑，大面积退回单通道，避免一次位移变三次。
    const LENS_MAX_AREA = 760000;        // ≈ 870×870
    const LENS_ABERRATION_AREA = 240000; // ≈ 490×490
    function iosRimShine() {
      const dark = !!(document.body && document.body.hasAttribute("data-ds-dark-theme"));
      return { dark: dark, shine: Math.max(0, Math.min(0.6, +cfg.rim || 0)) * (dark ? 0.43 : 1) };
    }
    function ios26Paint(el, W, H, radius) {
      const t = iosRimShine();
      const edge = t.dark ? [255, 255, 255, 20] : [0, 0, 0, 20];
      let rim = "";
      try { rim = rimPicture(W, H, radius, t.shine, edge); } catch (e) { rim = ""; }
      if (rim) el.style.setProperty("background-image", 'url("' + rim + '")', "important");
      const tint = isFinite(+cfg.tint) ? +cfg.tint : 0.46;
      el.style.setProperty("background-color", "rgb(var(--dshm-glass-tint) / " + tint.toFixed(2) + ")", "important");
      el.style.setProperty("box-shadow",
        "0 14px 44px rgb(0 0 0 / .30), 0 2px 10px rgb(0 0 0 / .18)", "important");
      const blur = isFinite(+cfg.blur) ? +cfg.blur : 0.6;
      const sat = isFinite(+cfg.sat) ? +cfg.sat : 1.8;
      const area = W * H;
      const stack = area <= LENS_MAX_AREA
        // 调色/微模糊都烘在滤镜里（见 ensureFilter 的 iosToneMatrix）：CSS 只留一个 url。
        ? "url(#" + ensureFilter(W, H, radius, area > LENS_ABERRATION_AREA).id + ")"
        : "blur(" + blur + "px) saturate(" + sat + ") brightness(1.04)";
      el.style.setProperty("backdrop-filter", stack, "important");
      el.style.setProperty("-webkit-backdrop-filter", stack, "important");
      el.setAttribute("data-dshm-ios26", "");
    }

    // ── r115：输入框用同一杯玻璃（用户「将输入框也改为同款质感」）──────────────
    //  输入卡 [data-composer-card] 不是浮层、不进 mark()（否则每次扫描都会播入场），
    //  所以单独给它上材质：保留宿主自己的底色与渐变，只把边缘光叠在最上层、再挂
    //  同一枚斜面透镜。材质关/换档时按快照逐条还原。
    let composerEl = null, composerSnap = null;
    // r117（用户「滚动时材质会变成非 iOS」）：曾试过滚动期间把透镜撤成 none 以省帧，
    //   但实测那组 A/B 噪声很大、收益未证实，观感却是滚动中材质明显变样 ⇒ 已整段删除。
    //   输入框的材质在滚动中保持不变。
    function composerPaint() {
      let el = null;
      try { el = document.querySelector("[data-composer-card]"); } catch (e) { return; }
      const on = cfg.material && cfg.mat === "ios26";
      if (!on) {
        if (composerEl && composerSnap) {
          try {
            for (const k in composerSnap) {
              const sn = composerSnap[k];
              if (sn && sn.v) composerEl.style.setProperty(k, sn.v, sn.p);
              else composerEl.style.removeProperty(k);
            }
            composerEl.removeAttribute("data-dshm-ios26-composer");
          } catch (e) { }
        }
        composerEl = null; composerSnap = null;
        return;
      }
      if (!el) return;
      if (el === composerEl && el.hasAttribute("data-dshm-ios26-composer")) return;
      if (composerEl && composerEl !== el && composerSnap) {
        try {
          for (const k in composerSnap) {
            const sn = composerSnap[k];
            if (sn && sn.v) composerEl.style.setProperty(k, sn.v, sn.p); else composerEl.style.removeProperty(k);
          }
          composerEl.removeAttribute("data-dshm-ios26-composer");
        } catch (e) { }
      }
      const W = el.offsetWidth || 0, H = el.offsetHeight || 0;
      if (W < 8 || H < 8) return;
      const cs = getComputedStyle(el);
      const radius = parseFloat(cs.borderTopLeftRadius) || 20;
      const t = iosRimShine();
      const edge = t.dark ? [255, 255, 255, 20] : [0, 0, 0, 20];
      let rim = "";
      // 输入框面积大、宿主自己已有 1px inset 高光：用更细（0.6×）更淡（≤0.10）的边缘光，
      //   否则两道边叠在一起会像一圈厚边框（用户「为什么会有这么重的边框」）。
      try { rim = rimPicture(W, H, radius, Math.min(t.shine, 0.10), edge, 0.6); } catch (e) { rim = ""; }
      const orig = cs.backgroundImage;
      composerSnap = {
        "background-image": { v: el.style.getPropertyValue("background-image"), p: el.style.getPropertyPriority("background-image") },
        "background-size": { v: el.style.getPropertyValue("background-size"), p: el.style.getPropertyPriority("background-size") },
        "background-repeat": { v: el.style.getPropertyValue("background-repeat"), p: el.style.getPropertyPriority("background-repeat") },
        "background-origin": { v: el.style.getPropertyValue("background-origin"), p: el.style.getPropertyPriority("background-origin") },
        "background-clip": { v: el.style.getPropertyValue("background-clip"), p: el.style.getPropertyPriority("background-clip") },
        "backdrop-filter": { v: el.style.getPropertyValue("backdrop-filter"), p: el.style.getPropertyPriority("backdrop-filter") },
        "-webkit-backdrop-filter": { v: el.style.getPropertyValue("-webkit-backdrop-filter"), p: el.style.getPropertyPriority("-webkit-backdrop-filter") }
      };
      try {
        el.style.setProperty("background-image", (rim ? 'url("' + rim + '")' : "none") + (orig && orig !== "none" ? ", " + orig : ""), "important");
        el.style.setProperty("background-size", "100% 100%", "important");
        el.style.setProperty("background-repeat", "no-repeat", "important");
        // 背景图默认按 padding-box 定位/缩放：输入卡有内边距，rim 会被缩进里面、形状对不上。
        el.style.setProperty("background-origin", "border-box", "important");
        el.style.setProperty("background-clip", "border-box", "important");
        // 输入框是常驻、面积较大的表面：只用单通道，避免一次位移变三次。
        const fil = ensureFilter(W, H, radius, true);
        el.__dshmLensId = fil.id;
        el.style.setProperty("backdrop-filter", "url(#" + fil.id + ")", "important");
        el.style.setProperty("-webkit-backdrop-filter", "url(#" + fil.id + ")", "important");
        el.setAttribute("data-dshm-ios26-composer", "");
        composerEl = el;
      } catch (e) { }
    }

    // ── r112：iOS 26 菜单液滴（借鉴 0kzh/glisse，MIT）────────────────────────────
    //   glisse 逐帧读了 iOS 菜单打开：玻璃从触发器滴出，先收窄、变高、向后仰，
    //   一边下落一边长成卡片，最后圆角收紧、倾斜回正。三条形态曲线与弹簧参数
    //   都是它的实测值；这里把「表面矩形」映射成 clip-path + transform 的 WAAPI 关键帧，
    //   并用位移把起始形状对到真实触发器上（和经典档的 btnStart 同一思路）。
    const IOS_FALL = [0, 0.02, 0.07, 0.13, 0.21, 0.3, 0.38, 0.47, 0.56, 0.65, 0.73, 0.82, 0.89, 0.95, 0.99, 1, 0.98, 0.92, 0.78, 0.5, 0];
    const IOS_INSET = [0, 0.07, 0.24, 0.46, 0.69, 0.88, 1, 0.98, 0.89, 0.8, 0.72, 0.64, 0.57, 0.52, 0.42, 0.31, 0.21, 0.1, 0, 0, 0];
    const IOS_TILT = [0, 0.4, 0.8, 4.5, 9.5, 11.1, 10.1, 8.4, 6.8, 4.9, 2.9, 1.9, 1.1, 0.2, 0, 0, 0, 0, 0, 0, 0];
    const IOS_LEAN = Math.max.apply(null, IOS_TILT);
    const IOS_STIFF = 600, IOS_DAMP = 46;
    function iosCurve(points, at) {
      const x = Math.max(0, Math.min(1, at)) * (points.length - 1);
      const i = Math.min(points.length - 2, Math.floor(x));
      return points[i] + (points[i + 1] - points[i]) * (x - i);
    }
    // 解析弹簧（与 glisse 的 advance 同一组公式），值从 0 走到 1。
    function iosSpringValues(stiffness, damping, from, to, maxSteps) {
      const out = [];
      const start = from === undefined ? 0 : from, target = to === undefined ? 1 : to;
      let x = start, v = 0;
      const dt = 1 / 60, half = damping / 2, disc = half * half - stiffness;
      const cap = maxSteps || 120;
      for (let i = 0; i < cap; i++) {
        out.push(x);
        const d = x - target;
        if (i > 6 && Math.abs(d) < 1e-4 && Math.abs(v) < 1e-3) break;
        if (Math.abs(disc) < 1e-4) {
          const decay = Math.exp(-half * dt), b = v + half * d;
          x = target + decay * (d + b * dt);
          v = decay * (v - half * b * dt);
        } else if (disc > 0) {
          const root = Math.sqrt(disc), r1 = -half + root, r2 = -half - root;
          const a = (v - r2 * d) / (r1 - r2), b = d - a;
          const e1 = Math.exp(r1 * dt), e2 = Math.exp(r2 * dt);
          x = target + a * e1 + b * e2;
          v = a * r1 * e1 + b * r2 * e2;
        } else {
          const omega = Math.sqrt(-disc), decay = Math.exp(-half * dt);
          const cos = Math.cos(omega * dt), sin = Math.sin(omega * dt);
          x = target + decay * (d * cos + ((v + half * d) / omega) * sin);
          v = decay * (v * cos - ((half * v + stiffness * d) / omega) * sin);
        }
      }
      out.push(target);
      return out;
    }
    // 元素本地坐标里的一次液滴几何：触发器矩形、最终盒、圆角、持边方向。
    function iosMenuGeo(a, r, radius, btf) {
      const fromW = Math.max(8, a.width), fromH = Math.max(8, a.height);
      const toW = Math.max(8, r.width), toH = Math.max(8, r.height);
      const btnX = a.left - r.left, btnY = a.top - r.top;
      const trailing = (btnX + fromW / 2) >= toW / 2;
      const up = (btnY + fromH / 2) > toH / 2;
      return {
        fromW: fromW, fromH: fromH, toW: toW, toH: toH,
        radius: Math.max(0, radius), trailing: trailing, up: up,
        side: (trailing ? 1 : -1) * (up ? -1 : 1),
        btnX: btnX, btnY: btnY, base: btf ? btf.css : "translateZ(0)",
        drop: Math.min(1.85 * fromH, 0.3 * Math.max(0, toH - fromH))
      };
    }
    function iosMenuFrame(t, g) {
      const tc = Math.max(0, Math.min(1, t));
      const dip = tc < 0.4 ? Math.pow(Math.sin((Math.PI * tc) / 0.4), 2) : 0;
      const grown = Math.pow(Math.max(0, Math.min(1, (tc - 0.27) / 0.73)), 1.45);
      const width = g.fromW * (1 - 0.32 * dip) + (g.toW - g.fromW) * grown;
      const fall = g.drop * iosCurve(IOS_FALL, tc);
      const baseH = g.fromH * (1 - 0.2 * dip) + (g.toH - g.fromH) * grown;
      // 触发器窄时才把水滴拉高；宽触发器（整条工具栏按钮）保持胶囊比例。
      const compact = g.fromW <= g.fromH * 2.2;
      const stretch = compact
        ? Math.min(width * (1 + 0.45 * Math.min(1, tc / 0.18) * Math.min(1, Math.max(0, (0.9 - tc) / 0.4))), g.toH - fall)
        : 0;
      const height = Math.max(baseH, stretch);
      const left = g.trailing
        ? g.toW - width - 0.41 * g.fromW * iosCurve(IOS_INSET, tc)
        : 0.41 * g.fromW * iosCurve(IOS_INSET, tc);
      const top = g.up ? g.toH - fall - height : fall;
      const round = Math.min(width, height) / 2;
      const landed = Math.pow(Math.max(0, Math.min(1, (tc - 0.9) / 0.09)), 2);
      const corner = round + (g.radius - round) * landed;
      const egg = iosCurve(IOS_TILT, tc) / IOS_LEAN;
      const head = corner + ((g.up ? 0.38 : 0.62) * height - corner) * egg;
      const foot = corner + ((g.up ? 0.62 : 0.38) * height - corner) * egg;
      // 裁到元素盒内；位移把起始形状对到真实按钮上，随 grown 衰减到 0。
      const x0 = Math.max(0, Math.min(g.toW, left)), y0 = Math.max(0, Math.min(g.toH, top));
      const x1 = Math.max(x0, Math.min(g.toW, left + width)), y1 = Math.max(y0, Math.min(g.toH, top + height));
      return {
        x0: x0, y0: y0, x1: x1, y1: y1,
        corner: corner, head: head, foot: foot,
        lean: g.side * iosCurve(IOS_TILT, tc),
        shiftX: (g.btnX - x0) * (1 - grown), shiftY: (g.btnY - y0) * (1 - grown)
      };
    }
    // 返回动画时长（ms）；0 = 没能播放（调用方退回 cheap）。
    // 一组弹簧进度 → WAAPI 关键帧（入场与退场共用，r118）。
    function iosFrames(g, values) {
      const n = values.length, frames = [];
      for (let i = 0; i < n; i++) {
        const t = Math.max(0, Math.min(1, values[i]));
        const f = iosMenuFrame(t, g);
        const right = Math.max(0, g.toW - f.x1), bottom = Math.max(0, g.toH - f.y1);
        frames.push({
          offset: i / (n - 1),
          opacity: String(Math.min(1, t / 0.08)),
          clipPath: "inset(" + f.y0.toFixed(2) + "px " + right.toFixed(2) + "px " + bottom.toFixed(2) + "px "
            + f.x0.toFixed(2) + "px round " + f.corner.toFixed(2) + "px / "
            + f.head.toFixed(2) + "px " + f.head.toFixed(2) + "px " + f.foot.toFixed(2) + "px " + f.foot.toFixed(2) + "px)",
          transform: g.base + " translate3d(" + f.shiftX.toFixed(2) + "px," + f.shiftY.toFixed(2) + "px,0) rotate(" + f.lean.toFixed(3) + "deg)",
          transformOrigin: ((f.x0 + f.x1) / 2).toFixed(2) + "px " + ((f.y0 + f.y1) / 2).toFixed(2) + "px"
        });
      }
      return frames;
    }
    function iosMenuPlay(el, g) {
      const values = iosSpringValues(IOS_STIFF, IOS_DAMP);
      const frames = iosFrames(g, values);
      const dur = Math.round(((values.length - 1) / 60) * 1000);
      let anim = null;
      try { anim = el.animate(frames, { duration: dur, easing: "linear", fill: "backwards" }); } catch (e) { return 0; }
      try { el.__dshmIosAnim = anim; } catch (e) { }
      const done = () => {
        try { if (el.__dshmIosAnim === anim) el.__dshmIosAnim = null; } catch (e) { }
        try { anim.cancel(); } catch (e) { }
        animRelease(el);
      };
      try { anim.onfinish = done; anim.oncancel = () => animRelease(el); } catch (e) { }
      return dur;
    }


    // ── ④b 消失动效（第十三轮：用户「返回的动效也需要做，而不应该是直接消失」）──
    //   难点：DSH 浮层关闭 = React 同步卸载 DOM，没有「隐藏态」可播动画
    //   （probes/glass-round13b.mjs EXIT-TRACE：属性/样式零过渡、直接 REMOVED）。
    //   做法：卸载瞬间 deep-clone 一份（类名都在 ⇒ 玻璃照旧），按打标时定格的几何
    //   播一段反向 WAAPI（近距 = morph 收回气泡，远距 = 下沉淡出），播完即删。
    //   克隆去 id + 去打标属性 + pointer-events:none ⇒ 不干扰事件与取证口径。
    //   护栏：① reduce-motion 下跳过 ② 同一批卸载 >2 个视为 teardown（切会话等）跳过
    //   ③ 大祖先（>30 节点）整体卸载视为 teardown 跳过。
    const exitInfo = new WeakMap();   // 打标面板 → 定格几何（卸载后量不到，只能当时记）
    const farInfo = new WeakMap();    // role=dialog → 最后一次见到的 rect（入场是纯 CSS，不管）
    let exitCount = 0, overflowFixed = 0;
    // 退出动效预算（2026-10-21）：克隆整棵子树是同步成本，克隆后 210ms 又是一个合成层。
    // 并发上限 + 大子树直接跳过，否则「连续关闭很多浮层」会把主线程反噬。
    let exitActiveN = 0, exitSkipped = 0, exitPeak = 0;
    function exitCap() { return Math.max(1, Math.min(16, Math.round(num(cfg.maxExit, 3)))); }
    function exitAcquire() {
      if (exitActiveN >= exitCap()) return false;
      exitActiveN++;
      if (exitActiveN > exitPeak) exitPeak = exitActiveN;
      return true;
    }
    function exitRelease() { if (exitActiveN > 0) exitActiveN--; }
    // r67 低成本退场通道（纯 opacity / translate，合成器动画、零重绘）。
    //   动机：旧实现「超 maxExit 预算 ⇒ 直接消失」「祖先 >30 节点 ⇒ 直接消失」，
    //   结果最大的弹窗（设置窗 158 节点）关闭时**完全没有动效**。这里把非 morph 的
    //   退场统一接到一条成本极低的通道上 —— 能动画的都动，只是简化。
    let exitCheapN = 0, exitCheapPeak = 0, exitCheapSkipped = 0, exitCheapCount = 0;
    let exitReuseN = 0, exitCloneN = 0, exitBatched = 0, exitOverBudget = 0;
    let exitCostMs = 0, exitCostMax = 0, exitCostN = 0;
    function exitCheapCap() { return Math.max(2, Math.min(24, Math.round(num(cfg.exitCheap, 6)))); }
    function exitCheapAcquire() {
      if (exitCheapN >= exitCheapCap()) return false;
      exitCheapN++;
      if (exitCheapN > exitCheapPeak) exitCheapPeak = exitCheapN;
      return true;
    }
    function exitCheapRelease() { if (exitCheapN > 0) exitCheapN--; }
    function reduceOn() {
      try { return !cfg.forceMotion && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; }
    }
    function trackFar(el) {
      try {
        // r106：记账不再看「此刻」的 cfg.exit / cfg.far，也不再要求 fixed/absolute。
        //   设置面板自己是 position:relative（实测 VOzbGW_panel），旧闸门让它永远没有退场几何；
        //   用户中途开关 exit 也会让已开着的弹窗丢掉几何。真正的开关在 collectExit/playExit 时判。
        if (!cfg.on || !el || el.nodeType !== 1) return;
        const r = el.getBoundingClientRect();
        if (r.width < 100 || r.height < 100) return;
        if (r.width > window.innerWidth * 0.9 && r.height > window.innerHeight * 0.9) return;
        // r106：退场 WAAPI 只动 translate（不覆盖作者的 transform），但兜底摆位
        //   （prepareGhost 的 position:fixed）仍要减掉作者平移，否则会双算。
        const bt = baseTransformOf(el);
        let z = "";
        try { const cs = getComputedStyle(el); z = (cs.zIndex && cs.zIndex !== "auto") ? cs.zIndex : ""; } catch (e) { }
        farInfo.set(el, { x: r.left, y: r.top, w: r.width, h: r.height, far: true, z: z,
          base: bt ? bt.css : "", btx: bt ? bt.tx : 0, bty: bt ? bt.ty : 0 });
      } catch (e) { }
    }
    // r67：远距遮罩层拆件 —— 宿主把「遮罩 + 面板」当一整棵子树卸载（实测设置窗：被删的
    //   只有一个 `[role=presentation]` overlay、158 节点，里面包着 `role=dialog`）。
    //   整棵一起淡会连面板里的滚动/材质一起糊掉，所以拆成 mask + 每个 dialog 各自一段：
    //   mask opacity 1→0、面板 opacity 1→0 + 下沉 26px（与远距退场同规格）。
    function exitOverlayParts(el) {
      const parts = { mask: null, dialogs: [] };
      try {
        const kids = el.children || [];
        for (let i = 0; i < kids.length; i++) {
          const k = kids[i];
          if (!parts.mask && k.getAttribute && /(_mask|mask)/i.test(k.getAttribute("class") || "")) parts.mask = k;
        }
        const dl = el.querySelectorAll ? el.querySelectorAll(DIALOG_SEL + ':not([data-dshm-zoom])') : [];
        for (let i = 0; i < dl.length && i < 4; i++) parts.dialogs.push(dl[i]);
        // r106：类名不是稳定契约（改版/哈希一变就丢）。没有 mask 命中时，按「铺满 overlay、
        //   不是 dialog、自己有底或毛玻璃」认遮罩；否则整层深色底会在卸载瞬间硬消失。
        if (!parts.mask && parts.dialogs.length) {
          const or = el.getBoundingClientRect();
          if (or.width > 8 && or.height > 8) {
            for (let i = 0; i < kids.length; i++) {
              const k = kids[i];
              if (isDialogEl(k) || !k.getBoundingClientRect) continue;
              const kr = k.getBoundingClientRect();
              if (kr.width < or.width * 0.8 || kr.height < or.height * 0.8) continue;
              let kcs = null; try { kcs = getComputedStyle(k); } catch (e) { kcs = null; }
              if (!kcs) continue;
              if (kcs.backgroundColor !== "rgba(0, 0, 0, 0)" || kcs.backdropFilter !== "none") { parts.mask = k; break; }
            }
          }
        }
      } catch (e) { }
      return parts;
    }
    // r67：建鬼影并插回原位。
    //   默认**复用被删的原节点**（React 已经把它从树上摘下来了，我们只是把它插回去）：
    //   · 省掉 deep clone + 逐后代盖 data-dshm-ghost（实测 156 节点 = 0.7 + 0.6ms）
    //   · 祖先上下文 / 材质采样按构造逐字相同（原位插入的材质不变性本来就靠这一点）
    //   · 只清 id：复用节点会短暂留在 DOM 里，重复 id 会让宿主 getElementById 拿到鬼影
    //   克隆路径保留：`cfg.exitReuse:false`（A/B 取证用）或复用失败时回退 —— 旧实现逐字保留。
    function prepareGhost(el, info, ctx, reuse) {
      let g = null, reused = false;
      try {
        if (reuse) {
          g = el;
          reused = true;
          g.removeAttribute("id");
          const ids = g.querySelectorAll ? g.querySelectorAll("[id]") : [];
          for (let i = 0; i < ids.length; i++) ids[i].removeAttribute("id");
        } else {
          g = el.cloneNode(true);
          // ⚠ 历史红线：ATTR_MARK（data-dshm-glass）既是「已打标」标记又是所有材质规则的选择器
          //   —— 剥掉它鬼影材质会掉到下一档（泛白玻璃）。克隆必须逐属性保留。
          g.removeAttribute("id");
          try {
            const all = g.querySelectorAll ? g.querySelectorAll("*") : [];
            for (let i = 0; i < all.length; i++) { all[i].setAttribute("data-dshm-ghost", ""); all[i].removeAttribute("id"); }
          } catch (e) { }
        }
        // r27b：鬼影不能继承 carry（carry 规则 !important 且特异性高于 ghost 的 animation:none，
        //   会让退场鬼影重播 180ms 滑移）。
        try { g.removeAttribute(CARRY_ATTR); } catch (e) { }
        g.setAttribute("data-dshm-exit", "");
        g.setAttribute("aria-hidden", "true");
        // r111：退场鬼影是在 clip-path morph 里逐帧重画的，别带着 iOS 26 的 SVG
        //   位移滤镜（每帧重采样 backdrop）。保留同族霜化，只摘 url(#f)。
        try {
          if (g.hasAttribute("data-dshm-ios26")) {
            const bf = g.style.getPropertyValue("backdrop-filter") || "";
            const cheap = bf.replace(/url\([^)]*\)\s*/, "");
            if (cheap) {
              g.style.setProperty("backdrop-filter", cheap, "important");
              g.style.setProperty("-webkit-backdrop-filter", cheap, "important");
            }
          }
        } catch (e) { }
        const st = g.style;
        st.pointerEvents = "none";
        if (info.ox) st.transformOrigin = info.ox + " " + info.oy;
        let inPlace = false;
        // r106：原生 <dialog> 一旦离开文档就退出 top layer，插回时拿到的是非模态 UA 样式
        //   （position:absolute + margin:auto）⇒ 鬼影会跳位。直接走下面的视口几何兜底。
        const forceFixed = el.tagName === "DIALOG";
        try {
          if (!forceFixed && ctx && ctx.parent && ctx.parent.isConnected) {
            if (ctx.next && ctx.next.isConnected && ctx.next.parentNode === ctx.parent) ctx.parent.insertBefore(g, ctx.next);
            else ctx.parent.appendChild(g);
            inPlace = true;
          }
        } catch (e) { inPlace = false; }
        if (!inPlace && info.farOverlay) {
          // overlay 自己是 position:fixed 铺满视口 ⇒ 插回 body 就能复原位置
          //（collectExit 阶段节点已卸载、量不到 rect，只能这样兜）。
          try { document.body.appendChild(g); inPlace = true; } catch (e) { inPlace = false; }
        }
        if (!inPlace) {
          // 兜底：视口几何（box-sizing 必须显式，否则 padding/border 会把盒子撑宽 —— 实测 +8px）
          st.boxSizing = "border-box";
          st.position = "fixed";
          // r58：info.x/y 是视觉矩形，而鬼影身上还带着作者那条类名 transform（且关键帧也复合了
          //   base）⇒ 摆放 left/top 必须减掉平移量，否则 base 会被算两次。
          st.left = (info.x - (info.btx || 0)).toFixed(1) + "px";
          st.top = (info.y - (info.bty || 0)).toFixed(1) + "px";
          st.width = (info.ow || info.w).toFixed(1) + "px";
          st.height = (info.oh || info.h).toFixed(1) + "px";
          st.margin = "0";
          if (info.z) st.zIndex = info.z;
          document.body.appendChild(g);
        }
        if (reused) exitReuseN++; else exitCloneN++;
        return { g: g, reused: reused };
      } catch (e) {
        try { if (g && g !== el) g.remove(); } catch (e2) { }
        return null;
      }
    }
    // r67：播一段退场（替代旧的 exitClone）。分档：
    //   · morph（气泡收回 clip + 阴影代理）= 每帧重绘 ⇒ 吃 maxExit；**超预算降级为纯淡出**，不再直接消失
    //   · overlay / far / slide / 纯淡出 = opacity + translate（合成器动画）⇒ 走 exitCheap（更高并发）
    //   · busyGuard（流式 / 帧节奏饱和）仍然整段跳过（r25/r31 口径不放宽）
    function playExit(el, info, ctx) {
      if (!cfg.on || !cfg.exit || reduceOn()) return null;
      if (!el || !info) return null;
      const t0 = performance.now();
      const subtree = el.getElementsByTagName ? el.getElementsByTagName("*").length : 0;
      // 流式/高负载：不建鬼影、不播退场（克隆 + 插入 + WAAPI 是 210ms 的额外合成层）。
      if (busyNow()) { busyExitSkips++; exitSkipped++; return null; }
      const overlay = !!info.farOverlay;
      const farVisual = !overlay && !!info.far;
      const slideVisual = !overlay && !farVisual && !!info.slide && !info.nomorph && !!info.bubble;
      const morphVisual = !overlay && !farVisual && !slideVisual && !info.nomorph && !!info.bubble
        && !!info.w && !!info.h && subtree <= 120;
      let tier = morphVisual ? "morph" : "light";
      if (tier === "morph" && !exitAcquire()) { tier = "light"; exitOverBudget++; }
      if (tier === "light" && !exitCheapAcquire()) { exitCheapSkipped++; exitSkipped++; return null; }
      const res = prepareGhost(el, info, ctx, cfg.exitReuse !== false);
      if (!res) {
        if (tier === "morph") exitRelease(); else exitCheapRelease();
        exitSkipped++;
        return null;
      }
      const g = res.g;
      let anims = [], dur = 0;
      try {
        let visual = "fade";
        if (overlay) visual = "overlay";
        else if (farVisual) visual = "far";
        else if (slideVisual) visual = "slide";
        else if (morphVisual && tier === "morph") visual = "morph";
        // r58：作者定位变换要复合进鬼影关键帧 —— 否则 WAAPI 首帧 `transform:none` 会把宿主
        //   Tooltip 的 `translate(-50%,-100%)` 一起丢掉，鬼影消失瞬间整块偏移。
        const bpf = info.base ? info.base + " " : "";
        const idleTf = info.base ? info.base + " translateZ(0)" : "none";
        const ease = "cubic-bezier(.42,0,1,1)";
        if (visual === "overlay") {
          dur = 180;
          const parts = exitOverlayParts(g);
          const opt = { duration: dur, easing: ease, fill: "forwards" };
          if (parts.mask) {
            try { anims.push(parts.mask.animate([{ opacity: 1 }, { opacity: 0 }], opt)); } catch (e) { }
          }
          for (let i = 0; i < parts.dialogs.length; i++) {
            const d = parts.dialogs[i];
            // r106：原生 dialog 退出 top layer 后 UA 样式会变，先把鬼影钉回入场时的视口矩形。
            if (d.tagName === "DIALOG") {
              const fi = farInfo.get(d);
              if (fi) {
                try {
                  d.style.position = "fixed"; d.style.inset = "auto"; d.style.margin = "0";
                  d.style.left = (fi.x - (fi.btx || 0)).toFixed(1) + "px";
                  d.style.top = (fi.y - (fi.bty || 0)).toFixed(1) + "px";
                  d.style.width = fi.w.toFixed(1) + "px";
                  d.style.height = fi.h.toFixed(1) + "px";
                } catch (e) { }
              }
            }
            try {
              // r106：只动 translate + opacity。旧版首帧写 transform:translate3d(0,0,0)，
              //   会把宿主自己的居中 transform 整条替掉（r58 在近距档修过，远距档漏了）。
              anims.push(d.animate([{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: "0 26px" }], opt));
            } catch (e) { }
          }
          // 结构变了（没有 mask / 没有 dialog）就整层淡出，别硬切。
          if (!anims.length) anims.push(g.animate([{ opacity: 1 }, { opacity: 0 }], opt));
        } else if (visual === "far" || visual === "slide") {
          dur = 180;
          // r106：translate 通道（与收窄用独立 translate 同理）⇒ 不覆盖宿主的 transform。
          anims.push(g.animate([{ translate: "0 0", opacity: 1 }, { translate: "0 26px", opacity: 0 }],
            { duration: dur, easing: ease, fill: "forwards" }));
        } else if (visual === "morph" && cfg.motionStyle === "ios" && info.ios) {
          // r118：iOS 档的退场 = 同一滴液体倒着收回去（glisse 的离场弹簧 121/15.4）。
          const values = iosSpringValues(121, 15.4, 1, 0, 18);
          const kf = iosFrames(info.ios, values);
          dur = Math.round(((values.length - 1) / 60) * 1000);
          anims.push(g.animate(kf, { duration: dur, easing: "linear", fill: "forwards" }));
        } else if (visual === "morph") {
          const b = info.bubble;
          const ri = Math.max(0, info.w - b.left - b.w), bt = Math.max(0, info.h - b.top - b.h);
          // ⚠ 死区 offset 0.12（不是 0.7）：入场弹簧走「起手即动、前重」，退场必须镜像它，
          //   否则先静止 ~88% 时长再一口气 snap = 用户报的「停一下突然消失」。
          const kf = [
            { clipPath: "inset(0 0 0 0 round " + info.r1 + ")", transform: idleTf, opacity: 1, offset: 0 },
            { clipPath: "inset(0 0 0 0 round " + info.r1 + ")", transform: idleTf, opacity: 1, offset: 0.12 },
            { clipPath: "inset(" + b.top.toFixed(1) + "px " + ri.toFixed(1) + "px " + bt.toFixed(1) + "px " + b.left.toFixed(1) + "px round " + b.r0.toFixed(1) + "px)",
              transform: bpf + "translate3d(" + info.dx + "px," + info.dy + "px,0) scale(" + info.sx + "," + info.sy + ")", opacity: 0, offset: 1 }
          ];
          // r29：effect 级 easing 必须 linear（offset 落在缓动后进度空间），逐段缓动写进关键帧。
          for (let ki = 0; ki < kf.length - 1; ki++) {
            kf[ki] = Object.assign({}, kf[ki], { easing: ki === kf.length - 2 ? ease : "linear" });
          }
          dur = info.tip ? 150 : 210;
          anims.push(g.animate(kf, { duration: dur, easing: "linear", fill: "forwards" }));
        } else {
          // 纯淡出：nomorph / 无气泡几何 / 子树过大 / 超 maxExit 预算降级的 morph。
          dur = info.tip ? 120 : (morphVisual ? 160 : 140);
          anims.push(g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur, easing: ease, fill: "forwards" }));
        }
        // r114：与入场同理，先让第一帧画出来再走时钟。弹窗关闭往往紧跟着 React 卸载 +
        //   样式失效的长任务，不压住的话 150–210ms 的退场会被整段吞掉（只看到瞬间消失）。
        try {
          const held = anims.slice();
          for (const a of held) a.pause();
          requestAnimationFrame(() => requestAnimationFrame(() => {
            for (const a of held) { try { a.play(); } catch (e) { } }
          }));
        } catch (e) { }
        exitCount++;
        if (tier !== "morph") exitCheapCount++;
        exitCostN++;
        const cost = performance.now() - t0;
        exitCostMs += cost;
        if (cost > exitCostMax) exitCostMax = cost;
        let exitDone = false;
        const kill = () => {
          if (exitDone) return;
          exitDone = true;
          if (tier === "morph") exitRelease(); else exitCheapRelease();
          // 复用鬼影里还留着打标（否则材质在动画中途就被摘掉）⇒ 这里才 unmark。
          // 克隆路径的 unmark 由 onMutations 的 releaseTree 立刻做（克隆没有真实状态要留）。
          if (res.reused) { try { releaseTree(g); } catch (e) { } }
          try { g.remove(); } catch (e) { }
        };
        let all = null;
        try { all = Promise.all(anims.map((a) => (a && a.finished) ? a.finished.catch(() => { }) : Promise.resolve())); } catch (e) { all = null; }
        if (all) all.then(kill, kill);
        setTimeout(kill, dur + 400);
        // r28：把鬼影句柄交回去 —— onMutations 会把它挂到 tipSwap 上，若紧接着新气泡出现
        //   （上下文洞察 hovertip 跨格），tipCarryGeo() 立刻取消它并从它的当前位置接手。
        return g;
      } catch (e) {
        try { g.remove(); } catch (e2) { }
        if (tier === "morph") exitRelease(); else exitCheapRelease();
        if (res.reused) { try { releaseTree(g); } catch (e3) { } }
        return null;
      }
    }
    // 溢出收窄（第十三/十四轮）：任何**浮层小窗**都不许越过视口边缘。
    //   触发一次记一次数（stats().overflowFixed）。两个来源：
    //     ① 打标路径（mark → clampOverflow）：官方菜单/提示
    //     ② 指针路径（mouseover 去抖 90ms 后扫 TIP_SEL）：第三方小窗（实测
    //        dsh-file-drop 的 .dsh-paperclip-tip、dsh-ocg-tip 既无 role=tooltip、
    //        也不吃官方 _bubble 的 max-width，宽度完全由自己的 CSS 决定 ⇒ 只能这样兜）
    //   只改 max-width（最小侵入），原值记在 WeakMap 里，不再溢出就还原。
    //   ⚠ 必须在**定位完成之后**再量：浮动库是先挂载再摆位，所以打标路径做
    //     rAF 三次复核（0/80/240ms），指针路径另算一次。
    const clamp0 = new WeakMap();
    const shift0 = new WeakMap();   // 位移兜底：原 translate 属性值（'' = 本来没有；r19 起走 translate 通道）
    const TIP_SEL = '[role="tooltip"],[class*="-tip"],[class*="_tip"],[class*="tooltip"],[class*="Tooltip"]';
    function tryClamp(el) {
      // r31：关掉动效后可能还有 clampOverflow 排下的 rAF/80/240ms 复核；
      // 关态直接不写几何（否则会给已还原的元素重新挂 data-dshm-clamped / 改行内样式）。
      if (!cfg.on) return;
      if (!el || !el.isConnected) return;
      // 幽灵不参与（马上要被删）。⚠ r19 起**已打标的不跳过**：
      // round13–r18 这里连 ATTR_MARK 一起跳过，而 mark() 又是在打标**之后**才调
      // clampOverflow ⇒ 所有已打标浮层的收窄复核全部落空（实测 marked=true、
      // right=1760 越界、overflowFixed=0，probes/glass-round49.mjs）。
      // 旧跳过理由是「transform 归弹簧动画」—— r19 位移已换到独立 translate 通道，
      // 与动画叠加生效，不再打架。
      try { if (el.hasAttribute && (el.hasAttribute("data-dshm-exit") || el.hasAttribute("data-dshm-ghost"))) return; } catch (e) { }
      // 入场动画进行中**不写几何**：改 max-width/translate 会在动画中途触发重排 ⇒
      // 用户看到「弹窗先出现、再跳一下」。等这一代动画结束再复核一次（指针路径的提示
      // 只有一次 90ms 扫描，不减这一次延迟复核就会漏收窄）。
      if (animBusy(el)) {
        if (!el.__dshmClampWait) {
          el.__dshmClampWait = 1;
          const wait = animRemain(el) + 60;
          try {
            setTimeout(() => {
              try { delete el.__dshmClampWait; } catch (e) { }
              try { tryClamp(el); } catch (e) { }
            }, wait);
          } catch (e) { }
        }
        return;
      }
      const iw = window.innerWidth, ih = window.innerHeight;
      const rectOf = () => { try { return el.getBoundingClientRect(); } catch (e) { return null; } };
      const tiny = (r) => !r || r.width < 8 || r.height < 8;
      const over = (r) => r.right > iw - 4 || r.left < 4 || r.width > iw - 16
        || r.bottom > ih - 8 || r.top < 8;
      // ── 收敛式两段决策（r19b）：每次调用都先暂撤已有修正、基于自然盒决策 ──
      //   旧写法按「当前盒（含上次修正）」决策：max-width 与 translate 在连续复核间
      //   互相踩（限了又还、移了又撤），落到 maxw=239px + 仍越界 139px 的非收敛态。
      //   新写法是幂等的：同几何下重复调用收敛到同一 (cap, shift)，不再震荡。
      //   计数只在**真正写入不同值**时 +1（旧写法每次命中都 +1，fx 虚胖 11/次）。
      let r = rectOf();
      if (tiny(r)) return;
      const hasFix = clamp0.has(el) || shift0.has(el);
      if (!over(r) && !hasFix) return;   // 纯读快路径：界内且无修正，零写入
      // 计数语义：每个浮层从「未修正→已修正」只记一次（旧写法每次复核命中都 +1，
      // 同一浮层一生能刷出十几次，遥测虚胖）。moved 后换档不重记，近似但稳定。
      let wrote = false;
      const count = () => { if (!hasFix && !wrote) { wrote = true; overflowFixed++; } };
      // 暂撤：还 max-width 原值、去 translate，量自然盒
      // （map 条目先留着：自然盒进界则删（值已还），越界则继续用原值做基准）
      try {
        if (clamp0.has(el)) { const o = clamp0.get(el); if (o) el.style.setProperty("max-width", o); else el.style.removeProperty("max-width"); }
        if (shift0.has(el)) { const o = shift0.get(el); if (o) el.style.setProperty("translate", o); else el.style.removeProperty("translate"); }
      } catch (e) { }
      const n = rectOf() || r;   // 自然盒（暂撤失败就退回当前盒，不抛）
      if (tiny(n)) return;
      // 自然盒进界 ⇒ 修正永久归还
      if (!over(n)) {
        try {
          if (clamp0.has(el)) clamp0.delete(el);
          if (shift0.has(el)) shift0.delete(el);
          el.removeAttribute("data-dshm-clamped");
        } catch (e) { }
        return;   // 暂撤时已经写回原值，无需再写
      }
      // 自然盒越界 ⇒ 先算限宽
      let cap = 0;
      if (n.right > iw - 4) cap = Math.max(120, Math.floor(iw - n.left - 12));
      else if (n.left < 4) cap = Math.max(120, iw - 16);
      else if (n.width > iw - 16) cap = iw - 16;
      try {
        if (cap > 0 && cap < n.width) {
          if (!clamp0.has(el)) clamp0.set(el, el.style.getPropertyValue("max-width") || "");
          const want = cap + "px", cur = el.style.getPropertyValue("max-width");
          if (cur !== want) { el.style.setProperty("max-width", want); count(); }
        } else if (clamp0.has(el)) {
          const o = clamp0.get(el);
          const cur = el.style.getPropertyValue("max-width");
          if (o) { if (cur !== o) { el.style.setProperty("max-width", o); count(); } }
          else if (cur) { el.style.removeProperty("max-width"); count(); }
          clamp0.delete(el);
        }
      } catch (e) { }
      // ── 位移兜底（round17 建、r19 换道）：限宽对**不可断行**的内容无效
      //   （.lc-tip max-content / .dsh-ocg-tip nowrap），仍然出界就整体平移进来。
      //   r19 把通道从 `transform` 换成独立的 CSS `translate` 属性：
      //   浮动库/弹簧动画写的是 `transform`，两者会**叠加生效**互不覆盖 ——
      //   这正是「加号/文件/上下文 hover 预览位置仍然不对」的根因之一：
      //   那些小窗由定位库拿 transform 摆位，旧代码见 owns 就直接放弃位移。
      //   translate 与 transform 叠加（先 translate 后 transform），8px 边距，
      //   垂直方向同样兜住。原值记 shift0，进界即还。
      try {
        const r2 = rectOf() || n;
        let dx = 0, dy = 0;
        if (r2.right > iw - 8) dx = (iw - 8) - r2.right;
        if (r2.left + dx < 8) dx = 8 - r2.left;
        if (r2.bottom > ih - 8) dy = (ih - 8) - r2.bottom;
        if (r2.top + dy < 8) dy = 8 - r2.top;
        if ((dx || dy)) {
          if (!shift0.has(el)) shift0.set(el, el.style.getPropertyValue("translate") || "");
          const px = Math.abs(dx) > 4000 ? 4000 * Math.sign(dx) : dx;
          const py = Math.abs(dy) > 4000 ? 4000 * Math.sign(dy) : dy;
          const want = px.toFixed(1) + "px " + py.toFixed(1) + "px", cur = el.style.getPropertyValue("translate");
          if (cur !== want) { el.style.setProperty("translate", want); count(); }
        } else if (shift0.has(el)) {
          const o = shift0.get(el), cur = el.style.getPropertyValue("translate");
          if (o) { if (cur !== o) { el.style.setProperty("translate", o); count(); } }
          else if (cur) { el.style.removeProperty("translate"); count(); }
          shift0.delete(el);
        }
      } catch (e) { }
      // r20 诊断标记：修正生效中就挂绿框候选（CSS 看 ⓾，需设置页打开高亮开关）。
      // 放最后统一同步一次 ⇒ 上面任何分支的增删在这里收敛，不会漏。
      try {
        if (clamp0.has(el) || shift0.has(el)) el.setAttribute("data-dshm-clamped", "");
        else el.removeAttribute("data-dshm-clamped");
      } catch (e) { }
    }
    function clampOverflow(el) {
      if (el.__dshmClamped) return;
      el.__dshmClamped = 1;
      const kick = () => { try { tryClamp(el); } catch (e) { } };
      const busy = busyNow();
      try { requestAnimationFrame(kick); } catch (e) { }
      // 忙时不要每 80/240ms 强制一次布局：流式期间布局树本来就是脏的，每次 rect 读取都可能
      // 触发整页重排，正好砸在动画帧上。忙时只保留「动画结束后一次」的复核。
      if (!busy) {
        try { setTimeout(kick, 80); } catch (e) { }
        try { setTimeout(kick, 240); } catch (e) { }
      }
      // r19 第四踢：入场弹簧最长 438ms，此时几何已落定，用稳定盒重算一次，
      // 收掉前三踢在动画中场量到的 transient 位移。开销：每个浮层一生多一次 rect 读取。
      try { setTimeout(kick, busy ? 700 : 600); } catch (e) { }
    }

    // ── 祖先的 Backdrop Root（第九轮：用户报「斜杠菜单背景没有模糊效果」）──────────
    //   CSS Filter Effects：**带 `backdrop-filter` 的元素会成为它后代的 Backdrop Root**，
    //   后代自己的 `backdrop-filter` 只能采到「该 root 内部画过的内容」，采不到页面。
    //   实测（probes/motion-slash-blur-diag.mjs，黑白条纹垫底 + 把面板底色打透明）：
    //     · 命令面板（祖先 `uV2eYG_card` 带 backdrop-filter）：开/关面板自己的 bf
    //       **只差 MAE 0.8**，区域里是原封不动的条纹（sd 120）⇒ **毛玻璃完全空转**；
    //       把**祖先**的 bf 关掉 ⇒ **MAE 113**、条纹变平坦（sd 23.7）⇒ 这时才真正在模糊。
    //     · 对照 · 模型选择器（挂 body 下，无 backdrop root）：开/关 bf **MAE 17.0**（sd 25.2→36.2）⇒ 正常。
    //   解法：临时把祖先的 `backdrop-filter` **搬到它的 `::before` 伪元素上** ——
    //   伪元素不是任何元素的**祖先**，所以「玻璃照旧、root 消失」，后代重新采得到页面。
    //   ⚠ 同一招在本工作区已有先例（AGENTS §4.3：左栏要放毛玻璃只能放 ::before，
    //     否则会把设置弹窗关进左栏盒子）。
    //   ⚠ 引用计数：多个浮层可能共用一个祖先，最后一个撤走时才还原。
    const rootRefs = new Map();
    function norootOn(anc, bfIn) {
      const n = (rootRefs.get(anc) || 0) + 1;
      rootRefs.set(anc, n);
      if (n > 1) return;
      try {
        const bf = bfIn || getComputedStyle(anc).backdropFilter;
        if (!bf || bf === "none") { rootRefs.delete(anc); return; }
        anc.style.setProperty("--dshm-anc-bf", bf);
        anc.setAttribute("data-dshm-noroot", "");
      } catch (e) { rootRefs.delete(anc); }
    }
    function norootOff(anc) {
      const n = (rootRefs.get(anc) || 0) - 1;
      if (n > 0) { rootRefs.set(anc, n); return; }
      rootRefs.delete(anc);
      try { anc.removeAttribute("data-dshm-noroot"); anc.style.removeProperty("--dshm-anc-bf"); } catch (e) { }
    }
    // 给这个浮层解开到 body 之间**所有** backdrop root（通常只有一层，最多扫 32 层）
    // ⚠ r22：上限 8 → 32。实测（/tmp/r22b.mjs）设置对话框里的浮层够不到自己的
    //   祖先 backdrop root：酒馆预设面板的祖先链上**唯一**带 bf 的是 `VOzbGW_panel`，
    //   它正好在第 **9** 层 —— 旧上限 `i < 8` 差一层摸不到 ⇒ 对话框仍是 Backdrop Root
    //   ⇒ 面板自己的 backdrop-filter 只能采样对话框**内部**（面板底下是空的）
    //   ⇒ 这就是用户报的「弹窗背景没有模糊效果」。
    //   32 仍是有限值（防退化结构上的超长链），而正常浮层到 body 只有 4–12 层。
    // ⚠ 2026-10-21：这是**每个浮层最大的同步样式读取**（最多 32 层 × getComputedStyle）。
    //   同一入口（父节点相同）连续开合的浮层，祖先链在 1s 内不可能变 ⇒ 缓存整条链。
    //   缓存命中时连 bf 值都复用（不再 getComputedStyle），只补引用计数。
    const rootChain = new WeakMap();   // 浮层父节点 → { list:[{el,bf}], ts }
    let rootCacheHit = 0;
    function unrootAncestors(el) {
      const start = el.parentElement;
      const now = performance.now();
      const hit = start && rootChain.get(start);
      if (hit && now - hit.ts < 1000) {
        const list = [];
        for (let i = 0; i < hit.list.length; i++) {
          const p = hit.list[i].el;
          if (p && p.isConnected) { norootOn(p, hit.list[i].bf); list.push(p); }
        }
        if (list.length) { el.__dshmRoots = list; rootCacheHit++; }
        return;
      }
      const list = [], chain = [];
      try {
        for (let p = el.parentElement, i = 0; p && p !== document.body && p !== document.documentElement && i < 32; p = p.parentElement, i++) {
          const bf = getComputedStyle(p).backdropFilter;
          if (bf && bf !== "none") { norootOn(p, bf); list.push(p); chain.push({ el: p, bf: bf }); }
        }
      } catch (e) { }
      if (start) rootChain.set(start, { list: chain, ts: now });
      if (list.length) el.__dshmRoots = list;
    }

    // `retry` 只用于「先挂载、后摆位」的浮层（见 notReady）：等一帧再量，最多重试 3 次。
    // `defer` 只用于**观察器路径**：把整次打标推迟一帧 —— ⚠ rAF 回调在「更新渲染」阶段、
    //   首次绘制**之前**执行，所以观感上没有多出一帧未动画的画面；换来的是能等到
    //   同一个 commit 里后填的内容落定。实测必需：命令面板 `_3e4SsG_menu` 插入时高 120，
    //   内容填完是 328 —— 打标太早会把起始气泡、裁剪盒、阴影代理全按 120 算
    //   （第七轮就是这样，用户报「斜杠菜单的阴影没有实时计算」）。
    function mark(el, kind, retry, defer, noRecheck) {
      if (!cfg.on || !cfg.glass) return;
      if (defer && !el.__dshmPending) {
        try {
          el.__dshmPending = 1;
          requestAnimationFrame(() => { try { delete el.__dshmPending; } catch (e) { } mark(el, kind, retry, false, noRecheck); });
          return;
        } catch (e) { }
      }
      if (kind === KIND_TIP && !cfg.tips) return;
      if (el.hasAttribute(ATTR_MARK)) return;
      // 布局还没落定 ⇒ 一帧后再来。**不要**在这里失败退出：官方有菜单是先
      // `visibility:hidden;top:0;left:0` 挂上去、量完再摆位的。
      if (notReady(el)) {
        const n = (retry || 0) + 1;
        if (n <= 3) { try { requestAnimationFrame(() => mark(el, kind, n)); } catch (e) { } }
        else skipped++;
        return;
      }
      const W = el.offsetWidth || el.getBoundingClientRect().width;
      const H = el.offsetHeight || el.getBoundingClientRect().height;
      if (W < 8 || H < 8) { skipped++; return; }
      // r28：先把 hovertip 的挂载期 left/top 过渡取消掉 —— W/H 的读取已经触发过一次样式计算，
      //   过渡若已被创建就在这一刻；取消后下面量到的才是**落位后的真实几何**（carry 起点依赖它）。
      let isTipEl = false;
      try { isTipEl = isHoverTip(el); } catch (e) { isTipEl = false; }
      if (isTipEl) cancelTipMoveTransitions(el);
      // r58：作者定位变换（宿主 Tooltip 的 `translate(-50%,-100%)` 之类）。必须在任何
      //   行内写入之前取 —— 之后 transform-origin / --dshm-* 都还是干净的。
      let btf = null;
      try { btf = baseTransformOf(el); } catch (e) { btf = null; }
      // r27：悬浮预览卡（会话行/工作区行 HoverCard）换行 =「连贯气泡」：
      //   同一批 Mutation（删旧卡 + 加新卡）里，新卡从旧卡的位置/尺寸起步，用纯 transform
      //   的短滑移（180ms）长大到位（不重播 clip morph、不建阴影代理）；旧卡不播鬼影退场。
      //   首次出现 / 最终离开仍走完整液态 morph + 鬼影（与 navbar 预览一致）。
      let carry = null;
      // r71：滚动风暴里首卡没有前卡可接 ⇒ 不跑 clip morph（每帧重画整块玻璃卡）也不建
      //   阴影代理，只跑 CSS 的 cheap veil（opacity，合成器动画）；滚动停下即恢复。
      let hoverFast = false;
      // r74：钉位切换（onMutations 预扫已写行内 transform + HOVER_PIN_ATTR，见 hoverPinCandidate）
      let hoverPinned = false;
      // r66：这一代的「是不是会话预览卡」只判一次（内部要 getComputedStyle，别重复花）。
      //   命中即打 HOVER_ATTR：CSS 提示档靠它配速，不再依赖 `body >` 层级 / role。
      let isHoverEl = false;
      try { isHoverEl = !isTipEl && isHoverPreviewCard(el); } catch (e) { isHoverEl = false; }
      if (isHoverEl) {
        // r73：hoverLiveN 只给「滚轮时有没有卡要收」这个热路径做 O(1) 判据 —— wheel 事件
        //   可能 60/s，不能每次都全页 querySelectorAll。
        if (!el.hasAttribute(HOVER_ATTR)) { hoverLiveN++; hoverLiveSet.add(el); }
        el.setAttribute(HOVER_ATTR, "");
      }
      if (isTipEl) {
        // r28：跨格连贯气泡（旧 hovertip 的鬼影已被 tipCarryGeo 收掉）
        try { carry = tipCarryGeo(el); } catch (e) { carry = null; }
      } else if (isHoverEl) {
        // ── r74/r75：预览小窗 = navbar 语义 + 保留切换动效（m00001 + m00462 + m00650）──
        //   用户 m00462：「我希望的是想 navbar 一样，之前小窗间切换的动效还是需要的，只是说，
        //   如果两个预览小窗临近，位置合理，就不改变小窗的位置，只改变内容」。
        //   用户 m00650：「会出现两个窗口重叠的情况」⇒ 官方 navbar 预览**任何时刻只有一个元素**，
        //   所以钉位切换不能再做「旧卡垫层淡出 + 新卡淡入」（两层同时可见 = 两个窗口）。
        //   于是分三档：
        //     ① 临近换行（预扫已在绘制前把新卡钉在旧卡位置、打 HOVER_PIN_ATTR）⇒ 不 carry、
        //        不 cheap、不播任何入场动画（CSS pin 档 animation:none）：位置由行内 transform
        //        固定、内容就地换 —— 单窗口，等价 navbar 的「内容即换」；旧卡当场消失。
        //     ② 远距换行 ⇒ 照 r27 的「连贯气泡」carry 纯平移滑过去（切换动效保留，不缩放）；
        //     ③ 首次出现 ⇒ 完整液态（HOVERQ 204ms clip+tf）；滚动风暴里没有前卡可接 ⇒ cheap veil。
        hoverPinned = el.hasAttribute(HOVER_PIN_ATTR);
        const nowH = performance.now();
        hoverGapMs = nowH - lastHoverCardTs;
        lastHoverCardTs = nowH;
        if (hoverPinned) {
          carry = null;
          hoverFast = false;
        } else {
          try { carry = hoverCarryGeo(el); } catch (e) { carry = null; }
          // r71：滚动风暴里首卡没有前卡可接 ⇒ 不跑 clip morph / 不建代理，只跑 cheap veil。
          if (!carry && scrollStorm() && hoverGapMs < 700) hoverFast = true;
        }
        try {
          if (!hoverPinned && !carry && !el.hasAttribute(HOVER_HIDE_ATTR) && hoverSuppressed()) hideHoverCard(el);
          if (el.hasAttribute(HOVER_HIDE_ATTR)) scheduleHoverReveal(HOVER_SETTLE_MS);
        } catch (e) { }
      }
      const t0 = performance.now();
      const mk0 = t0;
      let mkGeo = 0, mkMat = 0, mkAnim = 0;
      try {
        snap(el);
        // 本代打标只读**一次** computedStyle：markMaterialGap / 圆角 / z-index / 阴影
        // 四处共用（r23 是各读一次，属于单次点开 52ms 长任务里我们自己那块同步成本）。
        let _cs = null;
        const csOf = () => (_cs || (_cs = getComputedStyle(el)));
        // r113：getComputedStyle 返回的是**活对象** —— 写完行内样式再读任一属性都会强制
        //   重算样式（markPerf 实测 ~55ms/弹窗，全落在「其余」段）。这里在任何写操作
        //   之前把后面要用的原始值一次取完，后面 4 处读取全部改成这些常量。
        const csPre = csOf();
        const zPre = csPre.zIndex, shPre = csPre.boxShadow, posPre = csPre.position;
        const radPre = parseFloat(csPre.borderTopLeftRadius) || 20;
        // ── 材质补齐（第八轮）：表面自己**没有**毛玻璃时，补上与菜单同一档的配方 ──
        //   实测（probes/motion-health.mjs）：子代理 `role=tree` / 后台任务 `ul` / 会话行悬浮卡
        //   都吃了 `--dsw-specific-menu` 的底色，但 computed `backdrop-filter` = none
        //   ⇒ 看起来是「半透明但不毛玻璃」。原因不在我们，是 `dsh-glass-patch` 的 role 名单里
        //   没有 `tree` / 无 role 的元素。补丁放在**样式表**里（不是行内），且只引用同一批
        //   `--dsp-*` / `--we-*` token ⇒ 与模型选择器逐字段同源。
        //   ⚠ 只在「本该有玻璃」的条件下补：自身有背景（半透明）时才需要；
        //     完全不透明的（如会话行悬浮卡 `rgb(44,44,46)`）加了也看不见，交给背景规则去统一。
        mkGeo = performance.now() - mk0;
        markMaterialGap(el, csOf);
        // ⚠ 必须**在**标记之后、动画开始之前做：只对「自己本来就有毛玻璃」的浮层做，
        //   否则会把祖先的玻璃白白搬走却没人补回来（`data-dshm-nobf` 的补丁写在样式表里，
        //   它也会被 backdrop root 限制，同样需要解锁）。
        // r56：浮层若直接挂在「玻璃弹窗」里，**不要**把弹窗的 backdrop-filter 搬到 ::before ——
        //   弹窗就是它的玻璃底/背景根，搬走 = 弹窗自己变成半透明裸板（实测 PUA 弹窗整块透出下层内容）。
        //   菜单自己的 backdrop-filter 采样弹窗内部即可（视觉上仍是弹窗玻璃上的那杯）。
        if (cfg.material && cfg.mat === "inherit" && !insideMarkedDialog(el)) unrootAncestors(el);
        if (cfg.material && (cfg.mat === "refract" || cfg.mat === "ios26")) {
          const radius = radPre;
          if (cfg.mat === "ios26") {
            ios26Paint(el, W, H, radius);
          } else {
            const fil = ensureFilter(W, H, radius);
            // 滤镜顺序照抄参考实现：位移在前，其后只做极轻的柔和与提亮。
            const stack = "url(#" + fil.id + ") blur(" + cfg.blur + "px) contrast(1.18) brightness(1.05) saturate(" + cfg.sat + ")";
            el.style.setProperty("backdrop-filter", stack, "important");
            el.style.setProperty("-webkit-backdrop-filter", stack, "important");
            el.style.setProperty("background-color", "rgb(var(--dshm-glass-tint) / " + cfg.tint.toFixed(2) + ")", "important");
            el.style.setProperty("box-shadow", "0 12px 34px rgb(0 0 0 / .30)", "important");
          }
        }
        mkMat = performance.now() - mk0 - mkGeo;
        // 起始裁剪盒 = 以锚点为中心的一个小圆（rect morph 的起点）；顺带算展开原点
        const ae = anchorEl(el);
        const aV = (ae && ae.getBoundingClientRect) ? ae.getBoundingClientRect() : null;
        const rV = el.getBoundingClientRect();
        // r58：clip-path / transform 都在**元素本地坐标系**里解释，而 getBoundingClientRect 是
        //   视觉坐标（已套上作者那条 translate(-50%,-100%)）。纯平移 base ⇒ 减掉平移量就是
        //   本地矩形；几何一律按本地算（起始裁剪盒才会落在按钮上），落位/鬼影仍用视觉矩形。
        const a = (aV && btf) ? shiftRect(aV, -btf.tx, -btf.ty) : aV;
        const r = btf ? shiftRect(rV, -btf.tx, -btf.ty) : rV;
        let bubble = null;
        let ox = "50%", oy = "50%", lift = "0px";
        const rr4 = radius4(el, 20);
        const rr = rr4[0];
        let D = Math.max(0, +cfg.bubble || 0);
        if (a && a.width > 0 && r.width > 0) {
          ox = Math.max(0, Math.min(100, ((a.left + a.width / 2 - r.left) / r.width) * 100)).toFixed(1) + "%";
          // ⚠ 方向别写反：锚点在菜单「下方」时，离按钮最近的边是菜单的**下边缘**(100%)。
          oy = (a.top >= r.bottom - 1) ? "100%" : (a.bottom <= r.top + 1 ? "0%" : "50%");
          lift = (a.top >= r.bottom - 1) ? "8px" : (a.bottom <= r.top + 1 ? "-8px" : "0px");
          // ── r49：首帧尺寸 = 触发按钮实际尺寸（动态量取，不写死）──────────────
          //   旧档首帧 = 「以锚点为中心、直径 cfg.bubble(34px) 的小圆」+ 非均匀 scale(.666,.9)，
          //   与按钮尺寸无关。用户要求弹窗首帧就与按钮同大小：
          //   ① 元素先沿锚点方向平移 dy0，使「首帧可见盒」正好落在按钮位置；
          //   ② 起始裁剪盒 = 按钮矩形在元素本地坐标系的投影（与元素盒求交，inset 保证非负）；
          //   ③ tf 起始只做位移、不再缩放 —— 否则 clip 需要超出元素盒才能凑出按钮尺寸，
          //      物理上裁不出来（这是「唯一改动」的必要连带：起点尺寸由 clip 表达，scale 归 1）。
          //   其余全部保持原档：同一条 clip+tf 双动画、同一个弹簧 438ms、材质/鬼影/预算不变。
          let btnStart = null;
          try {
            const isTipKind = (kind || KIND_MENU) === KIND_TIP;
            const noCustomGeo = el.hasAttribute("data-trigger-menu") || usesInlineTransform(el);
            if (!isTipKind && !noCustomGeo && a.width > 8 && a.height > 8 && r.width > 8 && r.height > 8) {
              const dy0 = (a.top >= r.bottom - 1)
                ? Math.max(0, a.bottom - r.bottom)
                : (a.bottom <= r.top + 1 ? -Math.max(0, r.top - a.top) : 0);
              // 按钮在「元素平移 dy0 后」的本地坐标
              const lx = a.left - r.left;
              const ly = a.top - r.top - dy0;
              const x0 = Math.max(0, Math.min(r.width, lx));
              const y0 = Math.max(0, Math.min(r.height, ly));
              const x1 = Math.max(0, Math.min(r.width, lx + a.width));
              const y1 = Math.max(0, Math.min(r.height, ly + a.height));
              const bw = x1 - x0, bh = y1 - y0;
              if (bw > 16 && bh > 8) {
                const ar4 = radius4(ae, 14);
                const cap = Math.min(bw, bh) / 2;
                btnStart = { dy: dy0, left: x0, top: y0, right: r.width - x1, bottom: r.height - y1, w: bw, h: bh, r0: ar4.map((n) => Math.min(n, cap)) };
              }
            }
          } catch (e) { btnStart = null; }
          if (btnStart) {
            // clip 起点 = 按钮矩形；tf 起点 = 平移 dy（scale 归 1）
            bubble = { left: btnStart.left, top: btnStart.top, w: btnStart.w, h: btnStart.h, r0: Math.min.apply(null, btnStart.r0) };
            D = Math.max(D, Math.min(btnStart.w, btnStart.h));
            el.style.setProperty("--dshm-ci-top", btnStart.top.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-left", btnStart.left.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-right", btnStart.right.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-bottom", btnStart.bottom.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-r0", radius4Str(btnStart.r0));
            el.style.setProperty("--dshm-r1", radius4Str(rr4));
          } else if (D > 0) {
            D = Math.min(D, r.width, r.height);
            const cx = a.left + a.width / 2 - r.left, cy = a.top + a.height / 2 - r.top;
            const left = Math.max(0, Math.min(r.width - D, cx - D / 2));
            const top = Math.max(0, Math.min(r.height - D, cy - D / 2));
            bubble = { left, top, w: D, h: D, r0: D / 2 };
            el.style.setProperty("--dshm-ci-top", top.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-left", left.toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-right", (r.width - left - D).toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-bottom", (r.height - top - D).toFixed(1) + "px");
            el.style.setProperty("--dshm-ci-r0", radius4Str([D / 2, D / 2, D / 2, D / 2]));
            el.style.setProperty("--dshm-r1", radius4Str(rr4));
          }
          // btnStart 需在下方 transform 分支使用：挂到闭包变量
          el.__dshmBtnStart = btnStart || null;
        }
        // ⚠ 无锚点时 bubble 为 null（D 是配置值，不是实际气泡）：旧代码只判 D<=0，
        //   于是这类浮层 CSS 同时声明 clip+tf，但 --dshm-ci-* 从未写入 ⇒ clip 是无效
        //   声明（白跑一条），视觉上只剩 tf。r24 修法：打 data-dshm-noclip —— CSS 只发
        //   tf，并且**照常占动画预算**（审查 G2：它仍是 bf 元素上的 transform 动画）。
        // r119：锚点离浮层太远（告警/通知类没有真正的触发器，锚点只是指针残留），或本身就是
        //   role=alert ⇒ 不要做锚点形变。否则关闭时鬼影会朝那颗远处的气泡收，「收到很远的地方去」。
        //   实测 cm-peak-alert（popover=manual、role=alert、340×169）的锚点在它上方 250px。
        //   距离用「两个矩形的间隙」而不是中心距：锚定在宽行上的正常菜单（账号菜单 260×44）
        //   中心距也有 150px，但它是贴着弹窗的；通知类锚点则隔着几百像素。
        const gapX = a ? Math.max(0, a.left - r.right, r.left - (a.left + a.width)) : 0;
        const gapY = a ? Math.max(0, a.top - r.bottom, r.top - (a.top + a.height)) : 0;
        const farAnchor = !!(a && a.width > 0) && Math.hypot(gapX, gapY) > 64;
        if (D <= 0 || farAnchor || el.getAttribute("role") === "alert") el.setAttribute("data-dshm-nomorph", "");
        else if (!bubble) el.setAttribute("data-dshm-noclip", "");
        // 面板自己拿行内 transform 定位（居中/浮动库）⇒ 我们的关键帧会把它覆盖掉，
        // 浮层会瞬移到 (0,0)。这条**只影响几何**：退到「淡入 + 微缩放」档，材质照旧。
        if (usesInlineTransform(el)) el.setAttribute("data-dshm-nomorph", "");
        el.setAttribute("data-dshm-kind", kind || KIND_MENU);
        // ── ⓶d 斜杠滑入（用户 2026-09-14 点名改成设置窗同款上下滑入）──────────
        //   判定：kind 不是 tip + 带 data-trigger-menu + 自己无 role ⇒ 命令面板/
        //   斜杠一族的外壳（role 在内层 viewport 上）。有 role 的（模型菜单等）
        //   继续走弹簧。CSS 看 ⓶d，退场看 exitClone 的 slide 分支，阴影代理跳过。
        const slide = (kind || KIND_MENU) !== KIND_TIP
          && el.hasAttribute("data-trigger-menu") && !el.getAttribute("role");
        if (slide) el.setAttribute("data-dshm-slide", "");
        el.style.setProperty("transform-origin", ox + " " + oy);
        el.style.setProperty("--dshm-lift", lift);
        // 位移（朝锚点）+ 扭曲（各向异性缩放）。锚点在菜单下方 ⇒ 从下往上浮出来。
        const L = Math.max(0, +cfg.lift || 0);
        const down = a && a.width > 0 && a.top >= r.bottom - 1;
        const up = a && a.width > 0 && a.bottom <= r.top + 1;
        const bs = el.__dshmBtnStart;
        const dy = bs ? bs.dy : (down ? L : (up ? -L : 0));
        const dx = bs ? 0 : ((a && !down && !up) ? (a.left + a.width / 2 >= r.left + r.width / 2 ? L : -L) : 0);
        const f = Math.max(0.3, Math.min(1.05, +cfg.from || 1));
        const w = Math.max(0, Math.min(0.5, +cfg.warp || 0));
        // r49：按钮尺寸档 tf 起点不缩放（尺寸由 clip 起点表达），只保留位移
        const sx0 = bs ? 1 : f * (1 - w), sy0 = bs ? 1 : f;
        el.style.setProperty("--dshm-dx", dx + "px");
        el.style.setProperty("--dshm-dy", dy + "px");
        el.style.setProperty("--dshm-sx", sx0.toFixed(4));
        el.style.setProperty("--dshm-sy", sy0.toFixed(4));
        // r58：作者定位变换作为关键帧最外层前缀。没作者变换时写恒等 `translateZ(0)`，
        //   这样 `var(--dshm-tf-base)` 永远解析成合法的 transform 列表（空值会让整条
        //   关键帧声明 invalid-at-computed-value ⇒ transform 变 none，等于又丢了一次定位）。
        el.style.setProperty("--dshm-tf-base", btf ? btf.css : "translateZ(0)");
        try { delete el.__dshmBtnStart; } catch (e) { }
        // 排障用：把 mark() 当时量到的盒子尺寸挂出来（第八轮加，为了查「代理盒子过期」）
        el.setAttribute("data-dshm-box", Math.round(W) + "x" + Math.round(H) + "@" + Math.round(r.width) + "x" + Math.round(r.height));
        // 记下 mark() 当时量到的几何：断言/排障时用它复算期望值，
        // 否则事后重读 getBoundingClientRect 会因重新布局而算出一致的假差异。
        if (aV && aV.width > 0) el.setAttribute("data-dshm-geo", [aV.top, aV.bottom, rV.top, rV.bottom].map(v => Math.round(v)).join(","));
        // r54：凝胶按压 —— 经典弹簧入场时，让触发按钮先「按扁一下再回弹」。
        //   用户 2026-10-25：「把凝胶按压的效果增加到原有的经典弹簧动效上」。
        if (!carry && !slide && !hoverFast && !hoverPinned && cfg.motionStyle !== "ios") { try { gelPress(ae, kind, aV); } catch (e) { } }
        // ── 并行动画预算（2026-10-21）────────────────────────────────────
        //  只有「真的会跑 clip morph」的才占预算；slide（纯位移）/ nomorph（淡入）
        //  本来就是合成器动画，不占。超预算 ⇒ cheap（只 opacity）；视口外/后台 ⇒ none。
        //  ⚠ 不排队：排队会让弹窗晚入场，位置跳动比少一点形变更明显。
        let animMode = "default";
        // 流式/高负载：直接降级 cheap（只 opacity，合成器友好），不占动画预算、不建代理。
        const busy = busyNow();
        const inView = document.visibilityState !== "hidden"
          && r.right > -32 && r.bottom > -32 && r.left < innerWidth + 32 && r.top < innerHeight + 32;
        // r112：iOS 液滴档（用户「单独设立一个模式」）。只接管近距菜单；提示/斜杠/连排/
        //   滚动风暴/行内 transform 定位仍走各自通道。几何永不为负，见 iosMenuFrame。
        const iosWanted = cfg.motionStyle === "ios" && (kind || KIND_MENU) === KIND_MENU
          && !!a && a.width > 8 && !!bubble && !carry && !slide && !hoverFast && !hoverPinned
          && !el.hasAttribute("data-dshm-nomorph") && !!cfg.spring && !reduceOn() && !busy && inView;
        // ⚠ nomorph（行内 transform 定位）只播 dshm-glass-fade，不占名额 —— 旧条件漏了它，
        //   会把名额白占掉（审查 G1）。
        if (carry) {
          // 换行连贯气泡：只跑 transform 滑移（合成器），不占 clip morph 预算、不建代理。
          animMode = "carry";
        } else if (hoverFast) {
          // r71：滚动风暴里的首卡 —— 只跑 veil（opacity），不占动画预算、不建代理。
          animMode = "cheap"; hoverFastCount++;
        } else if (iosWanted && animAcquire(el)) {
          // r112：iOS 液滴（WAAPI 逐帧，见 iosMenuPlay）。占一个形变名额。
          animMode = "ios";
        } else if ((bubble || el.hasAttribute("data-dshm-noclip")) && !slide && !el.hasAttribute("data-dshm-nomorph") && cfg.spring && !reduceOn()) {
          animMode = !inView ? "none" : (busy ? "cheap" : (animAcquire(el) ? "full" : "cheap"));
          if (busy) busyDegraded++;
        } else if (busy && !slide && !el.hasAttribute("data-dshm-nomorph")) {
          // nomorph/noclip 在忙时也退到纯淡入（fade 仍是非合成器的 opacity+scale）
          animMode = "cheap";
        }
        if (animMode === "cheap") {
          el.setAttribute("data-dshm-cheap", ""); el.removeAttribute("data-dshm-noanim"); animSkipped++;
        } else if (animMode === "none") {
          el.setAttribute("data-dshm-noanim", ""); el.removeAttribute("data-dshm-cheap");
        } else if (animMode === "carry") {
          el.removeAttribute("data-dshm-cheap"); el.removeAttribute("data-dshm-noanim");
        } else {
          el.removeAttribute("data-dshm-cheap"); el.removeAttribute("data-dshm-noanim");
        }
        // r112：iOS 液滴的 WAAPI 在这里启动（CSS 两条动画由 [data-dshm-iosmotion] 压掉）。
        let iosDur = 0, iosGeo = null;
        if (animMode === "ios") {
          el.setAttribute("data-dshm-iosmotion", "");
          try { iosGeo = iosMenuGeo(a, r, rr, btf); iosDur = iosMenuPlay(el, iosGeo); } catch (e) { iosDur = 0; }
          if (!iosDur) {
            el.removeAttribute("data-dshm-iosmotion");
            animRelease(el);
            animMode = "cheap";
            el.setAttribute("data-dshm-cheap", "");
          }
        }
        // r114：把入场动画压到「页面能画出第一帧」之后再跑。弹窗打开那一刻主线程
        //   往往正被 React 挂载 / 壁纸刷新 / 样式失效占着（实测 200–400ms 长任务），
        //   动画时钟照走而一帧都没画 ⇒ 用户只看到最终结果。双 rAF 释放：第一帧
        //   画完（首帧 = 气泡态）再开始计时，过程就看得见了。
        const heldAnim = animMode === "full" || animMode === "ios";
        if (heldAnim) {
          el.setAttribute("data-dshm-hold", "");
          if (animMode === "ios" && el.__dshmIosAnim) { try { el.__dshmIosAnim.pause(); } catch (e) { } }
        }
        // clamp 保护窗：按这一代实际会跑的入场动画给时长；none 档没有动画 ⇒ 不保护
        //（溢出的浮层立刻收窄）。
        if (animMode === "full") clampHold.set(el, performance.now() + animDurMs + 40);
        else if (animMode === "ios") clampHold.set(el, performance.now() + iosDur + 40);
        else if (animMode === "cheap" || animMode === "carry") clampHold.set(el, performance.now() + 200);
        else if (animMode === "none") clampHold.delete(el);
        // reduce-motion 下 CSS 只发 120ms veil（forceMotion 关）⇒ 保护窗别按 438ms 算，
        // 否则溢出收窄会白等 ~420ms（独立验证实测 539–553ms）。
        else clampHold.set(el, performance.now() + (slide ? 320 : (reduceOn() ? 120 + 40 : (cfg.spring ? animDurMs + 40 : 160))));
        mkAnim = performance.now() - mk0 - mkGeo - mkMat;
        let mkP = performance.now(), mr1 = 0, mr2 = 0, mr3 = 0, mr4 = 0;
        el.setAttribute(ATTR_MARK, "");
        markedCount++;
        if (heldAnim) {
          const go = () => {
            el.__dshmHoldRaf = 0;
            try { el.removeAttribute("data-dshm-hold"); } catch (e) { }
            try { if (el.__dshmIosAnim) el.__dshmIosAnim.play(); } catch (e) { }
          };
          try {
            el.__dshmHoldRaf = requestAnimationFrame(() => {
              el.__dshmHoldRaf = requestAnimationFrame(go);
            });
          } catch (e) { go(); }
        }
        mr1 = performance.now() - mkP; mkP = performance.now();
        // ④b 定格：卸载后量不到 rect，只能当时记（重打标会覆盖，天然最新）
        try {
          exitInfo.set(el, {
            // r58：x/y 是**视觉**矩形（鬼影兜底摆放用），bubble/dx/dy 是**本地**坐标（clip 用）
            x: rV.left, y: rV.top, w: rV.width, h: rV.height,
            base: btf ? btf.css : "", btx: btf ? btf.tx : 0, bty: btf ? btf.ty : 0,
            bubble: bubble ? { left: bubble.left, top: bubble.top, w: bubble.w, h: bubble.h, r0: bubble.r0 } : null,
            r1: rr.toFixed(1) + "px", ox: ox, oy: oy, dx: dx, dy: dy,
            sx: sx0.toFixed(4), sy: sy0.toFixed(4),
            // r113：这里原来是 el.offsetWidth/offsetHeight —— 在写完一堆行内样式之后
            //   读布局，等于强制一次整页同步重排（markPerf 实测占每弹窗 ~50ms 的「其余」段）。
            //   W/H 就是本函数开头、任何写操作之前量到的同一组布局尺寸，直接复用。
            ow: W, oh: H,
            ios: iosGeo,   // r118：iOS 档退场用同一滴液体倒放
            tip: (el.getAttribute("data-dshm-kind") || "") === KIND_TIP,
            slide: el.hasAttribute("data-dshm-slide"),   // r20：斜杠滑入退场用
            nomorph: el.hasAttribute("data-dshm-nomorph"),
            z: (zPre && zPre !== "auto") ? zPre : ""
          });
        } catch (e) { }
        mr2 = performance.now() - mkP; mkP = performance.now();
        try { clampOverflow(el); } catch (e) { }
        mr3 = performance.now() - mkP; mkP = performance.now();
        // ── 阴影代理的几何：mark 时元素**还没有** [data-dshm-glass] ⇒ r 是未变换的布局盒
        //    （这正是代理要的坐标系；等动画跑起来再量就会被 transform 带上位移/缩放）。
        //    推导：面板渲染出的可见轮廓 = M(t)(C(t))，M = 面板的 transform（过冲弹簧），
        //    C(t) = 裁剪盒（截顶弹簧驱动，从气泡长到整盒）。代理的盒子取面板盒 B，要让它
        //    渲染成同一轮廓，就得让 P(t)(B) = M(t)(C(t))：
        //      K(t) = S(t)·k(t)                     （k = C 相对 B 的缩放，随 clip 进度变）
        //      t_vec(t) = d(t) + S(t)·(C.left(t) − A) + A·K(t)
        //    ⚠ 最后那一项 `A·K(t)` 是**原点自身的缩放位移**，漏掉它代理起步就会偏出去十几像素
        //      （第六轮实测：左偏最多 22px、上偏最多 30px）。下面 tx/ty 是它的 t=0 取值。
        shadeInfo.delete(el);
        // r20：滑入（斜杠）不建阴影代理 —— 代理是按 morph 烘焙的，配给滑入会影子脱节。
        // r25：忙时也不建 —— 代理是额外合成层 + 逐帧 WAAPI，正是流式下的放大器。
        // r73：hoverFast（预览小窗 / 滚动风暴）也不建 —— 它只跑 cheap veil，没有 clip
        //   morph 要配速，代理纯属白花一次全页布局 + 一个合成层（滚动卡顿的放大器）。
        if (bubble && cfg.spring && el.parentNode && !slide && !busy && !carry && !hoverFast && !hoverPinned) {
          const sh = outerShadow(shPre || "");
          if (sh) {
            // r58：代理是**独立元素**、摆在视觉坐标里；可见轮廓 = 作者 base ∘（我们的 delta ∘ clip）。
            //   base 是纯平移 ⇒ 平移可交换 ⇒ 代理盒取视觉矩形 rV、起始气泡取视觉坐标 bubbleV，
            //   烘焙出来的复合曲线就仍然逐帧等于面板轮廓（否则 tooltip 的影子会整体偏移）。
            const bV = btf ? { left: bubble.left + btf.tx, top: bubble.top + btf.ty, w: bubble.w, h: bubble.h, r0: bubble.r0 } : bubble;
            const ax = (parseFloat(ox) / 100) * rV.width, ay = (parseFloat(oy) / 100) * rV.height;
            const k0x = Math.max(1e-4, bV.w / rV.width), k0y = Math.max(1e-4, bV.h / rV.height);
            const kx = Math.max(1e-4, sx0 * k0x), ky = Math.max(1e-4, sy0 * k0y);
            // 悬浮预览卡走提示级配速（⓶c）：阴影代理按同一对参数烘，否则影子比面板慢半拍。
            const pair = (isHoverEl ? springPair(KIND_TIP) : springPair(kind));
            shadeInfo.set(el, {
              r: { left: rV.left, top: rV.top, width: rV.width, height: rV.height },
              tx: dx + sx0 * (bV.left - ax) + ax * kx, ty: dy + sy0 * (bV.top - ay) + ay * ky,
              kx, ky, origin: ox + " " + oy, r1: rr.toFixed(1) + "px",
              // 打标时定格的弹簧参数（代理的复合曲线按它烘，见 shadeKeyframes）
              resp: pair.resp, zeta: pair.zeta,
              // 复合曲线要用的原始几何（shadeKeyframes 用）
              k0x, k0y, sx0, sy0, ax, ay, bx: bV.left, by: bV.top, dx, dy,
              // 起始圆角：渲染出来的圆角 = 声明值 × 该轴缩放 ⇒ 反解出「渲染成 r0 圆」的声明值
              //（再按盒子上限截断）。这样气泡阶段是一团圆，而不是一个带尖角的方疙瘩。
              rh: Math.min(bV.r0 / kx, rV.width / 2), rv: Math.min(bV.r0 / ky, rV.height / 2),
              shadow: sh,
              // r65d：把 computed position / zIndex 在 mark 时（样式已读、布局已刷）一起定格，
              //   makeShade 在 animationstart 里就**不再读 computed style** ——
              //   动画期间读 computed 会强制整页 style/layout flush（并行动画=每个浮层 40–60ms）。
              pos: posPre,
              z: (zPre && zPre !== "auto") ? zPre : ""
            });
          }
        }
        // ── r27：连贯气泡的实际几何覆盖 ──────────────────────────────────────
        //   exitInfo 已在上面按**自己**的锚点几何定格（最终离开时仍从自己位置缩回去），
        //   这里只改入场动画读的四个变量：新卡从旧卡的中心/尺寸起步，滑到自己的位置。
        if (carry) {
          el.style.setProperty("--dshm-dx", carry.dx.toFixed(2) + "px");
          el.style.setProperty("--dshm-dy", carry.dy.toFixed(2) + "px");
          el.style.setProperty("--dshm-sx", "1");
          el.style.setProperty("--dshm-sy", "1");
          el.setAttribute(CARRY_ATTR, "");
          carryCount++;
          if (isTipEl) {
            tipSwapCount++;
            // 新气泡必须**一出现就是满不透明**，否则宿主的 `.lc-tip{opacity:0}` +
            // `transition:opacity .2s` 会让它从 0 淡入 —— 旧气泡（鬼影）是满不透明的，
            // 一淡入就破功（用户要的是连贯气泡，不是「消失 + 淡入」）。
            // 直接取消这条 CSS 过渡（cancel 后计算值立刻回到行内 opacity:1）。
            const killFade = () => {
              try {
                el.getAnimations().forEach((a) => {
                  try { if (a.transitionProperty === "opacity") a.cancel(); } catch (e) { }
                });
              } catch (e) { }
            };
            killFade();
            // 过渡有可能在我们打标之后的下一帧才开始（元素刚插入时的样式计算时机），再来一次。
            try { requestAnimationFrame(killFade); } catch (e) { }
            // 落位后（carry 140ms 跑完 + 一点余量）再打开「换格滑移」过渡。
            armTipGlide(el, 180);
          }
        } else if (isTipEl) {
          tipFirstCount++;   // 首次出现：完整液态入场（不 carry）
          // 入场播完（204ms）再打开换格滑移过渡：入场那一帧的 0,0→真实位置 必须瞬跳。
          armTipGlide(el, 280);
        } else if (isHoverEl && hoverPinned) {
          hoverPinN++;      // r74：钉位切换（位置不动、只换内容），不 carry、不播液态
        } else if (isHoverEl) {
          carrySkipped++;   // 首次出现：完整液态入场（不 carry）
        }
        // ── 尺寸复核（第八轮）────────────────────────────────────────────────
        // 实测：命令面板是「先插一个 877×120 的空壳、下一帧才填进 14 条命令变成 877×328」，
        // 而 mark() 恰好在空壳那一帧跑 ⇒ 起始气泡被钳在 120 高、**阴影代理只有 120 高**
        // （用户报的「斜杠菜单的阴影没有实时计算」就是它）。
        // 这里在一次 rAF 后复核尺寸：变了就**重打一次标**（unmark → mark），把气泡、裁剪盒、
        // 代理全部按新尺寸重算。只做一次、且在 400ms 内，避免震荡；重打发生在入场约 1 帧处，
        // 动画重启肉眼看不出来。
        mr4 = performance.now() - mkP;
        if (!noRecheck) {
          const W0 = W, H0 = H;
          try {
            requestAnimationFrame(() => {
              try {
                if (!el.isConnected || !el.hasAttribute(ATTR_MARK)) return;
                if (el.offsetWidth === W0 && el.offsetHeight === H0) return;
                if (performance.now() - t0 > 400) return;
                // r74：重打标时保留钉位（unmark 会清 transform/属性，不补回来会瞬跳回自然位置）
                const wasPin = el.hasAttribute(HOVER_PIN_ATTR);
                const pinTf = wasPin ? el.style.transform : "";
                unmark(el);
                if (wasPin && pinTf) { el.style.transform = pinTf; el.setAttribute(HOVER_PIN_ATTR, ""); }
                mark(el, kind, 0, false, true);
              } catch (e) { }
            });
          } catch (e) { }
        }
        const mkEnd = performance.now();
        markPerf.n++;
        markPerf.ms += mkEnd - mk0;
        if (mkEnd - mk0 > markPerf.max) markPerf.max = mkEnd - mk0;
        markPerf.geo += mkGeo; markPerf.mat += mkMat; markPerf.anim += mkAnim;
        markPerf.r1 += mr1; markPerf.r2 += mr2; markPerf.r3 += mr3; markPerf.r4 += mr4;
      } catch (e) { skipped++; }
    }

    function unmarkAll() {
      // r76：关动效 / 改配置时把单实例预览一并收掉。
      try { navPrevHideNow(); } catch (e) { }
      const list = document.querySelectorAll("[" + ATTR_MARK + "]");
      for (let i = 0; i < list.length; i++) unmark(list[i]);
      // r69：第三方微型提示（④g）与它被搬走的原生 title 也要还原 —— 关动效 / 改配置
      //   （set() 每次都会走到这里）之后必须回到原行为，不能把 title 永久扣着。
      try { tipMiniReset(); } catch (e) { }
      // r31：指针路径（TIP_SEL 第三方小窗）收窄过的节点没有 ATTR_MARK，unmarkAll 带不到；
      // 关动效时也把它们还回去，别在全页留 data-dshm-clamped / 行内 max-width·translate。
      const left = document.querySelectorAll("[data-dshm-clamped]");
      for (let i = 0; i < left.length; i++) {
        const el = left[i];
        try {
          if (clamp0.has(el)) { const o = clamp0.get(el); if (o) el.style.setProperty("max-width", o); else el.style.removeProperty("max-width"); clamp0.delete(el); }
          if (shift0.has(el)) { const o = shift0.get(el); if (o) el.style.setProperty("translate", o); else el.style.removeProperty("translate"); shift0.delete(el); }
        } catch (e) { }
        try { el.removeAttribute("data-dshm-clamped"); } catch (e) { }
      }
    }

    // r123：@vlln/dsh-navbar 的预览窗是**常驻单实例**（启动时 append 到 body、display:none，
    //   悬停时才写 textContent + style.display/top/right）。r122 只把它加进 NEAR_SEL，
    //   但主观察器只看 childList（不看 attributes），它此后永远不会作为「新增节点」再出现
    //   ⇒ 特例分支实际收不到（首次 scan 时它还是 display:none，mark 的 notReady 重试 3 帧后放弃）。
    //   这里给它单独挂一个只看 style/childList 的小观察器：显示即 consider，隐藏即 unmark
    //   （下次显示重新播入场）。vllnEl 缓存引用，mouseover 热路径上是 O(1)。
    let vllnEl = null;
    const vllnWatched = new WeakSet();
    function vllnWatch() {
      try {
        if (vllnEl && vllnEl.isConnected) return vllnEl;
        vllnEl = document.querySelector("[data-vlln-preview]");
        if (!vllnEl) return null;
        if (!vllnWatched.has(vllnEl)) {
          vllnWatched.add(vllnEl);
          const vp = vllnEl;
          const vmo = new MutationObserver(() => {
            try {
              const shown = vp.isConnected && vp.style.display !== "none"
                && getComputedStyle(vp).display !== "none"
                && vp.getBoundingClientRect().width >= 8;
              if (!shown) { if (vp.hasAttribute(ATTR_MARK)) unmark(vp); return; }
              consider(vp, false);
            } catch (e) { }
          });
          vmo.observe(vp, { attributes: true, attributeFilter: ["style"], childList: true });
        }
        // 挂上观察器时它可能已经显示（首次悬停发生在观察器存在之前）。
        if (vllnEl.style.display !== "none" && vllnEl.getBoundingClientRect().width >= 8) consider(vllnEl, false);
        return vllnEl;
      } catch (e) { return null; }
    }

    // 把一个语义浮层节点（role=menu/listbox/tooltip）收到它的**表面元素**上再打标。
    function consider(node, defer) {
      if (!node || node.nodeType !== 1 || !node.matches) return;
      // r122：navbar 历史/消息提示与轮次预览（壁纸插件的 CSS 已把它们当玻璃面：
      //   `> [data-vlln-preview]` 与 `[class*="_preview"]:has(> [class*="_previewPrompt"])`）。
      //   这两族没有 role/类名契约，用稳定属性/结构直接收进来，按提示档配速。
      try {
        if (node.hasAttribute("data-vlln-preview")
          || node.matches('[class*="_preview"]:has(> [class*="_previewPrompt"])')) {
          if (node.hasAttribute(ATTR_MARK) || node.hasAttribute("data-dshm-exit") || node.hasAttribute("data-dshm-ghost")) return;
          if (popupGlassAncestor(node)) return;
          mark(node, KIND_TIP, 0, defer);
          return;
        }
      } catch (e) { }
      if (!node.matches(NEAR_SEL)) return;
      // 预筛（2026-10-21）：scan()/观察器对**每个候选**调这里，而 surfaceOf() 的祖先链
      // getComputedStyle 会随候选数放大（材质审计实测单浮层 12 次 gCS、其中 6 次在无关
      // 候选上）。已打标 / 幽灵 / 已在打标浮层内部的节点直接出局 —— isTarget() 稍后同样
      // 会拒，这里只是把最便宜的属性判据提前，整条样式读取全省。
      try {
        if (node.hasAttribute(ATTR_MARK) || node.hasAttribute("data-dshm-exit") || node.hasAttribute("data-dshm-ghost")) return;
        if (popupGlassAncestor(node)) return;
        // r76：会话行预览小窗（常驻单实例）不是浮层，别被当浮层接管。
        if (node.hasAttribute(NAV_PREVIEW_ATTR) || (node.closest && node.closest("[" + NAV_PREVIEW_ATTR + "]"))) return;
      } catch (e) { }
      // ── r89：子智能体目录 = **面板本身**（用户 2026-11-23 m00003）────────────────
      //   宿主 0.2.2 把这张菜单从「一个 role=tree 的 div.ZKlsPq_menu」拆成了
      //   `div[data-subagent-panel][role=dialog]`（外壳：overflow:hidden + radius 16 + 锚定）
      //   + `div.ZKlsPq_menuBody[role=tree]`（内层滚动体）。r88 的识别路径于是抓到了内层体：
      //   外壳一帧不动，动效落在被外壳 overflow:hidden 裁掉的内层体上 ⇒ 用户原话
      //   「弹窗是突然出现的，弹窗里的内容矩形区域有伸缩的特效，还会出现闪烁反复的动效bug」。
      //   外壳才是那个弹窗：只给它打标，子层一律不再收（否则重播/裁切/双材质一起回来）。
      //   逐帧证据：.probe/probe-subagent-freeze.mjs（panel 全程 clip/transform/opacity 不变）。
      if (node.hasAttribute("data-subagent-panel")) {
        if (!node.hasAttribute(ATTR_MARK)) mark(node, KIND_MENU, 0, defer);
        return;
      }
      if (node.closest && node.closest("[data-subagent-panel]")) return;
      const byR = byRole(node);
      const cn = typeof node.className === "string" ? node.className : "";
      // r21：放宽到不分大小写的子串（cover 连字符/无分隔命名）+ 酒馆预设面板的 id。
      // tip 刻意不进这条：hover 提示走 TIP_SEL + 指针路径，菜单配速（438ms）会让提示又慢又黏。
      const byC = !byR && /(menu|popover|popup|dropdown|opPanel)/i.test(cn);
      const byId = !byR && !byC && /preset-panel/i.test(node.id || "");
      if (!byR && !byC && !byId) return;
      // r21 三道闸门（放宽命名必然带来更多候选，在这里挡）：
      //   ① 第三方常驻挂件不是弹窗：dsh-pet 整族、tldraw 画布（tlui-）一律不碰；
      //   ② 对话框/模态自己不是近距弹窗（远距路径拥有它们），role=dialog 与 aria-modal 不进这条；
      //   ③ 类名/id 认定的必须**自己**就是定位元素（absolute/fixed）：对话框里的静态内容
      //      （菜单项/卡片行/选择框）类名也可能含 menu/popup，但它们自己是 static ——
      //      只有自己脱离文档流的才是浮层。role 路径不受此限（行为不变）。
      if (!byR) {
        if (/dsh-pet/i.test(cn) || /tlui-/i.test(cn)) return;
        if (node.getAttribute("role") === "dialog" || node.getAttribute("aria-modal") === "true") return;
      }
      const s = surfaceOf(node);
      if (s !== node && s.hasAttribute(ATTR_MARK)) return;
      if (!byR) {
        if (s.getAttribute && (s.getAttribute("role") === "dialog" || s.getAttribute("aria-modal") === "true")) return;
        let sp = null; try { sp = getComputedStyle(s).position; } catch (e) { return; }
        if (sp !== "absolute" && sp !== "fixed") return;
      }
      // 类名认定在**表面**上再判一次：命令面板的 role=listbox 在内层，表面外壳只靠类名。
      const clsMatched = !byRole(s);
      const kind = byRole(s) ? (kindOf(s) || KIND_MENU) : KIND_MENU;
      if (isTarget(s, clsMatched)) mark(s, kind, 0, defer);
    }

    // ── 第二条识别路径：**形状识别**（第八轮）────────────────────────────────────
    //   实测有三族既没有可用的 role、类名也不含 menu/popover：
    //     子代理面板 `div.ZKlsPq_menu`（role=tree，这条其实被 role 收掉了）
    //     后台任务   `ul.QsffPG_menu`（无 role，靠类名）
    //     会话行悬浮卡 `div._card_1b2ny_13`（role=button，类名只有 `_card`）
    //   但它们的**部署方式**是稳定的：`createPortal` 到 body 的浮层。
    //   ⇒ 判据 = 「挂在 body 下（≤2 跳）+ 脱离文档流 + 小 + 有表面 + 有锚点」，
    //     不依赖任何类名/role，所以升级后依然有效。
    //   ⚠ 这个判据**必须**带锚点闸门 + 负名单，否则会误伤壁纸拉绳、拖拽层这类 body 级挂件。
    const NEG_NAME = /toast|mask|overlay|scrim|drop|drag|rope|media|layer|backdrop|anchor|resize|handle/i;
    function bodyLevel(el) {
      const p1 = el.parentElement;
      if (!p1) return false;
      if (p1 === document.body) return true;
      return !!(p1.parentElement && p1.parentElement === document.body);
    }
    function shapePopup(el) {
      if (!el || el.nodeType !== 1) return false;
      if (!bodyLevel(el)) return false;
      const cn = typeof el.className === "string" ? el.className : "";
      if (NEG_NAME.test(cn)) return false;
      if (el.hasAttribute("data-slot") || el.getAttribute("role") === "presentation") return false;
      // ⚠ 2026-09-25（dsh 0.1.7 起）：官方把设置窗等远距对话框从「左栏子树」改挂到
      //   **body 级 portal**（`body > [role=presentation] > [role=dialog]`），
      //   于是它们第一次通过了 bodyLevel() 的形状路径闸门，被误判成近距弹窗：
      //   打上 data-dshm-glass + kind=menu，438ms 的液态 clip/tf 关键帧压过
      //   远距档 `[role=presentation] > [role=dialog]` 的 dshm-far-in
      //   —— 用户看到「设置页浮出变成了小弹窗的液态动效」。
      //   对话框/模态永远归远距档，形状路径这一条必须排除（near 的 consider() 早已排除）。
      if (el.getAttribute("role") === "dialog" || el.getAttribute("aria-modal") === "true") return false;
      const cs = (() => { try { return getComputedStyle(el); } catch (e) { return null; } })();
      if (!cs) return false;
      if (cs.pointerEvents === "none" && cs.boxShadow === "none") return false;
      return true;
    }
    // ── 悬浮预览卡（官方 HoverCard）：出现/消失 = 液态，换行 = 「连贯气泡」（r27）───────
    //   用户 2026-10-21（第二轮澄清）：「navbar 的动效是：出现消失由 dsh-motion 接管，有液态
    //   动效；只是在不同的 bar 间切换时，不是 dsh-motion 的消失动画 —— 不会上一个缩小消失、
    //   下一个出现，而是连贯的气泡。会话预览小窗也要这样」。
    //
    //   实测契约（.probe/hover-anim-check.mjs / probe-mutation-order.mjs）：
    //     · 会话行 hover 800ms 后出现 `body > div._card_*[role=button]`（内含
    //       `[class*="hoverContent"]`），本插件按「body 直系 role=button」收进 HOVERQ 提示档。
    //     · 换行时 MutationObserver 收到**同一批**「1 个删（旧卡）+ 1 个加（新卡）」：
    //       旧卡会被 ④b 克隆成 210ms 鬼影播「缩小消失」，新卡再播「从行锚点长出」的 204ms
    //       clip morph ⇒ 用户看到的「上一个缩小消失、下一个出现 / 动画重叠」。
    //   ⇒ r27：
    //     · 换行（同批删旧+加新）：旧卡**不播**鬼影；新卡在 mark() 里用旧卡矩形的中心/尺寸
    //       做起始（translate+scale），只跑 `dshm-glass-tf` 一条 180ms 纯合成器滑移
    //       （不跑 clip、不占预算、不建阴影代理）⇒ 一个气泡从旧行连贯地滑到新行。
    //     · 首次出现（没有旧卡）：完整液态动效（HOVERQ 提示档 clip+tf + 材质 + 代理）。
    //     · 最终离开（只有删、没有加）：完整液态退场（鬼影缩小回去）。
    //   ⚠ 判据必须稳（CSS module 哈希会随构建变）：**body 级**（直系，或 body 直系的无布局
    //     portal 壳里）+ fixed + 内容含 hoverContent/hoverTitle/hoverStatus；`role` 可有可无
    //     （官方只在 copyText 存在时给 role=button，空标题行没有），但不认 `_card_xxx` 这类哈希类名。
    //   r66：dsh 0.2.1 起宿主把 HoverCard 改成 `body > span._portal_* > div._card_*`
    //     （span 是 position:static、0×0 的 portal 容器）。旧的「body 直系」硬判据让整族失效
    //     ⇒ 换行不再 carry、首次出现掉回 438ms。现在放宽到 bodyLevel()，并额外要求包装层
    //     是「无布局壳」（static + ≤8px），避免把别的浮层里的一块收进来。
    const HOVER_SEL = '[class*="hoverContent"],[class*="hoverTitle"],[class*="hoverStatus"]';
    function isHoverPreviewCard(el) {
      try {
        if (!el || el.nodeType !== 1) return false;
        if (!bodyLevel(el)) return false;
        // r65-perf：content 查询（纯 DOM 遍历）放在两次 getComputedStyle **之前** ——
        //   非卡节点（菜单/工作区面板/代理这类 body 直系 portal）不会因为在识别管线里
        //   被读一次 computed 就 flush 整页失效样式（实测单次 40–70ms）。
        if (!el.querySelector || !el.querySelector(HOVER_SEL)) return false;
        const p = el.parentElement;
        if (p && p !== document.body) {
          let pcs = null; try { pcs = getComputedStyle(p); } catch (e) { return false; }
          if (!pcs || pcs.position !== "static") return false;          // 只认无布局 portal 壳
          if (p.clientWidth > 8 || p.clientHeight > 8) return false;
        }
        const role = (el.getAttribute("role") || "").toLowerCase();
        if (role && role !== "button") return false;                   // 导航 rail 的 role=tooltip 预览不属于这一族
        let cs = null; try { cs = getComputedStyle(el); } catch (e) { return false; }
        if (cs.position !== "fixed") return false;
        return !!(el.querySelector && el.querySelector(HOVER_SEL));
      } catch (e) { return false; }
    }
    // 把 Mutation 里的「包装层 / 卡本身」解析成那张卡：
    //   attached  ⇒ 走 isHoverPreviewCard（body 级无布局壳 + fixed + 内容标记）；
    //   removed   ⇒ 节点已游离，getComputedStyle/父节点都不可用，只能靠类名 + 内容标记
    //               （querySelector 在游离节点上仍可用）。r66 起宿主加了一层 portal span，
    //               必须能**穿过包装层**找到卡，否则 exitInfo（以卡片为 key）取不到旧卡矩形。
    function hoverCardOf(n, removed) {
      try {
        if (!n || n.nodeType !== 1) return null;
        const byClass = (e) => e && e.nodeType === 1 && /_(card|hoverCard)_/i.test(String(e.className || ""));
        if (!removed && isHoverPreviewCard(n)) return n;
        if (removed && byClass(n) && n.querySelector && n.querySelector(HOVER_SEL)) return n;
        let c = null;
        try { c = n.querySelector ? n.querySelector(HOVER_SEL) : null; } catch (e) { c = null; }
        if (!c) return null;
        for (let e = c.parentElement, i = 0; e && e !== n && i < 3; e = e.parentElement, i++) {
          if (removed ? byClass(e) : isHoverPreviewCard(e)) return e;
        }
      } catch (e) { }
      return null;
    }
    // ── 上下文洞察 hovertip（dsh-context）：同一页所有 `[data-lc-tip]` 共用**一个**气泡元素 ──
    //   用户 2026-10-21（第三轮）：「上下文洞察这一栏，在不同的小格间切换的效果也应该变成
    //   我们刚刚修改的这样」（活跃度热力图 / 用量柱状列 / 技能列表都是同一个 hovertip）。
    //   实测契约（.probe/verify-hovertip-baseline.mjs / probe-hovertip-realpath.mjs）：
    //     · 气泡 = `body > div.lc-tip.lc-hovertip#lc-hovertip-bubble[role=tooltip]`，
    //       位置写**行内 left/top（px）**，内容与位置由 React 直接改 —— 与官方 navbar 预览
    //       「同一元素、内容即换、位置滑过去」结构一致，但它**没有** `top` 过渡 ⇒ 瞬跳。
    //     · 小格之间只有 3px 间隙，指针慢速跨过时宿主先 mouseout（relatedTarget 落到间隙
    //       = 非 tip）再 mouseover 下一格 ⇒ 气泡被**卸掉再挂成新元素**：旧气泡播 150ms
    //       缩小鬼影、新气泡再播 204ms 液态入场 ⇒ 用户看到的是「两个动画重叠」，不是连贯气泡。
    //   ⇒ r28 两条路径合起来 = 连贯气泡：
    //     · 同一元素（快速跨越、没触发卸载）：样式表里给 left/top 加 .14s 过渡（同 navbar）。
    //     · 卸载再挂（慢速跨 3px 间隙）：旧气泡的鬼影**先挂着**（tipSwap），新气泡 mark()
    //       时 tipCarryGeo() 立刻取消鬼影、从它当前位置起步，只跑 `dshm-glass-tf` 纯平移
    //       .14s（复用 r27 的 carry 档）—— 视觉上就是一个气泡从旧格滑到新格。
    //     · 首次出现 / 最终离开仍走完整液态（tip 档 clip+tf / 鬼影缩小），与其它浮层一致。
    //   ⚠ 判据用宿主**稳定**的 id / 普通 CSS 类（`lc-*` 不是 CSS module 哈希），不认哈希类名。
    function isHoverTip(el) {
      try {
        if (!el || el.nodeType !== 1) return false;
        if (el.parentElement !== document.body) return false;      // host 用 createPortal 到 body
        if ((el.getAttribute("role") || "").toLowerCase() !== "tooltip") return false;
        if (el.id === "lc-hovertip-bubble") return true;
        return /(^|\s)lc-hovertip(\s|$)/.test((el.className || "").toString());
      } catch (e) { return false; }
    }
    // 已从 DOM 摘下的旧气泡：parentElement 已经没了，只能靠 role + id/类名认。
    function isHoverTipRemoval(el) {
      try {
        if (!el || el.nodeType !== 1) return false;
        if ((el.getAttribute("role") || "").toLowerCase() !== "tooltip") return false;
        if (el.id === "lc-hovertip-bubble") return true;
        return /(^|\s)lc-hovertip(\s|$)/.test((el.className || "").toString());
      } catch (e) { return false; }
    }
    // 跨格 carry 的上下文：onMutations 收掉旧气泡时写入（含鬼影句柄），
    // 新气泡 mark() 里 tipCarryGeo() 消费一次。只认「刚刚」（≤140ms）的旧气泡 ——
    // 更慢的跨格（用户干脆停在 3px 间隙上）鬼影早就缩小完了，硬做 carry 会从远处弹回来。
    const TIP_SWAP_MS = 140;
    const TIPGLIDE_ATTR = "data-dshm-tipglide";
    let tipSwap = null;
    // 宿主挂载 hovertip 时先渲染 `left:0;top:0;visibility:hidden`，同一帧的 layout effect 再切到
    // 真实位置。浏览器会把这次变化当成一次 left/top 过渡 ⇒ 气泡会从视口左上角「飞」过来，
    // 而且 carry 的起点会量到过渡中的坐标（实测 carry 位移从期望的 (0,-23) 变成 (371,367)）。
    // ⇒ 打标时先取消 left/top 过渡（cancel 后计算值立刻回到行内终值）。
    function cancelTipMoveTransitions(el) {
      try {
        el.getAnimations().forEach((a) => {
          try { const p = a.transitionProperty; if (p === "left" || p === "top") a.cancel(); } catch (e) { }
        });
      } catch (e) { }
    }
    // 「滑移过渡」不是一挂上就该有的：挂载那一帧的 0,0→真实位置 变化必须是**瞬跳**
    // （否则就是从左上角飞过来）。等这次入场/carry 落位之后才打 TIPGLIDE_ATTR，
    // 样式表里的 left/top 过渡只认这个属性 ⇒ 只有「已落位的气泡换格」才会滑。
    function armTipGlide(el, delay) {
      try {
        if (el.__dshmTipGlide) return;
        el.__dshmTipGlide = setTimeout(() => {
          try { delete el.__dshmTipGlide; } catch (e) { }
          try { if (el.isConnected && el.hasAttribute(ATTR_MARK)) el.setAttribute(TIPGLIDE_ATTR, ""); } catch (e) { }
        }, delay);
      } catch (e) { }
    }
    function releaseTipGhost(s) {
      try {
        const g = s && s.ghost;
        if (!g) return;
        // 先取消 WAAPI（finished 的 kill() 会归还退场预算并自己 remove），再兜底 remove。
        try { g.getAnimations().forEach((a) => { try { a.cancel(); } catch (e) { } }); } catch (e) { }
        try { g.remove(); } catch (e) { }
      } catch (e) { }
    }
    function tipCarryGeo(el) {
      const s = tipSwap;
      if (!s) return null;
      tipSwap = null;
      let pr = null;
      const dt = performance.now() - s.ts;
      try {
        if (dt <= TIP_SWAP_MS) {
          // 优先用鬼影**当前**矩形：鬼影前 12% 时长（150ms×0.12≈18ms）是静止的，
          // 普通跨格（1–2 帧）取消时它和旧气泡逐像素一致 ⇒ 接缝看不出来。
          if (s.ghost && s.ghost.isConnected) {
            const g = s.ghost.getBoundingClientRect();
            if (g && g.width > 8 && g.height > 8) pr = { x: g.left, y: g.top, w: g.width, h: g.height };
          }
          // 鬼影没建/已被收掉（busy 降级、预算不足）：很短窗口内仍认 mark() 时的定格矩形。
          if (!pr && dt <= 80 && s.info && s.info.w > 8 && s.info.h > 8) {
            pr = { x: s.info.x, y: s.info.y, w: s.info.w, h: s.info.h };
          }
        }
      } catch (e) { }
      releaseTipGhost(s);
      if (!pr) return null;
      let r = null; try { r = el.getBoundingClientRect(); } catch (e) { return null; }
      if (!r || !(r.width > 8) || !(r.height > 8)) return null;
      // 只平移（与 r27 会话预览卡一致：缩放会把字号压扁，用户说「抽出不得体」）。
      return {
        dx: (pr.x + pr.w / 2) - (r.left + r.width / 2),
        dy: (pr.y + pr.h / 2) - (r.top + r.height / 2),
      };
    }
    // 换行 carry 的上下文：onMutations 预扫「同批 1 删 + 1 加」时写入 prevRect，
    // 新卡 mark() 里 hoverCarryGeo() 消费一次就清空（一次换行只给一张新卡用）。
    let navSwap = null;
    // r71（性能：左栏快速滚动 / 快速换行）：
    //   宿主在滚动风暴里换卡常常**不是同一批** Mutation（旧卡先从一批里删掉，新卡要到下一批
    //   甚至下一帧才挂上）⇒ 上面那条「同批 1 删 1 加」抓不到，于是每次换行都退化成
    //   「旧卡缩小鬼影 + 新卡 204ms clip morph」两段重叠动画（实测一轮快速滚动 15 次完整
    //   液态入场，正是 motion 增量的大头）。这里补一条**跨批**通道：
    //     · 删卡时先把定格矩形记进 hoverSwap（鬼影照常播，真离开时它自己播完）；
    //     · 新卡在 TTL 内出现 ⇒ hoverCarryGeo() 取消鬼影、从它当前矩形接手（纯平移 .14s），
    //       与 r28 hovertip 跨格是同一套路（鬼影前段有死区，接缝看不出来）。
    //   `scrollStorm()` 用 document 上的捕获 scroll 事件打时间戳：滚动期间不跑完整 morph，
    //   首卡（无前卡可接时）直接走 cheap veil（只 opacity），滚动停下立刻恢复原动效。
    let hoverSwap = null;
    let lastScrollTs = -1e9;
    let lastHoverCardTs = -1e9, hoverGapMs = 1e9;
    function scrollStorm() { return performance.now() - lastScrollTs < 180; }
    const HOVER_SWAP_MS = 260;
    // ── r73：滚轮滚动 ⇒ 预览小窗立即收回；停滚 + 指针稳定后再淡入 ────────────────
    //   用户 m00001：「小窗位置尽量不移动，且滚轮滚动时，小窗就应该直接收回，等待鼠标位置
    //   稳定了，再出现新的小窗，不然就会很卡」。
    //   参照物 = 官方 navbar 预览（`[data-vlln-preview]`，单个常驻元素、只改 display 与
    //   left/top，**没有进出场动画、也没有 scroll 监听**）。
    //   宿主 HoverCard 自己每个 scroll 事件都会 place() 重定位（卡跟着滚动走，实测 20 次
    //   wheel 触发 12 次卡 style 变更）—— 这条我们管不了；能管的是「滚动一开始就把卡藏
    //   起来」：视觉上就等于 navbar 的「滚动时不动/不出现」，而且整段滚动期间零动画、
    //   零重绘（visibility:hidden 不参与 paint）。
    //   揭示时机：最后一次 wheel 之后 HOVER_SETTLE_MS，且指针已静止 HOVER_PTR_STABLE_MS；
    //   揭示前还要用几何判据确认这张卡**确实属于指针所在的那一行**（滚动/换行后宿主可能
    //   已经把它挪到别的行，或者指针已经换行）—— 不属于就继续藏着，等宿主自己换卡/收卡。
    //   ⚠ 判据用「宿主 place() 的公式」反推，不写死坐标：
    //       left = row.right + 8；top = min(innerHeight - h - 8, row.top)
    let lastWheelTs = -1e9;
    let lastPtrMoveTs = -1e9;
    let hoverRevealTimer = null;
    let hoverLiveN = 0;                         // 当前在管的预览卡数（wheel 热路径 O(1) 判据）
    const hoverLiveSet = new Set();              // 当前在管的预览卡节点（滚轮时直接遍历，不做全文档查询）
    let hoverHiddenN = 0;                       // 当前被收回的卡数（同步口径，只给 stats 看）
    let hoverWheelN = 0, hoverRevealN = 0;      // 收回次数 / 揭示次数
    function wheelStorm() { return performance.now() - lastWheelTs < HOVER_SETTLE_MS; }
    // ⚠ 只认 HOVER_HIDE_ATTR，**不**要求 HOVER_ATTR：onMutations 预扫的隐藏发生在 mark
    //   （rAF）之前，那时卡上还没有 HOVER_ATTR；要求两属性会漏掉它 ⇒ 揭示定时器提前收工。
    function hoverAnyHidden() {
      try { return !!document.querySelector("[" + HOVER_HIDE_ATTR + "]"); } catch (e) { return false; }
    }
    function syncHoverHidden() {
      try { hoverHiddenN = document.querySelectorAll("[" + HOVER_HIDE_ATTR + "]").length; }
      catch (e) { hoverHiddenN = 0; }
      return hoverHiddenN;
    }
    // 滚轮期间 / 已收回状态 ⇒ 新挂出来的卡也先藏起来（mark 是 rAF 延迟执行的，不藏就会
    //   有一帧卡直接闪现在新位置 = 用户说的「很卡」）。
    function hoverSuppressed() { return wheelStorm() || hoverAnyHidden(); }
    // ── r74/r75：预览小窗「钉位切换」= 官方 navbar 语义（用户 m00462 + m00650）──────────
    //   参照物是宿主自带的 TurnNavigator 预览（dsh-client-ui-chat/src/client/chat/TurnNavigator.tsx
    //   + TurnNavigator.module.css）：**单个条件渲染元素**，切内容 = 同一元素里文字即时替换，
    //   位置只做 `top 140ms cubic-bezier(.2,.8,.2,1)` 的连贯滑移，离开时元素直接卸载
    //   （120ms 入场只在挂载时播一次）。⇒ 任何时刻只有一个窗口、没有克隆/垫层。
    //   宿主会话行的 HoverCard 是「每行一个元素」：换行时同一帧删旧卡 + 加新卡（实测间隔 6ms），
    //   新卡按自己那一行 place() 摆放；相邻行也会差 4px 甚至 58px（底部 clamp）。
    //   做法：预扫时把新卡行内 transform 设成「旧卡位置 − 新卡位置」，打 HOVER_PIN_ATTR；
    //   mark() 见 pin ⇒ 不 carry、不播液态；CSS 的 pin 档 animation:none（内容就地换）。
    //   旧卡由删除循环当场 releaseTree（不留垫层/克隆 ⇒ 不会出现两个窗口）。
    //   「位置合理」判据：水平差 ≤ HOVER_PIN_DX、垂直差 ≤ max(48, min(96, 旧卡高/2))；
    //   超过 ⇒ 远距换行，交给 r27 的 carry 滑移（用户明确要保留切换动效）。
    let hoverPinN = 0;
    function hoverPinCandidate(nr, prev) {
      if (!nr || !prev) return null;
      if (!(nr.width > 8 && nr.height > 8)) return null;
      // 钉住之后新卡必须仍在视口里（新卡可能比旧卡高：钉在旧位置会把底边顶出屏幕）
      if (prev.y < 8 || prev.y + nr.height > (window.innerHeight || 0) - 8) return null;
      const dx = prev.x - nr.left, dy = prev.y - nr.top;
      const dyLimit = Math.max(48, Math.min(96, Math.round((prev.h || nr.height) * 0.5)));
      if (Math.abs(dx) > HOVER_PIN_DX || Math.abs(dy) > dyLimit) return null;
      return { dx: dx, dy: dy };
    }
    // 立即收回一张卡：CSS 直接 visibility:hidden + animation:none（不绘制、不跑动画）。
    //   同时 cancel 正在跑的 cheap veil，保证摘掉 hide 时动画是从头开始（= 淡入）。
    function hideHoverCard(el) {
      try {
        if (!el || el.nodeType !== 1 || !el.hasAttribute) return false;
        if (el.hasAttribute(HOVER_HIDE_ATTR)) return false;
        // r74：收回时把钉位一起解除 —— 揭示后要回到宿主给它的真实位置（hoverCardMatchesPtr
        //   用 place() 公式校验，带 pin 偏移的卡永远对不上 ⇒ 会一直藏着不出现）。
        if (el.hasAttribute(HOVER_PIN_ATTR)) {
          el.removeAttribute(HOVER_PIN_ATTR);
          try { el.style.removeProperty("transform"); } catch (e) { }
        }
        el.setAttribute(HOVER_HIDE_ATTR, "");
        try { el.getAnimations().forEach((a) => { try { a.cancel(); } catch (e) { } }); } catch (e) { }
        return true;
      } catch (e) { return false; }
    }
    function hideHoverCardsNow() {
      let n = 0;
      try {
        // ⚠ 走 Set 而不是 querySelectorAll：wheel 是高频事件（一次滚动几十上百个），
        //   全文档属性查询会把「收回」本身变成滚动卡顿的来源。
        const arr = [];
        hoverLiveSet.forEach((el) => { arr.push(el); });
        for (let i = 0; i < arr.length; i++) {
          const el = arr[i];
          if (!el.isConnected) { hoverLiveSet.delete(el); continue; }
          if (hideHoverCard(el)) n++;
        }
      } catch (e) { }
      if (n) hoverWheelN++;
      // 已经藏着的卡也要续一次揭示定时器（滚动一直在续，揭示必须等它停）。
      if (n || syncHoverHidden()) scheduleHoverReveal(HOVER_SETTLE_MS);
      return n;
    }
    function revealHoverCard(el) {
      try {
        if (!el || !el.isConnected || !el.hasAttribute(HOVER_HIDE_ATTR)) return false;
        // 风暴里 mark() 打的是 cheap 档；兜一次（万一被 noanim 覆盖过）。
        if (el.hasAttribute(ATTR_MARK) && !el.hasAttribute("data-dshm-cheap")) el.setAttribute("data-dshm-cheap", "");
        el.removeAttribute("data-dshm-noanim");
        el.removeAttribute(HOVER_HIDE_ATTR);
        hoverRevealN++;
        return true;
      } catch (e) { return false; }
    }
    // 揭示前的几何判据：卡必须仍贴在「指针所在那一行」的右侧（见上面 place() 公式），
    //   否则说明指针已经换行 / 这张卡是滚动前那一行的残留 ⇒ 继续藏着。
    function hoverCardMatchesPtr(el) {
      try {
        const r = el.getBoundingClientRect();
        if (!(r.width > 8) || !(r.height > 8)) return false;
        if (r.bottom < 0 || r.top > innerHeight) return false;
        const px = ptr.x, py = ptr.y;
        if (!(px > 0) || !(py > 0)) return false;
        let n = null;
        try { n = document.elementFromPoint(px, py); } catch (e) { n = null; }
        for (let i = 0; n && i < 12; n = n.parentElement, i++) {
          if (n.nodeType !== 1) continue;
          let b = null; try { b = n.getBoundingClientRect(); } catch (e) { b = null; }
          if (!b || !(b.width > 40) || !(b.height > 12)) continue;
          if (Math.abs((b.right + 8) - r.left) > 8) continue;
          const expTop = Math.min(innerHeight - r.height - 8, b.top);
          if (Math.abs(expTop - r.top) <= 14) return true;
        }
      } catch (e) { }
      return false;
    }
    function scheduleHoverReveal(delay) {
      try { if (hoverRevealTimer) clearTimeout(hoverRevealTimer); } catch (e) { }
      hoverRevealTimer = setTimeout(tryHoverReveal, delay == null ? HOVER_SETTLE_MS : delay);
    }
    function tryHoverReveal() {
      hoverRevealTimer = null;
      try {
        if (!cfg.on) return;
        if (!syncHoverHidden()) return;
        const now = performance.now();
        // 还在滚 / 指针还在动 ⇒ 继续等（80ms 后再看；只在有收回的卡时跑，代价可忽略）。
        if (now - lastWheelTs < HOVER_SETTLE_MS || now - lastPtrMoveTs < HOVER_PTR_STABLE_MS) {
          scheduleHoverReveal(80);
          return;
        }
        // 还在滚动（宿主 scroll 监听会持续重定位/换卡）⇒ 位置仍不稳定，继续等。
        if (scrollStorm()) { scheduleHoverReveal(120); return; }
        const l = document.querySelectorAll("[" + HOVER_HIDE_ATTR + "]");
        for (let i = 0; i < l.length; i++) {
          const el = l[i];
          if (!el.isConnected) continue;
          // 只揭示**已经打标**的卡：未打标说明 mark() 还没跑（或它根本不是预览卡），
          //   裸卡放出来会绕过 cheap 档、还可能带一身行内值 ⇒ 交给 mark/宿主处理。
          if (!el.hasAttribute(ATTR_MARK)) continue;
          if (hoverCardMatchesPtr(el)) revealHoverCard(el);
        }
        // 还有「对不上指针」的卡（滚动前那一行的残留）：等宿主 200ms grace 自己收掉它，
        //   期间再瞄一眼；收了之后就不会再打扰。
        if (syncHoverHidden()) scheduleHoverReveal(160);
      } catch (e) { }
    }
    // ── ④g 会话行预览小窗 = 单实例（r76）──────────────────────────────────────
    //   用户 m00828：「左侧会话列表的预览窗信息切换很卡顿，明显是信息的存储读取逻辑存在问题」
    //   取证结论（.probe/trace-motioncost / trace-hasbisect / recon-card-dump2）：
    //     · 宿主 HoverCard 每换一行 = 旧卡卸载 + 新卡挂载（React portal + 玻璃层），
    //       挂载空窗 125–200ms；且页面里**任何 light DOM 插入**都会触发一次全文档
    //       style recalc（~1540 元素 / 40–57ms，与 178 条 :has() 规则强相关）。
    //     · 官方 navbar 预览是**单个常驻元素**：内容即换、位置只跑 top .14s。
    //   所以这里照 navbar 语义接管会话行预览：启动时合成一次 hover 拿到宿主卡模板
    //   （克隆后把原卡藏起来），之后宿主 HoverCard 不再挂载（capture 拦 pointerover），
    //   换行只剩「改文本 + top 过渡」—— 零插入、零 recalc、零空窗。
    //   内容取自行元素上的 React fiber（memoizedProps.node = SessionNode）。
    //   ⚠ 取舍：宿主卡的「点击复制」不再可用（navbar 预览本身也是 pointer-events:none）；
    //     行内标题跑马灯由本模块用同一算法重做（拦 pointerover 后宿主收不到 enter）。
    const NAV_PREVIEW_ATTR = "data-dshm-navpreview";
    const NAV_ROW_SEL = '[data-row-key^="session:"],[data-row-key^="workspace:"]';
    // r88：引导模板只用会话卡（工作区卡没有状态行，parts 需要模板里有 status 行才能复用）。
    const NAV_BOOT_SEL = '[data-row-key^="session:"]';
    const NAV_BOOT_MS = 2500;        // 启动引导延迟：等侧栏渲染完再合成 hover
    const NAV_BOOT_MAX = 8;          // 引导重试上限（失败就彻底放行宿主 HoverCard）
    const NAV_MARQUEE_PX_PER_MS = 0.03;
    // r78（用户设定）：鼠标停在会话条目上满 1s 才出现预览小窗；滚动 / 换行途中不断重置，
    //   避免「指针扫过列表就弹窗」拖累滚动。已有预览时换行仍是立即换内容（不再等 1s）。
    const NAV_SHOW_DELAY_MS = 1000;
    // r81（用户 m01803）：指针在不同条目之间移动时「只换内容、窗口不动」；停在同一条目上
    //   满 0.5s 才把窗口平移过去（navbar 语义：内容即时换、位置延迟跟随）。
    const NAV_MOVE_DELAY_MS = 500;

    let navPrevEl = null;            // 常驻预览元素（body 直挂，display:none 起步）
    let navPrevReady = false;        // 模板已捕获、接管生效
    let navPrevRow = null;           // 当前预览的行
    let navPrevHideT = 0;            // 延迟隐藏
    let navPrevListEl = null;        // r83：会话行所在的滚动容器（行间 2px 缝隙里不算离开侧栏）
    let navPrevBootT = 0;            // 引导重试
    let navPrevBootN = 0;            // 引导次数
    let navPrevBootRow = null;       // 引导用的行（模板没到手前，宿主卡出现即藏）
    let navPrevRevealT = 0;          // 滚轮后「停稳再出现」的定时器
    let navPrevMarqueeRow = null;
    let navPrevMarqueeRaf = 0;
    let navPrevCapN = 0, navPrevShowN = 0, navPrevSwapN = 0, navPrevFailN = 0;
    let navPrevInN = 0, navPrevOutN = 0;
    let navPrevShowT = 0;            // r78：延迟出现定时器
    let navPrevShowRow = null;       // 正在倒计时的那一行
    let navPrevPinN = 0;             // r78：近距离切换「钉住位置只换内容」次数
    let navPrevMoveT = 0;            // r81：停留 0.5s 后的「平移过去」定时器
    let navPrevMoveRow = null;       // 正在等平移的那一行
    let navPrevMoveN = 0;            // r81：真正发生了位置平移的次数
    let navPrevPendingRow = null;    // r81：合并到下一帧的内容切换（快速扫行只更新一次）
    let navPrevPendingRaf = 0;

    // React fiber：行元素的 `__reactFiber$xxx` 往上几层就能拿到 Rows 传给 HoverCard 的
    //   `props.node`（SessionNode）。不依赖任何 CSS module 类名，宿主重构类名也不受影响。
    function navPrevFiberNode(row) {
      try {
        const keys = Object.keys(row);
        let f = null;
        for (let i = 0; i < keys.length; i++) {
          if (keys[i].indexOf("__reactFiber$") === 0) { f = row[keys[i]]; break; }
        }
        for (let d = 0; f && d < 40; d++, f = f.return) {
          const p = f.memoizedProps;
          if (p && p.node && typeof p.node === "object" && p.node.id && p.node.cwd !== undefined) return p.node;
          // r88（用户 m02799）：工作区行没有 SessionNode 直传，工作区信息在 HoverCard 的
          //   content 元素 props 上（WorkspaceHoverContent: label / cwd(已缩写) / createdAt）。
          const c = p && p.content;
          if (c && typeof c === "object" && c.props && typeof c.props.label === "string" && typeof c.props.cwd === "string") {
            const cp = c.props;
            return { __ws: true, id: row.getAttribute("data-row-key") || "", title: cp.label, path: cp.cwd, createdAt: cp.createdAt };
          }
        }
      } catch (e) { }
      return null;
    }

    function navPrevAbbrev(cwd) {
      if (!cwd) return "";
      try {
        const m = /^(\/home\/[^/]+|\/Users\/[^/]+|\/root)/.exec(cwd);
        if (m) return "~" + cwd.slice(m[1].length);
      } catch (e) { }
      return cwd;
    }

    // 与宿主 `relativeTime`（primitives lib/index.js:2928）+ `hoverTimeLabel` 同口径。
    function navPrevRelTime(updatedAt, now) {
      const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
      const d = Math.max(0, now - updatedAt);
      if (d < MIN) return "刚刚";
      if (d < HOUR) return Math.floor(d / MIN) + "分钟前";
      if (d < DAY) return Math.floor(d / HOUR) + "小时前";
      if (d < 30 * DAY) return Math.floor(d / DAY) + "天前";
      if (d < 365 * DAY) return Math.floor(d / (30 * DAY)) + "个月前";
      return Math.floor(d / (365 * DAY)) + "年前";
    }

    // r88：宿主工作区预览的时间行是「创建于 YYYY年M月D日 HH:MM」（不是相对时间）。
    function navPrevCreatedLabel(ts) {
      try {
        const d = new Date(Number(ts));
        if (!d || isNaN(d.getTime())) return "";
        const p2 = (v) => (v < 10 ? "0" : "") + v;
        return "创建于 " + d.getFullYear() + "年" + (d.getMonth() + 1) + "月" + d.getDate() + "日 " + p2(d.getHours()) + ":" + p2(d.getMinutes());
      } catch (e) { }
      return "";
    }

    // 与宿主 `sessionStatuses` 同口径（pendingInteraction 优先，running 次之，
    //   子智能体数量追加一行，completed / idle 兜底；归档行去掉静止状态 + 追加「已归档」）。
    function navPrevStatuses(node) {
      const out = [];
      const subs = node && node.runningSubagentCount > 0
        ? { state: "ongoing", label: node.runningSubagentCount + " 个子智能体运行中" }
        : null;
      let pending = null;
      if (node && node.pendingInteraction === "approval") pending = { state: "warning", label: "等待审批" };
      else if (node && node.pendingInteraction === "plan-review") pending = { state: "warning", label: "计划待审" };
      else if (node && node.pendingInteraction === "question") pending = { state: "warning", label: "等待回答" };
      if (pending) { out.push(pending); if (subs) out.push(subs); }
      else if (node && node.running) { out.push({ state: "ongoing", label: "进行中" }); if (subs) out.push(subs); }
      else if (subs) out.push(subs);
      else if (node && node.completed) out.push({ state: "done", label: "已完成" });
      else out.push({ state: "idle", label: "空闲" });
      if (node && node.archived) {
        const live = [];
        for (let i = 0; i < out.length; i++) {
          if (out[i].state !== "done" && out[i].state !== "idle") live.push(out[i]);
        }
        live.push({ state: "idle", label: "已归档", archived: true });
        return live;
      }
      return out;
    }

    // 克隆来的模板要剥掉：id、motion 自己的全部标记（否则会被再次接管）、宿主异步 slot。
    function navPrevScrub(root) {
      const all = [root];
      try { const sub = root.querySelectorAll("*"); for (let i = 0; i < sub.length; i++) all.push(sub[i]); } catch (e) { }
      for (let i = 0; i < all.length; i++) {
        const n = all[i];
        try {
          if (n.id) n.removeAttribute("id");
          const attrs = n.attributes;
          if (!attrs) continue;
          for (let k = attrs.length - 1; k >= 0; k--) {
            const an = attrs[k].name;
            if (an.indexOf("data-dshm") === 0) n.removeAttribute(an);
            else if (an === "role" || an === "aria-hidden" || an === "aria-live" || an === "aria-describedby" || an === "aria-modal") n.removeAttribute(an);
          }
        } catch (e) { }
      }
      try {
        const slots = root.querySelectorAll("[data-slot]");
        for (let i = 0; i < slots.length; i++) if (slots[i].parentNode) slots[i].parentNode.removeChild(slots[i]);
      } catch (e) { }
    }

    // r85：shadow root 里拿不到页面 CSS ⇒ 把模板子树的 computed 抄成行内样式再搬进去。
    //   只抄「排版 + 盒模型 + 背景/圆角/阴影」这些影响观感的项；width/height 不抄（文本长度会变）。
    const NAV_INLINE_PROPS = ["display", "box-sizing", "color", "font-family", "font-size", "font-weight",
      "font-style", "line-height", "letter-spacing", "word-spacing", "text-transform", "text-align",
      "white-space", "word-break", "overflow-wrap", "hyphens", "text-wrap", "text-overflow",
      "overflow", "overflow-x", "overflow-y", "margin", "padding",
      "gap", "row-gap", "column-gap", "align-items", "align-self", "justify-content", "flex-direction",
      "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "border", "border-radius", "background-color",
      "background-image", "background-size", "background-position", "box-shadow", "opacity", "vertical-align",
      "text-shadow", "-webkit-font-smoothing", "-webkit-text-fill-color"];
    // ⚠ cloneNode 出来的是**游离**节点，getComputedStyle 只能拿到 UA 默认值（16px / 默认色），
    //   所以必须在 live 卡上先把各节点的 computed 快照下来，再按 index 抄到 clone 树上。
    function navPrevSnapshotTree(root) {
      const list = [root];
      try { const sub = root.querySelectorAll("*"); for (let i = 0; i < sub.length; i++) list.push(sub[i]); } catch (e) { }
      const out = [];
      for (let i = 0; i < list.length; i++) {
        // navPrevScrub 会把 `[data-slot]` 子树整块摘掉 ⇒ 快照也要跳过它们，index 才能与 clone 树对齐。
        try { if (list[i] !== root && list[i].closest && list[i].closest("[data-slot]")) continue; } catch (e) { }
        const snap = {};
        try {
          const cs = getComputedStyle(list[i]);
          for (let k = 0; k < NAV_INLINE_PROPS.length; k++) {
            const prop = NAV_INLINE_PROPS[k];
            const v = cs.getPropertyValue(prop);
            if (v) snap[prop] = v;
          }
          // 无文本的叶子（状态圆点这类）宽高是类名给的，shadow 里拿不到 ⇒ 显式抄尺寸；
          //   有文字的元素不抄，否则文案变了也撑不开。
          try {
            if (!String(list[i].textContent || "").trim()) {
              snap.width = cs.width;
              snap.height = cs.height;
            }
          } catch (e) { }
        } catch (e) { }
        out.push(snap);
      }
      return out;
    }
    function navPrevApplySnap(el, snap) {
      if (!el || !snap) return;
      for (const prop in snap) {
        try { el.style.setProperty(prop, snap[prop]); } catch (e) { }
      }
      // shadow 里没有类样式，`display:""` 会退回 block ⇒ 记住快照里的 display，显隐切换时还原它。
      try { el.__dshmDisplay = snap.display || ""; } catch (e) { }
    }

    // 把克隆模板改造成「常驻单实例」：固定定位 + 只过渡 top（= navbar 的 .14s）+ 复制材质。
    // 状态圆点：宿主本体 10×10 透明，颜色/形状全在 `::after` 伪元素里（shadow 拿不到伪元素）⇒
    //   引导期在 live 卡上逐个切 data-state 读 `::after` 的尺寸/颜色，之后用真元素复刻。
    function navPrevDotStyles(card) {
      const out = {};
      try {
        const dot = card && card.querySelector('[class*="_dot_"]');
        if (!dot) return out;
        const prev = dot.getAttribute("data-state");
        const states = ["idle", "ongoing", "done", "warning", "paused", "error"];
        for (let i = 0; i < states.length; i++) {
          const st = states[i];
          try {
            dot.setAttribute("data-state", st);
            const cs = getComputedStyle(dot, "::after");
            if (!cs || cs.content === "none") continue;
            out[st] = { bg: cs.backgroundColor, w: cs.width, h: cs.height, br: cs.borderRadius };
          } catch (e) { }
        }
        if (prev === null) dot.removeAttribute("data-state"); else dot.setAttribute("data-state", prev);
      } catch (e) { }
      return out;
    }
    function navPrevStyleDot(dot, st, map) {
      if (!dot) return;
      try {
        const c = (map && (map[st] || map.idle)) || null;
        dot.removeAttribute("class");
        if (st && dot.getAttribute("data-state") !== st) dot.setAttribute("data-state", st);
        // r87：宿主对「进行中」不用圆点，而是 14px 的 svg spinner（CSS 类动画）。
        //   那套类样式在 shadow root 里不生效（实测圆圈无描边 = 看不见），这里改用
        //   自带的旋转圆环：同色、同尺寸量级、同转速观感。
        if (st === "ongoing") {
          const col = (c && c.bg) || "rgb(173, 178, 184)";
          dot.style.cssText = "display:inline-block;flex:0 0 auto;vertical-align:middle;margin:0 6px 0 0;"
            + "width:10px;height:10px;box-sizing:border-box;border-radius:50%;"
            + "border:2px solid " + navFadeColor(col, 0.26) + ";border-top-color:" + col + ";"
            + "animation:dshm-nav-spin .9s linear infinite;background-color:transparent;";
          return;
        }
        dot.style.cssText = "display:inline-block;flex:0 0 auto;vertical-align:middle;margin:0 6px 0 0;"
          + "width:" + ((c && c.w) || "6px") + ";height:" + ((c && c.h) || "6px") + ";"
          + "border-radius:" + ((c && c.br) || "50%") + ";"
          + "background-color:" + ((c && c.bg) || "rgb(84, 85, 87)") + ";";
      } catch (e) { }
    }
    // rgb(…)/rgba(…) 降透明度（宿主圆点色是 #545557 的实际计算值）。
    function navFadeColor(c, a) {
      try {
        const s = String(c || "");
        if (s.indexOf("rgba(") === 0) return s;
        if (s.indexOf("rgb(") === 0) return s.replace("rgb(", "rgba(").replace(")", ", " + a + ")");
        const h = s.replace("#", "");
        if (h.length === 6) return "rgba(" + parseInt(h.slice(0, 2), 16) + ", " + parseInt(h.slice(2, 4), 16) + ", " + parseInt(h.slice(4, 6), 16) + ", " + a + ")";
        return s;
      } catch (e) { return c; }
    }
    function navPrevBuild(tpl, mat, snaps, dotStyles) {
      try {
        tpl.setAttribute(NAV_PREVIEW_ATTR, "");
        tpl.setAttribute("aria-hidden", "true");
        // r85：卡片本体不再 fixed（它现在住在 shadow host 里，fixed/过渡都由 host 负责）；
        //   保持 box-sizing:border-box，host 的 auto 宽度才会正好等于卡片宽度。
        const css = ["position:relative", "left:auto", "top:auto", "margin:0", "display:block",
          "box-sizing:border-box", "pointer-events:none", "transform:none", "visibility:visible",
          "opacity:1", "overflow:hidden", "animation:none"];
        if (mat.bg && mat.bg !== "rgba(0, 0, 0, 0)") css.push("background-color:" + mat.bg);
        if (mat.bgi && mat.bgi !== "none") css.push("background-image:" + mat.bgi);
        if (mat.bf && mat.bf !== "none") css.push("backdrop-filter:" + mat.bf, "-webkit-backdrop-filter:" + mat.bf);
        if (mat.shadow && mat.shadow !== "none") css.push("box-shadow:" + mat.shadow);
        if (mat.radius) css.push("border-radius:" + mat.radius);
        if (mat.pad) css.push("padding:" + mat.pad);
        if (mat.w && mat.w !== "auto") css.push("width:" + mat.w);
        if (mat.border && mat.border.indexOf("0px") !== 0) css.push("border:" + mat.border);
        tpl.style.cssText = css.join(";");
        // ⚠ 必须在插「多份 status 克隆」之前抄快照，否则 nodes 列表里混进 extra，index 全错位。
        try {
          const nodes = [tpl].concat(Array.prototype.slice.call(tpl.querySelectorAll("*")));
          if (snaps) {
            const n = Math.min(nodes.length, snaps.length);
            for (let i = 1; i < n; i++) navPrevApplySnap(nodes[i], snaps[i]);
          }
        } catch (e) { }
        const title = tpl.querySelector('[class*="_hoverTitle"]');
        const status = tpl.querySelector('[class*="_hoverStatus"]');
        if (!title || !status) return null;
        let path = tpl.querySelector('[class*="_hoverPath"]');
        let time = tpl.querySelector('[class*="_hoverTime"]');
        // 模板来自 blank 会话时宿主不渲染时间行 ⇒ 用 path 行克隆一个（换回 hoverTime 类名）。
        if (!time && path) {
          time = path.cloneNode(true);
          try { time.className = String(path.className || "").replace(/hoverPath/, "hoverTime"); } catch (e) { }
          if (path.parentNode) path.parentNode.insertBefore(time, path.nextSibling);
        }
        const parts = [status];
        // status 子树在原树里的快照段（clone 树与 live 树同序 ⇒ index 可直接复用）
        let statusSnaps = null;
        try {
          if (snaps) {
            const live = [tpl].concat(Array.prototype.slice.call(tpl.querySelectorAll("*")));
            let k = -1;
            for (let i = 0; i < live.length; i++) { if (live[i] === status) { k = i; break; } }
            if (k >= 0) {
              const n = 1 + status.querySelectorAll("*").length;
              statusSnaps = snaps.slice(k, k + n);
            }
          }
        } catch (e) { }
        for (let i = 0; i < 2; i++) {
          const extra = status.cloneNode(true);
          extra.style.display = "none";
          try {
            if (statusSnaps) {
              const ex = [extra].concat(Array.prototype.slice.call(extra.querySelectorAll("*")));
              for (let j = 0; j < ex.length && j < statusSnaps.length; j++) navPrevApplySnap(ex[j], statusSnaps[j]);
            }
            extra.style.display = "none";
          } catch (e) { }
          if (status.parentNode) status.parentNode.appendChild(extra);
          parts.push(extra);
        }
        const info = { title: title, path: path, time: time, dotStyles: dotStyles || null, parts: [] };
        for (let i = 0; i < parts.length; i++) {
          const row = parts[i];
          // r87：把模板里的状态指示器（idle 系是 _dot_ 圆点；ongoing 系是 svg spinner）
          //   换成我们自己的 span —— svg 那套类样式出了 shadow 就失效（圆圈无描边 = 不可见）。
          let ind = row.querySelector('[class*="_dot_"]') || row.querySelector("svg");
          if (ind && ind.parentNode) {
            const sp = document.createElement("span");
            sp.setAttribute("data-dshm-navdot", "");
            sp.style.cssText = "display:inline-block;flex:0 0 auto;vertical-align:middle;margin:0 6px 0 0;width:10px;height:10px;border-radius:50%;";
            ind.parentNode.replaceChild(sp, ind);
            ind = sp;
          }
          const spans = row.querySelectorAll("span");
          const dot = ind;
          const st0 = (dot && dot.getAttribute("data-state")) || "idle";
          navPrevStyleDot(dot, st0, dotStyles);
          info.parts.push({
            row: row,
            dot: dot,
            label: spans.length ? spans[spans.length - 1] : null
          });
        }
        tpl.__dshmNav = info;
        // r85：把预览树搬进 shadow root。原因（实测）：预览内容的每次更新（文本 / data-state /
        //   行内样式）在 light DOM 里都会命中页面的 :has() 失效集 ⇒ 每次换行触发 1 次**全文档**
        //   样式重算（elementCount≈1600、44–66ms），这正是「内容切换很卡」的主因（.probe/tmp/dbg-r85-move2.mjs）。
        //   shadow root 不参与页面选择器匹配 ⇒ 同样的更新实测 0.3–1ms（.probe/tmp/dbg-r85-shadow.mjs：
        //   light 563ms/23 次 12 次全文档 vs shadow 34ms/17 次 0 次全文档）。
        try {
          const host = document.createElement("div");
          host.setAttribute(NAV_PREVIEW_ATTR, "");
          host.setAttribute("aria-hidden", "true");
          host.style.cssText = "position:fixed;left:0;top:0;margin:0;padding:0;background:none;border:0;"
            + "display:none;pointer-events:none;transform:none;overflow:hidden;will-change:top;"
            + "transition:top .14s cubic-bezier(.2,.8,.2,1);z-index:" + (mat.z && mat.z !== "auto" ? mat.z : "1000");
          const sr = host.attachShadow({ mode: "open" });
          try {
            // 用 adoptedStyleSheets：<style> 节点的文本会混进 shadowRoot.textContent（探针/读屏噪声）。
            const cssText = "@keyframes dshm-nav-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}";
            if (sr.adoptedStyleSheets && typeof CSSStyleSheet === "function") {
              const sheet = new CSSStyleSheet();
              sheet.replaceSync(cssText);
              sr.adoptedStyleSheets = [sheet];
            } else {
              const st = document.createElement("style");
              st.textContent = cssText;
              sr.appendChild(st);
            }
          } catch (e) { }
          sr.appendChild(tpl);
          host.__dshmNav = info;
          return host;
        } catch (e) { }
        return tpl;
      } catch (e) { return null; }
    }

    // ── r77：把 r27b/r74 的液态动效接回单实例预览 ──────────────────────────────
    //   r76 用「宿主卡模板 + 常驻单实例」换掉宿主 HoverCard 后，宿主卡不再挂载 ⇒
    //   motion 原来给宿主卡打的标（clip+tf 204ms 液态入场 / 鬼影退场）全部落空，
    //   用户看到的就只剩「140ms 淡入 + 瞬间消失」——「之前做的动效都没有了」。
    //   这里用 WAAPI 在预览元素自己身上复刻同一套：同一条提示档弹簧（TIP_RESPONSE/
    //   TIP_ZETA ⇒ 204ms）、同一组 clip+tf 关键帧（气泡盒 → 整盒）、同一个退场（缩回 + 淡出）。
    //   ⚠ 关键帧公式与 mark() 逐字对齐（bubble 圆以锚点为中心、dx 朝锚点、from/warp 缩放），
    //     改这里之前先对照 §1 r27b / r74 的几何段。
    let navPrevAnims = [];
    let navPrevAnimGen = 0;
    let navPrevOuting = false;
    function navPrevSprings() {
      return {
        S: springCurve(TIP_RESPONSE, TIP_ZETA, 48, false),
        Sc: springCurve(TIP_RESPONSE, TIP_ZETA, 48, true)
      };
    }
    function navPrevCancelAnims() {
      const list = navPrevAnims;
      navPrevAnims = [];
      for (let i = 0; i < list.length; i++) { try { list[i].cancel(); } catch (e) { } }
    }
    function navPrevClearInlineAnim() {
      if (!navPrevEl) return;
      try {
        navPrevEl.style.clipPath = "";
        navPrevEl.style.transform = "";
        navPrevEl.style.opacity = "";
      } catch (e) { }
    }
    function navPrevPlayIn(row) {
      if (!navPrevEl || !row || !row.isConnected) return;
      if (!cfg.on || reduceOn()) return;
      let r = null, a = null;
      try { r = navPrevEl.getBoundingClientRect(); a = row.getBoundingClientRect(); } catch (e) { return; }
      if (!r || !a || !r.width || !r.height || !a.width) return;
      const rr4 = radius4(navPrevEl, 16);
      const radius = rr4[0] || 16;
      const L = Math.max(0, +cfg.lift || 0);
      const down = a.top >= r.bottom - 1;
      const up = a.bottom <= r.top + 1;
      const dx = (down || up) ? 0 : (a.left + a.width / 2 >= r.left + r.width / 2 ? L : -L);
      const dy = down ? L : (up ? -L : 0);
      const f = Math.max(0.3, Math.min(1.05, +cfg.from || 1));
      const w = Math.max(0, Math.min(0.5, +cfg.warp || 0));
      const sx0 = f * (1 - w), sy0 = f;
      const D = Math.min(Math.max(8, +cfg.bubble || 34), r.width, r.height);
      const cx = a.left + a.width / 2 - r.left, cy = a.top + a.height / 2 - r.top;
      const left = Math.max(0, Math.min(r.width - D, cx - D / 2));
      const top = Math.max(0, Math.min(r.height - D, cy - D / 2));
      const clipFrom = "inset(" + top.toFixed(1) + "px " + (r.width - left - D).toFixed(1) + "px "
        + (r.height - top - D).toFixed(1) + "px " + left.toFixed(1) + "px round " + (D / 2).toFixed(1) + "px)";
      const clipTo = "inset(0 0 0 0 round " + radius + "px)";
      const ox = Math.max(0, Math.min(100, ((a.left + a.width / 2 - r.left) / r.width) * 100)).toFixed(1) + "%";
      const oy = down ? "100%" : (up ? "0%" : "50%");
      const pair = navPrevSprings();
      navPrevCancelAnims();
      navPrevClearInlineAnim();
      try { navPrevEl.style.transformOrigin = ox + " " + oy; } catch (e) { }
      let tf = null, clip = null;
      try {
        tf = navPrevEl.animate([
          { transform: "translate3d(" + dx + "px," + dy + "px,0) scale(" + sx0.toFixed(4) + "," + sy0.toFixed(4) + ")" },
          { transform: "translate3d(0,0,0) scale(1,1)" }
        ], { duration: pair.S.durationMs, easing: pair.S.easing, fill: "none" });
      } catch (e) { tf = null; }
      try {
        clip = navPrevEl.animate([{ clipPath: clipFrom }, { clipPath: clipTo }],
          { duration: pair.Sc.durationMs, easing: pair.Sc.easing, fill: "none" });
      } catch (e) { clip = null; }
      navPrevAnims = [tf, clip].filter(Boolean);
      navPrevInN++;
      const done = () => { try { navPrevClearInlineAnim(); } catch (e) { } };
      if (tf) { try { tf.finished.then(done, done); } catch (e) { } }
    }
    // 退场：缩回气泡 + 淡出（r27b 的「最终离开」液态鬼影的等价物；单实例不需要克隆）。
    function navPrevPlayOut(onDone) {
      const finish = () => { try { onDone && onDone(); } catch (e) { } };
      if (!navPrevEl || navPrevEl.style.display === "none") { finish(); return; }
      if (!cfg.on || reduceOn()) { finish(); return; }
      let r = null;
      try { r = navPrevEl.getBoundingClientRect(); } catch (e) { finish(); return; }
      if (!r || !r.width || !r.height) { finish(); return; }
      const gen = ++navPrevAnimGen;
      navPrevOuting = true;
      navPrevCancelAnims();
      const radius = radius4(navPrevEl, 16)[0] || 16;
      const D = Math.min(Math.max(8, +cfg.bubble || 34), r.width, r.height);
      const clipTo = "inset(" + ((r.height - D) / 2).toFixed(1) + "px " + ((r.width - D) / 2).toFixed(1) + "px round " + (D / 2).toFixed(1) + "px)";
      const dur = 150;
      let a1 = null, a2 = null;
      try {
        a1 = navPrevEl.animate([{ opacity: 1, transform: "translate3d(0,0,0) scale(1,1)" },
          { opacity: 0, transform: "translate3d(0,0,0) scale(.94,.94)" }],
          { duration: dur, easing: "cubic-bezier(.32,.72,0,1)", fill: "forwards" });
      } catch (e) { a1 = null; }
      try {
        a2 = navPrevEl.animate([{ clipPath: "inset(0 0 0 0 round " + radius + "px)" }, { clipPath: clipTo }],
          { duration: dur, easing: "cubic-bezier(.32,.72,0,1)", fill: "forwards" });
      } catch (e) { a2 = null; }
      navPrevAnims = [a1, a2].filter(Boolean);
      navPrevOutN++;
      const settle = () => {
        if (gen !== navPrevAnimGen) return;
        navPrevOuting = false;
        navPrevCancelAnims();
        navPrevClearInlineAnim();
        finish();
      };
      const guard = setTimeout(settle, dur + 120);
      const anchorAnim = a1 || a2;
      if (anchorAnim) {
        try {
          anchorAnim.finished.then(() => { try { clearTimeout(guard); } catch (e) { } settle(); },
            () => { try { clearTimeout(guard); } catch (e) { } settle(); });
        } catch (e) { }
      } else { try { clearTimeout(guard); } catch (e) { } settle(); }
    }
    // r78：延迟出现 —— 同一行内反复 pointerover 不重置倒计时；换行 / 滚轮 / 离开都会取消。
    function navPrevCancelShow() {
      if (navPrevShowT) { try { clearTimeout(navPrevShowT); } catch (e) { } navPrevShowT = 0; }
      navPrevShowRow = null;
    }
    function navPrevScheduleShow(row, delay, retry) {
      if (!cfg.on || !navPrevReady || !row || !row.isConnected) return;
      // r92：滚动之后没有真实 pointermove ⇒ 这不是「悬停」，不许起计时。
      //   ⚠ Chrome 的 pointerover 先于同一手势的 pointermove 派发 ⇒ 这里同步判会永远
      //   看到「滚动时的旧值」，把正常悬停也误杀。所以先延迟 ~48ms 让 pointermove 落地
      //   再判一次；最多重试 2 次，仍不成立（纯补发的合成 pointerover）就放弃。
      if (!navPrevMovedSinceScroll()) {
        if (!retry) {
          try {
            setTimeout(() => {
              try {
                // 48ms 内指针可能已经移走 ⇒ 只剩「补发的合成 pointerover」时不要再排计时。
                const live = navPrevRowAtPoint();
                if (!live || live !== row) return;
                navPrevScheduleShow(row, delay, 1);
              } catch (e) { }
            }, 48);
          } catch (e) { }
        }
        return;
      }
      if (navPrevShowT && navPrevShowRow === row) return;
      navPrevCancelShow();
      navPrevShowRow = row;
      try {
        navPrevShowT = setTimeout(() => {
          navPrevShowT = 0;
          const r = navPrevShowRow; navPrevShowRow = null;
          if (!cfg.on || !r || !r.isConnected) return;
          // r86：滚轮/列表滚动期间到点 ⇒ 作废（滚轮已重置计时，不能让旧计时器把窗口带出来）。
          // r92：到点前若没有新的 pointermove（事件来自滚动/重渲染）⇒ 同样作废。
          if (wheelStorm() || navPrevListStorm() || !navPrevMovedSinceScroll()) return;
          // r93：到点那一刻指针必须仍在这个行上（鼠标移走后 pointerout 可能被合成事件打乱）。
          const live = navPrevRowAtPoint();
          if (!live || live !== r) return;
          navPrevShow(r);
          // r101：只有卡片真的显示出来才启动自研跑马灯。navPrevShow 在 navPrevApplyContent
          //   失败时提前 return、卡片保持 display:none；此时若照样开滚，navPrevScheduleHide 的
          //   「已隐藏就早退」分支永远不会执行 ⇒ 标题会一路滚到底且没人 stop（用户 m00001 的同源洞）。
          if (navPrevRow === r) navPrevMarqueeStart(r);
        }, delay === undefined ? NAV_SHOW_DELAY_MS : delay);
      } catch (e) { }
    }

    // r81：内容只写「变化了的值」——textContent 重写会换 Text 节点 ⇒ 派生一次样式/布局失效；
    //   快速扫行时 pointerover 会连发多次，必须让相同内容零写入。
    function navPrevSetText(el, s) {
      if (!el) return;
      const v = String(s);
      // r81：优先改已有 Text 节点的 nodeValue（characterData 失效只波及本元素），
      //   避免 textContent 换节点 —— light DOM 插入会触发整页 style recalc（本页 40–180ms）。
      const f = el.firstChild;
      if (f && f.nodeType === 3 && el.childNodes.length === 1) {
        if (f.nodeValue !== v) f.nodeValue = v;
        return;
      }
      if (el.textContent !== v) el.textContent = v;
    }
    function navPrevSetDisplay(el, v) {
      if (!el) return;
      const val = v === "" ? (el.__dshmDisplay || "") : v;
      if (el.style.display !== val) el.style.display = val;
    }
    function navPrevCancelMove() {
      if (navPrevMoveT) { try { clearTimeout(navPrevMoveT); } catch (e) { } navPrevMoveT = 0; }
      navPrevMoveRow = null;
      if (navPrevPendingRaf) { try { cancelAnimationFrame(navPrevPendingRaf); } catch (e) { } navPrevPendingRaf = 0; }
      navPrevPendingRow = null;
    }
    // 只换内容（不读布局、不写位置）：navbar 的「同一元素、内容即换」。
    function navPrevApplyContent(row) {
      const node = navPrevFiberNode(row);
      if (!node) return false;
      const info = navPrevEl && navPrevEl.__dshmNav;
      if (!info) return false;
      // r88（用户 m02799）：工作区行与会话行共用同一个预览元素 —— 内容口径按行类型分流，
      //   行为（1s 延迟 / 扫行只换内容 / 0.5s 平移 / 滚轮重置）完全一致。
      const isWs = !!node.__ws;
      navPrevSetText(info.title, isWs ? (node.title || "未命名") : (node.blank ? "新会话" : (node.title || "未命名")));
      try {
        if (info.path) {
          const path = isWs ? (node.path || "") : node.cwd;
          if (path) { navPrevSetText(info.path, isWs ? String(path) : navPrevAbbrev(path)); navPrevSetDisplay(info.path, ""); }
          else navPrevSetDisplay(info.path, "none");
        }
        if (info.time) {
          if (isWs) {
            const ct = navPrevCreatedLabel(node.createdAt);
            if (ct) { navPrevSetText(info.time, ct); navPrevSetDisplay(info.time, ""); }
            else navPrevSetDisplay(info.time, "none");
          } else if (!node.blank && node.updatedAt) {
            navPrevSetText(info.time, navPrevRelTime(node.updatedAt, Date.now()));
            navPrevSetDisplay(info.time, "");
          } else navPrevSetDisplay(info.time, "none");
        }
      } catch (e) { }
      try {
        const sts = isWs ? [] : navPrevStatuses(node);
        for (let i = 0; i < info.parts.length; i++) {
          const part = info.parts[i];
          const s = sts[i];
          if (!s) { navPrevSetDisplay(part.row, "none"); continue; }
          navPrevSetDisplay(part.row, "");
          navPrevSetText(part.label, s.label);
          if (part.dot) {
            navPrevSetDisplay(part.dot, s.archived ? "none" : "");
            navPrevStyleDot(part.dot, s.state, info.dotStyles);
          }
        }
      } catch (e) { }
      return true;
    }
    // 快速扫行：多次 pointerover 合并到下一帧，只做一次内容更新（不读布局、不写位置）。
    function navPrevQueueSwap(row) {
      // r82：内容切换改为**同步落地**。此前用 rAF 合并，实测在 4× CPU 节流 + 别家 rAF 长任务
      //   （扫行时页面里每帧都有 47–113ms 的 rAF/定时器任务）下，pointerover 到内容更新的延迟
      //   可达 4–93ms —— 用户感知就是「内容切换卡顿」。文本更新只是 nodeValue 写入（motion 自身
      //   在 profile 里采样不到），同步做完全不影响帧预算；同一行内的重复事件仍由调用方早退。
      if (!cfg.on || !navPrevReady || !navPrevEl || !row) return;
      if (navPrevPendingRaf) { try { cancelAnimationFrame(navPrevPendingRaf); } catch (e) { } navPrevPendingRaf = 0; }
      navPrevPendingRow = null;
      if (!row.isConnected || navPrevEl.style.display === "none") return;
      if (navPrevRow === row) return;
      navPrevMarqueeStop();
      if (!navPrevApplyContent(row)) return;
      navPrevRow = row;
      navPrevSwapN++;
      navPrevScheduleMove(row);
    }
    // 停留满 0.5s ⇒ 窗口平移到该行（top .14s；navbar 的延迟跟随）。
    function navPrevScheduleMove(row) {
      if (navPrevMoveT && navPrevMoveRow === row) return;
      if (navPrevMoveT) { try { clearTimeout(navPrevMoveT); } catch (e) { } navPrevMoveT = 0; }
      navPrevMoveRow = row;
      try {
        navPrevMoveT = setTimeout(() => {
          navPrevMoveT = 0;
          let r = navPrevMoveRow;
          navPrevMoveRow = null;
          if (!cfg.on || !navPrevEl || navPrevEl.style.display === "none") return;
          if (!r || !r.isConnected) {
            const live = navPrevRowAtPoint();
            if (!live) return;
            if (navPrevRow === live) { navPrevMoveTo(live); return; }
            r = live;
          }
          if (wheelStorm() || navPrevListStorm()) { navPrevScheduleMove(r); return; }
          navPrevMoveTo(r);
        }, NAV_MOVE_DELAY_MS);
      } catch (e) { }
    }
    // 宿主 React 会重渲染行（节点被替换）⇒ 定时器到点时旧引用可能已断开，按指针位置重新解析。
    // r81：侧栏列表滚动专用时间戳 —— 聊天区流式滚动也走 document scroll，
    //   若共用 lastScrollTs，正在生成的会话会让「停留 0.5s 平移」永远被推迟。
    let navPrevListScrollTs = -1e9;
    function navPrevListStorm() { return performance.now() - navPrevListScrollTs < 240; }
    // r92（用户 m03173「滚轮之后还是会冒出小窗」）：滚轮/列表滚动之后**必须**先有一次真实的
    //   pointermove 才允许重新起 1s 悬浮计时。宿主在滚动停下后仍会重渲染行并补发 pointerover，
    //   那种事件可能晚于 220ms 风暴窗口 ⇒ 老判据挡不住，滚完 1s 小窗就自己冒出来。
    function navPrevMovedSinceScroll() {
      return lastPtrMoveTs > lastWheelTs && lastPtrMoveTs > navPrevListScrollTs;
    }
    function navPrevListOf(row) {
      try {
        let n = row && row.parentElement;
        for (let i = 0; i < 12 && n; i++) {
          const cs = getComputedStyle(n);
          if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && n.scrollHeight > n.clientHeight + 2) return n;
          n = n.parentElement;
        }
        return row && row.parentElement ? row.parentElement : null;
      } catch (e) { return null; }
    }
    function navPrevNearRowAt(x, y, t) {
      try {
        const list = navPrevListEl;
        if (!list || !list.isConnected) return false;
        const lr = list.getBoundingClientRect();
        if (x < lr.left || x > lr.right) return false;
        // 只认「行容器」（分组 section / 列表容器）：分组标题按钮虽然也夹在两行之间，
        //   但它本身不包含任何会话行 ⇒ 不算行间穿行，照常收起。
        // r85 修：`onNavOut` 传进来的 `t` 是「正在离开的行」本身，行里当然不含行 ⇒ 行间穿行会被
        //   误判成离开、140ms 后把还停在缝隙里的预览收掉。改用指针位置上的真实元素判定。
        let probe = t;
        try { const at = document.elementFromPoint(x, y); if (at) probe = at; } catch (e) { }
        try { if (probe && probe.closest && probe.closest(NAV_ROW_SEL)) return true; } catch (e) { }
        let isRowsHolder = false;
        try {
          if (probe && probe.nodeType === 1 && probe.querySelector) {
            isRowsHolder = !!probe.querySelector(NAV_ROW_SEL);
          }
        } catch (e) { }
        if (!isRowsHolder) return false;
        const rows = list.querySelectorAll(NAV_ROW_SEL);
        for (let i = 0; i < rows.length; i++) {
          const b = rows[i].getBoundingClientRect();
          // 行高 32、行距 34 ⇒ 缝隙只有 2px；贴边 6px 内算行间。
          if (y >= b.top - 6 && y <= b.bottom + 6) return true;
        }
        return false;
      } catch (e) { return false; }
    }
    // perf(r87): 每次滚轮都会走 hideNow → 这里原本对全部会话行逐个读 scrollLeft
    // （读 = 强制样式/布局；滚动中样式是脏的 ⇒ 每行一次 forced layout，实测 3s 7453 次）。
    // 200ms 内只扫一次即可：它只是清理跑马灯残留的滚动位置，不需要逐 wheel 实时。
    let navPrevResetAt = 0;
    let navPrevDirtyEl = null;
    function navPrevResetTitles() {
      try {
        const nowTs = (typeof performance !== "undefined" ? performance.now() : Date.now());
        if (nowTs - navPrevResetAt < 200) return;
        navPrevResetAt = nowTs;
        const list = navPrevListEl || document;
        const rows = list.querySelectorAll(NAV_ROW_SEL);
        let anyDirty = navPrevDirtyEl !== null;
        for (let i = 0; i < rows.length && !anyDirty; i++) {
          const el = navPrevTitleOf(rows[i]);
          // r101：宿主的 data-marquee（CSS 跑马灯）也算脏 —— 它由 pointerout 拦截漏下来，
          //   必须和自研的 scrolled/clipped 一起清。
          if (el && (el.hasAttribute("data-scrolled") || el.hasAttribute("data-clipped") || el.hasAttribute("data-marquee"))) anyDirty = true;
        }
        // perf(r89): 只有跑马灯动过 scrollLeft（或宿主打了 scrolled/clipped 标记）时才需要清理；
        // 常规滚动直接 return，连 scrollLeft 都不读 —— 读 scrollLeft 是强制样式/布局。
        if (!anyDirty) return;
        navPrevDirtyEl = null;
        for (let i = 0; i < rows.length; i++) {
          const el = navPrevTitleOf(rows[i]);
          if (!el) continue;
          if (el.scrollLeft > 0 || el.hasAttribute("data-scrolled") || el.hasAttribute("data-clipped") || el.hasAttribute("data-marquee")) {
            try { el.scrollLeft = 0; } catch (e) { }
            try { delete el.dataset.scrolled; delete el.dataset.clipped; } catch (e) { }
            navPrevHostMarqueeClear(el);
          }
        }
      } catch (e) { }
    }
    function navPrevCancelHide() {
      if (navPrevHideT) { try { clearTimeout(navPrevHideT); } catch (e) { } navPrevHideT = 0; }
    }
    function navPrevRowAtPoint(x, y) {
      try {
        const el = document.elementFromPoint(typeof x === "number" ? x : ptr.x, typeof y === "number" ? y : ptr.y);
        return el && el.closest ? el.closest(NAV_ROW_SEL) : null;
      } catch (e) { return null; }
    }
    function navPrevMoveTo(row) {
      try {
        const r = row.getBoundingClientRect();
        const h = navPrevEl.offsetHeight || 96;
        const w = navPrevEl.offsetWidth || 244;
        let left = Math.round(r.right + 8);
        if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
        let top = Math.round(Math.min(window.innerHeight - h - 8, r.top));
        if (top < 8) top = 8;
        const curTop = parseFloat(navPrevEl.style.top || "0") || 0;
        const curLeft = parseFloat(navPrevEl.style.left || "0") || 0;
        if (curLeft !== left) navPrevEl.style.left = left + "px";
        if (Math.abs(top - curTop) >= 0.5) { navPrevEl.style.top = top + "px"; navPrevMoveN++; }
        navPrevMarqueeStart(row);
      } catch (e) { }
    }

    function navPrevShow(row) {
      if (!cfg.on || !navPrevReady || !navPrevEl || !row || !row.isConnected) return;
      navPrevCancelShow();
      navPrevListEl = navPrevListOf(row);
      if (navPrevHideT) { try { clearTimeout(navPrevHideT); } catch (e) { } navPrevHideT = 0; }
      // 退场动画还没播完就重新 hover 回来：取消退场，按「首次出现」重播液态入场。
      const wasOuting = navPrevOuting;
      if (wasOuting) { navPrevCancelAnims(); navPrevClearInlineAnim(); navPrevOuting = false; }
      if (!navPrevApplyContent(row)) return;
      const wasShown = navPrevEl.style.display !== "none" && !wasOuting;
      if (!wasShown) { navPrevCancelAnims(); navPrevClearInlineAnim(); }
      if (wasShown) {
        // r81：已有预览时换行只换内容，窗口位置等「停留满 0.5s」再平移（navPrevScheduleMove）。
        navPrevRow = row;
        navPrevScheduleMove(row);
        return;
      }
      // 位置：先 display 再量高（宿主 place() 同口径：left=row.right+8、top=min(innerHeight-h-8,row.top)）
      //   首次出现时临时关掉 top 过渡，否则会从 top:0 滑下来（navbar 是就位出现 + 轻微淡入）。
      try {
        if (!wasShown) navPrevEl.style.transition = "none";
        navPrevEl.style.display = "block";
      } catch (e) { }
      let left = 0, top = 0;
      try {
        const r = row.getBoundingClientRect();
        const h = navPrevEl.offsetHeight || 96;
        const w = navPrevEl.offsetWidth || 244;
        left = Math.round(r.right + 8);
        if (left + w > window.innerWidth - 8) left = Math.max(8, window.innerWidth - w - 8);
        top = Math.round(Math.min(window.innerHeight - h - 8, r.top));
        if (top < 8) top = 8;
      } catch (e) { }
      try {
        navPrevEl.style.left = left + "px";
        if (!wasShown) {
          navPrevEl.style.top = top + "px";
          void navPrevEl.offsetWidth;   // 强制让「无过渡」的新位置落定
          navPrevEl.style.transition = "top .14s cubic-bezier(.2,.8,.2,1)";
        } else if (navPrevRow && navPrevRow !== row) {
          // r78：近距离换行「不改变窗口位置、只换内容」—— 与工作区 HoverCard 的 r74 钉位语义一致
          //   （工作区卡在 r74 起就是：差值 ≤ max(48,min(96,h/2)) 时钉住位置）。远距仍走 top .14s 滑移。
          const curTop = parseFloat(navPrevEl.style.top || "0") || 0;
          const dyLimit = Math.max(48, Math.min(96, Math.round((navPrevEl.offsetHeight || 96) * 0.5)));
          if (Math.abs(top - curTop) <= dyLimit) navPrevPinN++;
          else navPrevEl.style.top = top + "px";
        } else {
          navPrevEl.style.top = top + "px";
        }
      } catch (e) { }
      if (!wasShown) {
        navPrevShowN++;
        // r77：首次出现 = 提示档液态（clip+tf 204ms），与 r27b 宿主卡同一条弹簧/同一组几何。
        //   切换（单实例内部换内容）不重播入场，只靠 top .14s 滑移 + 内容即换（navbar 语义）。
        try { navPrevPlayIn(row); } catch (e) { }
      } else if (navPrevRow !== row) {
        navPrevSwapN++;
      }
      navPrevRow = row;
    }

    function navPrevHideNow(animated) {
      if (navPrevHideT) { try { clearTimeout(navPrevHideT); } catch (e) { } navPrevHideT = 0; }
      if (navPrevRevealT) { try { clearTimeout(navPrevRevealT); } catch (e) { } navPrevRevealT = 0; }
      navPrevMarqueeStop();
      navPrevResetTitles();
      navPrevCancelMove();
      navPrevRow = null;
      if (!navPrevEl) return;
      if (navPrevEl.style.display === "none") { navPrevCancelAnims(); navPrevClearInlineAnim(); return; }
      if (animated) {
        // 指针离开 / 离开侧栏：液态缩回 + 淡出 150ms，播完再真正 display:none。
        navPrevPlayOut(() => {
          try { navPrevEl.style.display = "none"; } catch (e) { }
          navPrevClearInlineAnim();
        });
        return;
      }
      // 滚轮 / teardown / 点击打开会话：必须「立刻收回」，不播退场。
      navPrevOuting = false;
      navPrevCancelAnims();
      navPrevClearInlineAnim();
      try { navPrevEl.style.display = "none"; } catch (e) { }
    }

    function navPrevScheduleHide(delay) {
      // r101：卡片已隐藏（或根本没有卡片）时也得停掉自研跑马灯 —— 否则「显示失败 / 已被别人
      //   display:none」的那一路永远不会走到 navPrevHideNow，scrollLeft 就一路滚到底。
      if (!navPrevEl || navPrevEl.style.display === "none") { navPrevMarqueeStop(); return; }
      if (navPrevHideT) return;
      navPrevCancelMove();
      try { navPrevHideT = setTimeout(() => { navPrevHideT = 0; navPrevHideNow(true); }, delay || 100); } catch (e) { }
    }

    // 滚轮：立即收回；停稳（无 wheel 220ms + 指针静止 120ms）后若指针仍在某一行上再出现。
    function navPrevWheelHide() {
      // r86：滚轮 = 重置「1s 悬浮计时」。这里只收回并清掉待出现的倒计时，
      //   **不再**排「停稳后自动重现」——否则用户滚完不悬停，1s 后小窗又会自己弹出来（用户 m02673）。
      //   要再出现必须由新的 pointerover / 悬停重新计满 1s。
      navPrevCancelShow();
      navPrevCancelMove();
      if (!navPrevReady) return;
      navPrevHideNow();
    }

    // 标题跑马灯：宿主 useTitleMarquee 的同算法重做（拦 pointerover 后宿主收不到 enter）。
    function navPrevTitleOf(row) {
      try {
        const cn = typeof row.className === "string" ? row.className : "";
        const m = /^([A-Za-z0-9]+)_/.exec(cn);
        const p = m ? m[1] : "";
        const el = (p && row.querySelector('[class*="' + p + '_title"]')) || row.querySelector('[class*="_title"]');
        return el && el.scrollWidth !== undefined ? el : null;
      } catch (e) { return null; }
    }

    function navPrevPlaceTitle(el, left, range) {
      try {
        if (typeof el.scrollTo === "function") el.scrollTo({ left: left, behavior: "instant" });
        else el.scrollLeft = left;
        if (left > 0) el.dataset.scrolled = ""; else delete el.dataset.scrolled;
        if (left < range) el.dataset.clipped = ""; else delete el.dataset.clipped;
      } catch (e) { }
    }

    // r101：宿主 0.2.3 的标题跑马灯（primitives `useHoverMarquee`）= 标题 span 上的
    //   `data-marquee` + `--dsh-marquee-range/--dsh-marquee-duration`，由 CSS 动画
    //   `[data-marquee]>.travel{animation:travel var(--dur) linear forwards}` 平移。
    //   宿主自己只在 onPointerLeave 里 rest()；而行上的 pointerout 被我们拦掉，所以必须由
    //   这边在「离开行 / 收卡 / 点击离开文档」时手动清掉，否则动画跑完会永久定格在滚出位置。
    function navPrevHostMarqueeClear(el) {
      try {
        if (!el || !el.hasAttribute) return;
        if (el.hasAttribute("data-marquee")) { try { el.removeAttribute("data-marquee"); } catch (e) { } }
        if (el.style) {
          el.style.removeProperty("--dsh-marquee-range");
          el.style.removeProperty("--dsh-marquee-duration");
        }
      } catch (e) { }
    }

    function navPrevMarqueeStop() {
      if (navPrevMarqueeRaf) { try { cancelAnimationFrame(navPrevMarqueeRaf); } catch (e) { } navPrevMarqueeRaf = 0; }
      const row = navPrevMarqueeRow;
      navPrevMarqueeRow = null;
      if (!row) return;
      try {
        const el = navPrevTitleOf(row);
        if (el) { navPrevPlaceTitle(el, 0, 0); navPrevHostMarqueeClear(el); }
      } catch (e) { }
    }

    function navPrevMarqueeStart(row) {
      if (navPrevMarqueeRow === row) return;
      // r107：跑马灯总开关关闭时连自研兜底也不启动（宿主那半由 buildCss 的覆盖规则压掉）。
      if (!cfg.marquee) return;
      // r101：卡片不在就别开滚（启动方是「显示成功」那一支，这里是兜底）。
      if (!navPrevEl || navPrevEl.style.display === "none") return;
      // r84：只有指针真的停在这一行（或其子元素）上才滚动标题。引导期的合成 hover、
      //   或者已被宿主替换掉的陈旧行，都不能把标题滚出去（否则会永久停在滚动末尾）。
      try {
        const at = navPrevRowAtPoint();
        if (!at || (at !== row && !(row.contains && row.contains(at)))) return;
      } catch (e) { return; }
      navPrevMarqueeStop();
      const el = navPrevTitleOf(row);
      if (!el) return;
      // r101：宿主自己已经在跑 data-marquee（实测悬停 enter 仍能到达 React）⇒ 交给宿主，
      //   别再叠一份 scrollLeft（两份同时动 = 双倍位移 + mask 裁切错位）。
      if (el.hasAttribute("data-marquee")) return;
      const range = el.scrollWidth - el.clientWidth;
      if (!(range > 8)) return;
      navPrevMarqueeRow = row;
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        navPrevPlaceTitle(el, range, range);
        return;
      }
      let prev = -1, pos = 0;
      const step = (now) => {
        if (prev >= 0) pos += (now - prev) * NAV_MARQUEE_PX_PER_MS;
        prev = now;
        navPrevPlaceTitle(el, Math.min(pos, range), range);
        navPrevMarqueeRaf = pos < range ? requestAnimationFrame(step) : 0;
      };
      navPrevMarqueeRaf = requestAnimationFrame(step);
    }

    // 引导：宿主卡一出现就藏起来 + 下一帧克隆成模板（用户看不到那张卡）。
    // r76：这张宿主卡是不是**会话行**的预览卡？宿主 place() 的契约：
    //   left = row.right + 8、top = min(innerHeight - h - 8, row.top)。
    //   ⚠ 必须判：会话行以外的 HoverCard（工作区行、git 提交行…）仍归宿主 + motion 原有
    //     液态/打标管线；早先不判就把它们一起 visibility:hidden 了 ⇒ motion 的
    //     looksLikeSurface 把隐藏元素当不可见、拒绝打标 ⇒ 工作区卡既没玻璃也没动画。
    function navPrevCardRow(card) {
      try {
        const r = card.getBoundingClientRect();
        if (!(r.width > 8 && r.height > 8)) return null;
        const rows = document.querySelectorAll(NAV_ROW_SEL);
        for (let i = 0; i < rows.length; i++) {
          const b = rows[i].getBoundingClientRect();
          if (!(b.width > 40 && b.height > 12)) continue;
          if (Math.abs((b.right + 8) - r.left) > 8) continue;
          const want = Math.min(innerHeight - r.height - 8, b.top);
          if (Math.abs(want - r.top) > 14) continue;
          return rows[i];
        }
      } catch (e) { }
      return null;
    }

    function navPrevBootCapture(card) {
      if (navPrevReady || navPrevEl || !card || !card.isConnected) return;
      const brow = navPrevBootRow;
      if (!brow) return;   // 只在引导窗口里接管；引导失败就完全不打扰宿主
      try {
        const cs = getComputedStyle(card);
        const mat = {
          bg: cs.backgroundColor,
          bgi: cs.backgroundImage,
          bf: cs.backdropFilter || cs.webkitBackdropFilter,
          shadow: cs.boxShadow,
          radius: cs.borderRadius,
          pad: cs.padding,
          w: cs.width,
          border: cs.borderTopWidth + " " + cs.borderTopStyle + " " + cs.borderTopColor,
          z: cs.zIndex
        };
        // live 卡上先拍 computed 快照（clone 之后就是游离节点，拿不到页面样式）
        const snaps = navPrevSnapshotTree(card);
        const dotStyles = navPrevDotStyles(card);
        const tpl = card.cloneNode(true);
        navPrevScrub(tpl);
        const el = navPrevBuild(tpl, mat, snaps, dotStyles);
        if (!el) { navPrevFailN++; return; }
        document.body.appendChild(el);
        // 先发 pointerout（此时 navPrevReady 还是 false ⇒ 我们的 capture 处理器不会拦，
        //   React 能收到 ⇒ 宿主 HoverCard 关闭 + 跑马灯 leave 复位），再置位接管状态。
        try {
          brow.dispatchEvent(new PointerEvent("pointerout", {
            bubbles: true, cancelable: false, composed: true, pointerType: "mouse",
            isPrimary: true, relatedTarget: document.body
          }));
        } catch (e) { }
        navPrevEl = el;
        navPrevReady = true;
        navPrevCapN++;
        navPrevBootRow = null;
        if (navPrevBootT) { try { clearTimeout(navPrevBootT); } catch (e) { } navPrevBootT = 0; }
        try { card.style.visibility = "hidden"; } catch (e) { }
        // 兜底：宿主若没在 grace（200ms）内收掉模板卡，就自己摘掉 —— 它能命中 motion 的
        //   `[data-dshm-glass]` 选择器，留着会干扰「第一个已打标元素」这类查询/探针。
        try { setTimeout(() => { try { if (card.isConnected) card.remove(); } catch (e) { } navPrevResetTitles(); }, 480); } catch (e) { }
      } catch (e) { navPrevFailN++; }
    }

    function navPrevBootstrap() {
      if (!cfg.on || navPrevReady || navPrevEl || navPrevBootN >= NAV_BOOT_MAX) return;
      navPrevBootN++;
      let row = null;
      try {
        const rows = document.querySelectorAll(NAV_BOOT_SEL);
        for (let i = 0; i < rows.length; i++) {
          const el = rows[i];
          if (!el.isConnected) continue;
          const node = navPrevFiberNode(el);
          if (!node) continue;
          if (!row) row = el;
          if (!node.blank) { row = el; break; }   // 非 blank 会话的模板才有「时间」行
        }
      } catch (e) { }
      if (!row) { navPrevScheduleBoot(1500); return; }
      try {
        if (ptr.el && ptr.el.closest && ptr.el.closest(NAV_ROW_SEL)) { navPrevScheduleBoot(1500); return; }
      } catch (e) { }
      try {
        const r = row.getBoundingClientRect();
        if (!(r.width > 20 && r.height > 10)) { navPrevScheduleBoot(1200); return; }
        navPrevBootRow = row;
        row.dispatchEvent(new PointerEvent("pointerover", {
          bubbles: true, cancelable: false, composed: true, pointerType: "mouse",
          isPrimary: true, clientX: r.left + 24, clientY: r.top + r.height / 2
        }));
      } catch (e) { navPrevFailN++; navPrevBootRow = null; }
      navPrevScheduleBoot(NAV_BOOT_MS + 200);
    }

    function navPrevScheduleBoot(delay) {
      if (navPrevBootT) { try { clearTimeout(navPrevBootT); } catch (e) { } }
      try { navPrevBootT = setTimeout(() => { navPrevBootT = 0; navPrevBootstrap(); }, delay || NAV_BOOT_MS); } catch (e) { }
    }

    function hoverCarryGeo(el) {
      let pr = null;
      const s = navSwap;
      if (s && s.prevRect) {
        if (performance.now() - s.ts <= 300) pr = s.prevRect;   // 过期矩形不许用
        s.prevRect = null;
      }
      if (!pr) {
        // 跨批换卡：那条鬼影已经被下一个 mark() 接手 ⇒ 取消它（不许「旧卡缩小消失」）。
        const hs = hoverSwap;
        if (hs) {
          const dt = performance.now() - hs.ts;
          if (dt <= HOVER_SWAP_MS) {
            try {
              if (hs.ghost && hs.ghost.isConnected) {
                const g = hs.ghost.getBoundingClientRect();
                if (g && g.width > 8 && g.height > 8) pr = { x: g.left, y: g.top, w: g.width, h: g.height };
              }
            } catch (e) { }
            if (!pr && dt <= 140 && hs.info && hs.info.w > 8 && hs.info.h > 8) pr = hs.info;
          }
          if (pr) { hoverSwap = null; releaseTipGhost(hs); hoverSwapCount++; }
        }
      }
      if (!pr) return null;
      let r = null; try { r = el.getBoundingClientRect(); } catch (e) { return null; }
      if (!r || !(r.width > 8) || !(r.height > 8)) return null;
      // 只做平移：官方 navbar 的换行是同一个卡让 top 滑过去（内容即换、**不缩放**）。
      // 之前按旧卡尺寸做 scaleY 会把文字短暂压扁/拉长（用户「抽出不得体」的一部分），
      // 且高度差大的卡会有明显「延伸感」；改为纯平移后和 navbar 语义一致。
      return {
        dx: (pr.x + pr.w / 2) - (r.left + r.width / 2),
        dy: (pr.y + pr.h / 2) - (r.top + r.height / 2),
      };
    }
    // ── ④g 第三方「微型提示」进出场（r69）──────────────────────────────────────
    //   用户 m00590：「这样的小弹窗也需要修复一下，消失动效不完善，而且会出现重复的
    //   不同样式的弹窗」+ 截图（composer 用量环上方两个叠层气泡）。
    //   取证（.probe/recon-tip-usage.mjs / recon-tip2.mjs，产物 .probe/out/recon-tip*/）：
    //     · 用量环 `.dsh-ocg-wrap[role=button]` 悬停时，dsh-opencode-go-quota 自绘
    //       `.dsh-ocg-tip`（115×43、绝对定位在环上方、零 animation、无 data-dshm-glass）；
    //     · 同一个 anchor 上还写着 `title="5小时 已用 19% · 1 小时 23 分 后重置"`
    //       ⇒ 浏览器再弹一个原生黑色 title 气泡，内容逐字相同、样式完全不同 = 用户说的
    //       「重复的不同样式的弹窗」。
    //   这两类节点既没有 role=tooltip，也不在 NEAR_SEL（`-tip` 后缀被刻意排除，见 consider
    //   的注释「tip 走 TIP_SEL + 指针路径」），所以 ①入场/退场 ②重复 title 都不归任何模块管。
    //   ④g 只接这两件事，判据刻意收得很窄（见 tipMiniHostOk）：自己就是提示表面、绝对定位、
    //   有底/阴影、子树 ≤48、刚悬停才出现 —— 不碰官方浮层（role/ATTR_MARK），也不碰
    //   上下文洞察的 hovertip（#lc-hovertip-bubble，那套走 r28 tipSwap）。
    const TIP_MINI_SEL = '[class*="-tip"],[class*="_tip"],[class*="tooltip" i],[class*="Tooltip"]';
    const TIP_MINI_MAX_SUB = 48;
    const TIP_MINI_ATTR = "data-dshm-tipmini";
    const TIP_MINI_IN_MS = 160, TIP_MINI_OUT_MS = 140;
    const TIP_MINI_EASE_IN = "cubic-bezier(.2,.8,.2,1)";    // 与 r32 操作反馈同曲线
    const TIP_MINI_EASE_OUT = "cubic-bezier(.42,0,1,1)";    // 与 r67 退场末段同曲线
    const tipMiniInfo = new WeakMap();   // el → {x,y,w,h,parent,next,anim,owner}
    const tipMiniTitles = new Map();     // title owner → 原 title 文本（离开时写回）
    const tipMiniTitleObs = new Map();   // title owner → 作用域内 attribute observer
    const tipMiniLive = new Set();       // 当前已接管的提示（在 DOM 里、非鬼影）
    let tipMiniGhost = null;             // 最近一个退场鬼影（同一 owner 再次出现时立刻收掉）
    let tipMiniInN = 0, tipMiniOutN = 0, tipMiniTitleN = 0, tipMiniSkip = 0;

    // 重复气泡之源：提供方把同一段文字写进 anchor 的 `title`。这里只「搬走」不销毁，
    // 离开时写回；期间用作用域内 attribute observer 盯住 React 的重写（倒计时文本每分钟
    // 变一次 ⇒ 宿主会在悬停中把 title 重新挂上）。
    function tipMiniTitleOwner(el) {
      try {
        for (let n = el, i = 0; n && n.nodeType === 1 && i < 5; n = n.parentElement, i++) {
          if (n.hasAttribute && n.hasAttribute("title")) return n;
        }
      } catch (e) { }
      return null;
    }
    function tipMiniWatchTitle(owner) {
      try {
        if (!owner || tipMiniTitleObs.has(owner)) return;
        const mo = new MutationObserver(() => {
          try {
            if (!owner.hasAttribute("title")) return;
            tipMiniTitles.set(owner, owner.getAttribute("title") || "");
            owner.removeAttribute("title");
            tipMiniTitleN++;
          } catch (e) { }
        });
        mo.observe(owner, { attributes: true, attributeFilter: ["title"] });
        tipMiniTitleObs.set(owner, mo);
      } catch (e) { }
    }
    function tipMiniUnwatchTitle(owner) {
      try {
        const mo = tipMiniTitleObs.get(owner);
        if (mo) { mo.disconnect(); tipMiniTitleObs.delete(owner); }
      } catch (e) { }
    }
    function tipMiniMuteTitle(el) {
      const owner = tipMiniTitleOwner(el);
      if (!owner) return null;
      try {
        if (!tipMiniTitles.has(owner)) tipMiniTitles.set(owner, owner.getAttribute("title") || "");
        owner.removeAttribute("title");
        tipMiniTitleN++;
      } catch (e) { }
      tipMiniWatchTitle(owner);
      return owner;
    }
    function tipMiniRestoreTitles() {
      try { tipMiniTitleObs.forEach((mo) => { try { mo.disconnect(); } catch (e) { } }); tipMiniTitleObs.clear(); } catch (e) { }
      if (!tipMiniTitles.size) return;
      tipMiniTitles.forEach((v, owner) => {
        try {
          if (owner && owner.nodeType === 1 && v && !owner.hasAttribute("title")) owner.setAttribute("title", v);
        } catch (e) { }
      });
      tipMiniTitles.clear();
    }

    // 收得很窄的闸门：只认「游离的小提示表面」。官方 tooltip / 上下文洞察 bubble 明确排除。
    function tipMiniHostOk(el) {
      try {
        if (!el || el.nodeType !== 1 || !el.isConnected) return false;
        if (!cfg.on || !cfg.tipMini) return false;
        if (el.hasAttribute(ATTR_MARK) || el.hasAttribute("data-dshm-exit") || el.hasAttribute("data-dshm-ghost")) return false;
        if (el.hasAttribute(TIP_MINI_ATTR)) return false;
        if (el.id === "lc-hovertip-bubble") return false;
        if (/(^|\s)lc-hovertip(\s|$)/.test(String(el.className || ""))) return false;
        if ((el.getAttribute("role") || "").toLowerCase() === "tooltip") return false;
        if (!el.matches || !el.matches(TIP_MINI_SEL)) return false;
        const cs = getComputedStyle(el);
        if (cs.position !== "absolute" && cs.position !== "fixed") return false;
        if (parseFloat(cs.opacity || "1") < 0.05 || cs.visibility === "hidden") return false;
        if (!looksLikeSurface(el)) return false;
        const r = el.getBoundingClientRect();
        if (!r || r.width < 8 || r.height < 8) return false;
        if (r.width > 680 || r.height > 420) return false;
        if (el.getElementsByTagName("*").length > TIP_MINI_MAX_SUB) return false;
        if (!(el.textContent || "").trim()) return false;
        // 必须是「刚悬停才冒出来的」：常驻的装饰小标签（且指针不在这条祖先链上）不算提示。
        if (performance.now() - ptr.at > 2500) {
          const p = el.parentElement;
          if (!p || !p.matches || !p.matches(":hover")) return false;
        }
        return true;
      } catch (e) { return false; }
    }

    function tipMiniShow(el) {
      if (!tipMiniHostOk(el)) { tipMiniSkip++; return false; }
      try {
        // 同一 owner 的旧鬼影立刻收掉：否则上一次的残影与新提示交叉淡入 = 用户说的「重影」
        if (tipMiniGhost) { tipMiniKillGhost(); }
        const r = el.getBoundingClientRect();
        const info = { x: r.left, y: r.top, w: r.width, h: r.height, parent: el.parentElement, next: el.nextSibling, anim: null, owner: null };
        info.owner = tipMiniMuteTitle(el);
        el.setAttribute(TIP_MINI_ATTR, "");
        tipMiniInfo.set(el, info);
        tipMiniLive.add(el);
        tipMiniInN++;
        if (!reduceOn() && typeof el.animate === "function") {
          const base = baseTransformOf(el);
          const pre = base ? base.css + " " : "";
          try {
            info.anim = el.animate([
              { opacity: 0, transform: pre + "translate3d(0,4px,0)" },
              { opacity: 1, transform: pre + "translate3d(0,0,0)" }
            ], { duration: TIP_MINI_IN_MS, easing: TIP_MINI_EASE_IN });
          } catch (e) { }
        }
        return true;
      } catch (e) { return false; }
    }

    function tipMiniKillGhost() {
      const g = tipMiniGhost;
      tipMiniGhost = null;
      if (!g) return;
      try { g.getAnimations().forEach((a) => { try { a.cancel(); } catch (e) { } }); } catch (e) { }
      try { g.remove(); } catch (e) { }
    }

    function tipMiniHide(el) {
      const info = tipMiniInfo.get(el);
      if (!info) return false;
      tipMiniInfo.delete(el);
      tipMiniLive.delete(el);
      try { el.removeAttribute(TIP_MINI_ATTR); } catch (e) { }
      if (info.anim) { try { info.anim.cancel(); } catch (e) { } }
      tipMiniOutN++;
      // 写回被搬走的原生 title（指针已经离开 owner，浏览器不会当场再弹）。
      if (info.owner) {
        tipMiniUnwatchTitle(info.owner);
        const v = tipMiniTitles.get(info.owner);
        if (v) {
          try {
            if (info.owner.isConnected && !info.owner.hasAttribute("title")) info.owner.setAttribute("title", v);
          } catch (e) { }
          tipMiniTitles.delete(info.owner);
        }
      }
      // reduce-motion：直接消失，不留鬼影（与"整块媒体查询不发射"同一口径）。
      if (reduceOn()) return false;
      // 复用被删的原节点当鬼影（r67 同思路：省一次 deep clone；React 已把节点摘掉，改它安全）。
      // 插回**原父节点原位** ⇒ 位置/材质/CSS 上下文逐像素一致；父节点也没了（整块 teardown）
      // 就放弃动画，别把气泡钉在视口里。
      let g = el;
      try {
        if (info.parent && info.parent.isConnected) info.parent.insertBefore(g, info.next || null);
        else return false;
      } catch (e) {
        return false;
      }
      try {
        g.setAttribute("data-dshm-exit", "");
        g.setAttribute(TIP_MINI_ATTR, "");
        g.setAttribute("aria-hidden", "true");
        g.style.pointerEvents = "none";
        const base = baseTransformOf(g);
        const pre = base ? base.css + " " : "";
        let done = false;
        const kill = () => {
          if (done) return;
          done = true;
          if (tipMiniGhost === g) tipMiniGhost = null;
          try { g.getAnimations().forEach((a) => { try { a.cancel(); } catch (e) { } }); } catch (e) { }
          try { g.remove(); } catch (e) { }
        };
        const a = g.animate([
          { opacity: 1, transform: pre + "translate3d(0,0,0) scale(1)" },
          { opacity: 0, transform: pre + "translate3d(0,3px,0) scale(.97)" }
        ], { duration: TIP_MINI_OUT_MS, easing: TIP_MINI_EASE_OUT, fill: "forwards" });
        tipMiniGhost = g;
        try { a.finished.then(kill, kill); } catch (e) { }
        setTimeout(kill, TIP_MINI_OUT_MS + 400);
      } catch (e) {
        try { g.remove(); } catch (e2) { }
      }
      return true;
    }

    // 新增节点里发现候选：只对本节点 + 「body 级小 portal 壳」下探（流式时新增子树极多，
    // 逐个子树 querySelectorAll 会把观察器成本放大 —— 这里与 navSwap 的整批预扫同口径）。
    function tipMiniScan(nd) {
      if (!cfg.on || !cfg.tipMini || tipMiniLive.size > 3) return;
      if (!nd || nd.nodeType !== 1) return;
      try {
        if (tipMiniLive.has(nd)) return;
        let cand = (nd.matches && nd.matches(TIP_MINI_SEL)) ? nd : null;
        if (!cand && nd.parentElement === document.body && nd.childElementCount <= 6 && nd.querySelectorAll) {
          const l = nd.querySelectorAll(TIP_MINI_SEL);
          if (l.length === 1) cand = l[0];
        }
        if (!cand || tipMiniLive.has(cand)) return;
        tipMiniShow(cand);
      } catch (e) { }
    }

    // 提示被「连祖先一起」删掉时（composer 重渲染 / 切会话），removedNodes 的根不是它本人；
    // 每批 mutation 后扫一遍在管集合（通常 0–2 个）即可，命中即播退场。
    function tipMiniSweep() {
      if (!tipMiniLive.size) return;
      tipMiniLive.forEach((el) => {
        try { if (!el.isConnected) tipMiniHide(el); } catch (e) { }
      });
    }

    function tipMiniReset() {
      try {
        tipMiniLive.forEach((el) => {
          try { const i = tipMiniInfo.get(el); if (i && i.anim) i.anim.cancel(); } catch (e) { }
          try { el.removeAttribute(TIP_MINI_ATTR); } catch (e) { }
        });
      } catch (e) { }
      tipMiniLive.clear();
      tipMiniKillGhost();
      tipMiniRestoreTitles();
    }

    // 一个新增子树里可能有浮层（命令面板就是「外壳 + 内层 role=listbox」一起插进来的）
    // ── r108：侧栏轨道动画期间不做几何重活 ────────────────────────────────────
    //   宿主开合左右侧栏时用 `grid-template-columns` 过渡（.frame[data-animating]），
    //   每帧都在改布局 ⇒ 此时任何 getComputedStyle / getBoundingClientRect 都会强制一次
    //   同步布局。CPU 采样实测（右侧栏展开）：considerTree→consider→surfaceOf/isFloating
    //   114ms + mark 59ms 全落在 300ms 动画窗口里，直接和动画抢主线程。
    //   列内的新增节点是停靠面板内容，不是浮层；先记下来，等动画结束再统一 considerTree，
    //   语义不丢、只是把成本挪出动画窗口。
    //   判据：.probe/prof-rsb-toggle.mjs（surfaceOf/isFloating/mark 的 caller 链）。
    let animFrameEl = null;
    let deferredRoots = new Set();
    let deferredTimer = 0;
    function frameAnimating() {
      try {
        if (!animFrameEl || !animFrameEl.isConnected) animFrameEl = document.querySelector('[class*="frame"]');
        return !!(animFrameEl && (animFrameEl.hasAttribute("data-animating") || animFrameEl.hasAttribute("data-dragging")));
      } catch (e) { return false; }
    }
    // ── r113b：侧栏开合/拖拽期间的 :has() 静默窗口 ────────────────────────────────
    //   背景：轨道过渡逐帧改布局时，每一次样式失效都要把全文档的 :has() 规则重新匹配。
    //   实测（.probe/perf-trace-rsb.mjs，右栏展开 900ms）：UpdateLayoutTree 399–440ms。
    //   在同一窗口内临时卸下全部 :has() 规则：113–219ms（−60%），RunTask 709–915 → 565–765ms。
    //   规则只是从 CSSOM 里摘下来（删前存 cssText + 父规则表 + 下标），窗口结束原样插回；
    //   静止态像素对照：恢复后与原来平均差 0.05 灰阶、0.066% 像素 >8（= 精确还原）。
    //   ⚠ 窗口内画面与原来有细微差异（实测集中在左栏右边框，p99 16 灰阶）；只在
    //     开合/拖拽的几百毫秒里存在，这是「用一点材质细节换帧率」的取舍。
    //   ⚠ 只在同步窗口内改 CSSOM：期间别的插件若重建样式表，恢复按「父表 + 下标」尽力插回，
    //     失败的单条放弃（不会把整张表删掉）。
    let sqSaved = null;
    let sqTimer = 0;
    let sqRemovedN = 0;
    let sqRestoredN = 0;
    function sqQuietOn() {
      if (sqSaved || (!cfg.sidebarQuiet && !cfg.quietAll)) return;
      const saved = [];
      const walk = (rules, parent) => {
        for (let i = rules.length - 1; i >= 0; i--) {
          let r = null; try { r = rules[i]; } catch (e) { continue; }
          if (!r) continue;
          if (r.selectorText && r.selectorText.indexOf(":has(") >= 0) {
            saved.push({ p: parent, i: i, t: r.cssText });
            try { parent.deleteRule(i); } catch (e) { saved.pop(); }
            continue;
          }
          if (r.cssRules && r.cssRules.length) walk(r.cssRules, r);
        }
      };
      try {
        for (let si = 0; si < document.styleSheets.length; si++) {
          const sh = document.styleSheets[si];
          let rs = null; try { rs = sh.cssRules; } catch (e) { continue; }
          if (rs) walk(rs, sh);
        }
      } catch (e) { }
      sqRemovedN += saved.length;
      sqSaved = saved.length ? saved : null;
    }
    function sqQuietOff() {
      const saved = sqSaved;
      sqSaved = null;
      if (!saved) return;
      for (let i = saved.length - 1; i >= 0; i--) {
        const s = saved[i];
        try { s.p.insertRule(s.t, Math.min(s.i, s.p.cssRules.length)); sqRestoredN++; } catch (e) { }
      }
    }
    function sqArm(ms, force) {
      if (!cfg.on) return;
      if (!force && !cfg.sidebarQuiet) return;
      sqQuietOn();
      try { if (sqTimer) clearTimeout(sqTimer); } catch (e) { }
      try { sqTimer = setTimeout(() => { sqTimer = 0; sqQuietOff(); }, ms || 900); } catch (e) { }
    }
    // 拖拽手柄：按下即进入窗口，移动续期，松手后留一小段收尾。
    function onSqPointer(e) {
      if (!cfg.on || !cfg.sidebarQuiet) return;
      try {
        if (e.type === "pointerdown") {
          const h = e.target && e.target.closest ? e.target.closest('[class*="handle"]') : null;
          if (h && h.closest('[class*="frame"]')) sqArm(2500);
        } else if (e.type === "pointermove") {
          if (sqSaved && (e.buttons & 1)) sqArm(400);
        } else if (sqSaved) {
          sqArm(260);
        }
      } catch (err) { }
    }
    // r113f：交互期静默（cfg.quietAll）。和侧栏窗口共用 sqArm/sqQuietOff：活动期间不断续期，
    //   停手 1.4s 后一次性恢复。只挂 wheel / keydown：pointerdown 曾让用户报过开合异常，不再碰。
    function onQuietAll() {
      if (!cfg.on || !cfg.quietAll) return;
      sqArm(1400, true);
    }
    function flushDeferredRoots() {
      deferredTimer = 0;
      if (!deferredRoots.size) return;
      // 期间用户关掉了动效：延后队列直接作废，别在 off 之后又打标/播动画。
      if (!cfg.on) { deferredRoots.clear(); return; }
      // 动画还没结束时继续等：data-animating 最长 600ms（transitionend 兜底定时器）。
      if (frameAnimating()) { try { deferredTimer = setTimeout(flushDeferredRoots, 120); } catch (e) { } return; }
      const list = [...deferredRoots]; deferredRoots = new Set();
      obs.flush += list.length;
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        if (!n || !n.isConnected) continue;
        // 祖先也在表里 ⇒ 这次扫祖先就够了，别重复下探。
        let covered = false;
        for (let k = 0; k < list.length; k++) { if (k !== i && list[k] && list[k].contains && list[k].contains(n)) { covered = true; break; } }
        if (covered) continue;
        try { considerTree(n, true); } catch (e) { }
      }
    }
    function deferConsiderRoot(n) {
      obs.defer++;
      if (deferredRoots.size < 512) deferredRoots.add(n);
      if (!deferredTimer) { try { deferredTimer = setTimeout(flushDeferredRoots, 420); } catch (e) { } }
    }
    function considerTree(n, fromFlush) {
      if (!n || n.nodeType !== 1) return;
      // r108：侧栏轨道动画中，列内新增节点延后处理（见上）。flush 自己带 true 绕开。
      if (!fromFlush && frameAnimating()) { deferConsiderRoot(n); return; }
      // r76：同上 —— 预览小窗常驻元素及其子树直接跳过。
      try { if (n.hasAttribute && (n.hasAttribute(NAV_PREVIEW_ATTR) || (n.closest && n.closest("[" + NAV_PREVIEW_ATTR + "]"))) ) return; } catch (e) { }
      // 远距 dialog 只记 rect（入场是纯 CSS，不管；卸载时给消失动效用）
      try {
        if (n.matches && isDialogEl(n)) trackFar(n);
        else if (n.querySelectorAll) {
          const dl = n.querySelectorAll(DIALOG_SEL);
          for (let i = 0; i < dl.length && i < 4; i++) trackFar(dl[i]);
        }
      } catch (e) { }
      if (n.matches && n.matches(NEAR_SEL)) consider(n, true);
      else if (shapePopup(n) && isTarget(n, true)) mark(n, KIND_MENU, 0, true);  // 形状路径：节点自己就是浮层
      else if (n.parentElement === document.body) {
        // portal 根节点：浮层常常是它的**直接子元素**（`QsffPG_root > ul.QsffPG_menu`）
        for (let i = 0; i < n.children.length; i++) {
          const c = n.children[i];
          if (!c.matches || c.matches(NEAR_SEL)) continue;
          if (shapePopup(c) && isTarget(c, true)) mark(c, KIND_MENU, 0, true);
        }
      }
      if (!n.firstElementChild || !n.querySelectorAll) return;
      const list = n.querySelectorAll(NEAR_SEL);
      for (let i = 0; i < list.length; i++) consider(list[i], true);
    }

    function scan() {
      if (!cfg.on || !document.body) return;
      const list = document.querySelectorAll(NEAR_SEL);
      for (let i = 0; i < list.length; i++) consider(list[i], false);   // scan 保持同步（取证口径依赖它）
      // r115：输入框不属于浮层族，单独上同一杯玻璃（内部有「没变就早退」）。
      try { composerPaint(); } catch (e) { }
      // r123：navbar 预览窗是常驻单实例，只有 style 变化 ⇒ 每次扫描顺手确认观察器还在。
      try { vllnWatch(); } catch (e) { }
    }

    // 卸载批里收「待播消失」的面板：直接被删的打标浮层 / dialog，或小祖先里顺带
    // 被删的（>30 节点的大祖先整体卸载 = 切会话级 teardown，一律跳过不播）。
    function collectExit(n, out, ctx) {
      if (!n || n.nodeType !== 1) return;
      try { if (n.hasAttribute && (n.hasAttribute("data-dshm-exit") || n.hasAttribute("data-dshm-ghost"))) return; } catch (e) { }
      try {
        const has = (e) => { for (let i = 0; i < out.length; i++) if (out[i][0] === e) return true; return false; };
        if (n.hasAttribute && n.hasAttribute(ATTR_MARK)) {
          const info = exitInfo.get(n);
          if (info && !has(n) && (info.tip ? cfg.tips : cfg.glass)) out.push([n, info, ctx]);
          return;
        }
        if (n.getAttribute && isDialogEl(n)) {
          // 灯箱由 ④e 接管（自己播反向 FLIP + 重放宿主 click），不能再叠一层 far 退场。
          if (n.hasAttribute && n.hasAttribute("data-dshm-zoom")) return;
          const fi = farInfo.get(n);
          if (fi && !has(n)) out.push([n, fi, ctx]);
          return;
        }
        // r67：整层卸载的「远距遮罩层」—— `[role=presentation]` 且里面包着 role=dialog。
        //   宿主把遮罩与面板一起卸载（设置窗 / PUA / 提示词增强），旧逻辑按「祖先 >30 节点」
        //   当 teardown 跳过 ⇒ 关闭硬切（用户报的「关闭没有动效」）。这里收下它，退场拆件播。
        if (cfg.far && n.getAttribute && n.getAttribute("role") === "presentation") {
          const dlg = n.querySelector ? n.querySelector(DIALOG_SEL + ':not([data-dshm-zoom])') : null;
          if (dlg && !has(n)) {
            const fi = farInfo.get(dlg);
            // ⚠ 节点已卸载，量不到 rect ⇒ 只能靠入场时 trackFar 定格的几何；
            //   两者都没有时给哨兵值（overlay 自己 fixed 铺满视口，插回 body 即可）。
            out.push([n, {
              x: fi ? fi.x : 0, y: fi ? fi.y : 0, w: fi ? fi.w : 1, h: fi ? fi.h : 1,
              far: true, farOverlay: true, tip: false, slide: false, nomorph: true
            }, ctx]);
            return;
          }
        }
        if (!n.querySelectorAll) return;
        const size = n.getElementsByTagName ? n.getElementsByTagName("*").length : 0;
        if (size > 30) return;
        const l = n.querySelectorAll("[" + ATTR_MARK + "]");
        for (let i = 0; i < l.length; i++) {
          const info = exitInfo.get(l[i]);
          if (info && !has(l[i]) && (info.tip ? cfg.tips : cfg.glass)) out.push([l[i], info, ctx]);
        }
        const dl = n.querySelectorAll(DIALOG_SEL);
        for (let i = 0; i < dl.length; i++) { const fi = farInfo.get(dl[i]); if (fi && !has(dl[i])) out.push([dl[i], fi, ctx]); }
      } catch (e) { }
    }

    // 摘掉一棵子树里所有被打过标的浮层（含它们各自的阴影代理）
    function releaseTree(n) {
      if (!n || n.nodeType !== 1) return;
      if (n.hasAttribute && n.hasAttribute(ATTR_MARK)) {
        try { unmark(n); } catch (e) { }
      }
      if (n.querySelectorAll) {
        const l = n.querySelectorAll("[" + ATTR_MARK + "]");
        for (let i = 0; i < l.length; i++) { try { unmark(l[i]); } catch (e) { } }
      }
      // ⚠ 代理是面板的**兄弟**节点：面板被 React 卸载时它不会跟着走 ⇒ 必须显式收掉。
      //   子树被整体移除时，代理可能正好在子树**外**（紧挨面板前面），所以要顺着
      //   shadeInfo 里记过的那批面板一起收 —— 这里直接用 `[data-dshm-shade]` 全页兜底代价太大，
      //   改为：被移除子树里的面板在 unmark() 里已经把自己的代理收掉了。
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ④e 图片放大动效（r30）：原图预览（ImageLightbox）的开/关 FLIP
    //     用户要求：「点击输入框内图片时放大带动画，符合 dsh-motion 整体设计」。
    //     覆盖范围：**输入框草稿图** 与 **对话内消息图** —— 宿主里两者共用同一个
    //     ImageLightbox（portal 到 body 的 `[role=dialog][aria-modal=true]`），
    //     所以只做一个模块，两个入口自动都生效。
    //
    //     为什么用 WAAPI 而不是 CSS keyframes：
    //       · 起点是「被点的那张缩略图的实时矩形」—— 每次都不一样，CSS 算不出来
    //         ⇒ 必须 FLIP（First-Last-Invert-Play），用 animate() 写起点 transform。
    //       · 宿主组件没暴露生命周期钩子，检测「灯箱挂上来了」只能靠 MutationObserver
    //         （mount() 里已有，顺手复用，不新开观察器）。
    //       · 关闭也不能等 DOM 卸载：捕获阶段拦 close 按钮 / Escape，播完退场再放行，
    //         用 zoomBypass 标记防重入。
    //
    //     参数沿用既有规范（AGENTS.md §1）：280ms + cubic-bezier(.32,.72,0,1)
    //       = 远距弹窗进场同规格；遮罩淡化 224ms（0.8×）；退场 218ms（0.78×）。
    //       只动 transform/opacity（合成器层），无 layout/paint。
    //       reduce-motion 时整段跳过（与其它族一致）。
    // ──────────────────────────────────────────────────────────────────────────
    const ZOOM_ATTR = "data-dshm-zoom";
    const ZOOM_MS = 280;
    const ZOOM_EASE = "cubic-bezier(.32,.72,0,1)";
    let zoomSrc = null;              // 最近一次点击图片的视口矩形（FLIP 起点，仅短时有效）
    let zoomSrcFor = null;           // r32：**本次灯箱**的 FLIP 起点（打开时锁定，退场不再看「8 秒内」）
                                     //   用户 2026-10-22：「关闭也应该有收回动画」——旧逻辑退场只认
                                     //   8s 内点过的图，看图超过 8 秒再关就退化成原地淡出 ⇒ 补锁。
    let zoomDlg = null;              // 当前已接管的灯箱元素
    let zoomAnim = null;             // 正在播的 WAAPI 动画句柄（重入时先 cancel）
    let zoomExitTimer = null;        // 退场兜底定时器
    let zoomExiting = false;         // 退场进行中（防连点重复触发）
    let zoomBypass = false;          // 退场后重放 click 时的一次性放行标志
    let zoomOpens = 0, zoomExits = 0;

    // 记下「用户想放大的那张图」的矩形。只认会话内容区 / 输入框里的缩略图。
    function pickZoomSrc(target) {
      if (!cfg.on) return;
      try {
        let img = null;
        if (target && target.closest) {
          img = target.closest("img");
          if (!img) {
            const btn = target.closest("button, [role=button]");
            if (btn) img = btn.querySelector("img");
          }
        }
        if (!img || img.closest("[" + ZOOM_ATTR + "]")) return;
        // 作用域白名单：会话消息区 / composer（输入框草稿图所在）。其它图片（头像、
        // 壁纸、插件页插图）点开后不该有「从原位置长出」的观感。
        const host = img.closest('[data-slot^="conversation"], [class*="_conversation"], [class*="_centerCol"], [data-composer-card]');
        if (!host) return;
        const r = img.getBoundingClientRect();
        if (r.width < 16 || r.height < 16) return;
        zoomSrc = { x: r.left, y: r.top, w: r.width, h: r.height, at: performance.now() };
      } catch (e) { }
    }

    // 灯箱判定：宿主用 CSS-module 哈希类名（_backdrop_19zw2_2 等），不能写死后缀，
    // 用前缀匹配；结构判据 = 有 stage / image 子元素（避免误吞别的 aria-modal 对话框）。
    function isZoomDialog(el) {
      try {
        return !!el && el.nodeType === 1 && el.matches
          && el.matches('[role="dialog"][aria-modal="true"]')
          && !!(el.querySelector && el.querySelector('[class*="_stage_"], [class*="_image_"]'));
      } catch (e) { return false; }
    }

    function zoomImgOf(dlg) {
      try { return dlg.querySelector('[class*="_image_"]') || dlg.querySelector("img"); } catch (e) { return null; }
    }

    function zoomMaskOf(dlg) {
      try { return dlg.querySelector('[class*="_mask_"]'); } catch (e) { return null; }
    }

    // 入场：从缩略图矩形 FLIP 到终框；没有源矩形时退化为「轻微放大 + 淡入」。
    function zoomPlayOpen(dlg) {
      if (!cfg.on || reduceOn()) { try { dlg.setAttribute(ZOOM_ATTR, ""); } catch (e) { } return; }
      const img = zoomImgOf(dlg);
      if (!img) { try { dlg.setAttribute(ZOOM_ATTR, ""); } catch (e) { } return; }
      let kf;
      const r = img.getBoundingClientRect();
      const src = (zoomSrc && performance.now() - zoomSrc.at < 1200) ? zoomSrc : null;
      // r32：锁存本次灯箱的 FLIP 起点 —— 退场时不管看了多久都回缩到这张缩略图。
      zoomSrcFor = (src && r.width > 24 && r.height > 24) ? src : null;
      if (src && r.width > 24 && r.height > 24) {
        const dx = src.x - r.left;
        const dy = src.y - r.top;
        // 起点缩放 = 缩略图 / 终框。上限 1.24：从极小缩略图拉大会糊成一片，且原图
        // 还没解码完时更明显；超过就按 1.24 起（观感仍是从原位置长出）。
        let sx = src.w / r.width, sy = src.h / r.height;
        if (sx > 1.24) sx = 1.24;
        if (sy > 1.24) sy = 1.24;
        if (sx < 0.05) sx = 0.05;
        if (sy < 0.05) sy = 0.05;
        try { img.style.transformOrigin = "0 0"; } catch (e) { }
        kf = [
          { transform: "translate3d(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px,0) scale(" + sx.toFixed(4) + "," + sy.toFixed(4) + ")", opacity: 0.9 },
          { transform: "translate3d(0px,0px,0) scale(1,1)", opacity: 1 }
        ];
      } else {
        try { img.style.transformOrigin = "50% 50%"; } catch (e) { }
        kf = [{ transform: "scale(.92)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }];
      }
      try { if (zoomAnim) zoomAnim.cancel(); } catch (e) { }
      try {
        zoomAnim = img.animate(kf, { duration: ZOOM_MS, easing: ZOOM_EASE, fill: "backwards" });
      } catch (e) { zoomAnim = null; }
      const mask = zoomMaskOf(dlg);
      if (mask) {
        try { mask.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.round(ZOOM_MS * 0.8), easing: ZOOM_EASE, fill: "forwards" }); } catch (e) { }
      }
      zoomOpens++;
      try { dlg.setAttribute(ZOOM_ATTR, ""); } catch (e) { }
    }

    // 退场：反向回缩到缩略图矩形（或淡出+缩小），播完再真的执行关闭动作。
    //  ⚠ `fill:"forwards"` 必须留着：动画结束后元素要保持「缩回源位置」的姿态，
    //    直到 click 重放真正卸载它；否则最后一帧会跳回全尺寸。
    function zoomPlayClose(dlg, done) {
      if (zoomExiting) return;
      zoomExiting = true;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (zoomExitTimer) { try { clearTimeout(zoomExitTimer); } catch (e) { } zoomExitTimer = null; }
        zoomExits++;
        zoomExiting = false;
        try { done(); } catch (e) { }
      };
      const img = zoomImgOf(dlg);
      if (!img || reduceOn()) { finish(); return; }
      // r32：优先用「打开时锁存的 FLIP 起点」；旧逻辑只在点击后 8s 内有效，看图超过
      // 8 秒再关就退化成原地淡出（用户反馈「关闭没有收回动画」的主因）。
      const src = zoomSrcFor || ((zoomSrc && performance.now() - zoomSrc.at < 8000) ? zoomSrc : null);
      let kf;
      const r = img.getBoundingClientRect();
      if (src && r.width > 24 && r.height > 24) {
        const dx = src.x - r.left, dy = src.y - r.top;
        let sx = src.w / r.width, sy = src.h / r.height;
        if (sx > 1.24) sx = 1.24;
        if (sy > 1.24) sy = 1.24;
        try { img.style.transformOrigin = "0 0"; } catch (e) { }
        kf = [
          { transform: "translate3d(0px,0px,0) scale(1,1)", opacity: 1 },
          { transform: "translate3d(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px,0) scale(" + sx.toFixed(4) + "," + sy.toFixed(4) + ")", opacity: 0.55 }
        ];
      } else {
        try { img.style.transformOrigin = "50% 50%"; } catch (e) { }
        // 没有源矩形（键盘打开 / 源图太小 / 从别的入口打开）时也要有明确的「收回」观感：
        // r30 这里只缩到 .94 再淡出，肉眼几乎等于直接消失 —— 用户说「关闭也该有收回动画」
        // 的另一半原因。改成先缩到 .78 再淡出。
        kf = [
          { transform: "scale(1)", opacity: 1, offset: 0 },
          { transform: "scale(.78)", opacity: 0, offset: 1 }
        ];
      }
      const mask = zoomMaskOf(dlg);
      if (mask) {
        try { mask.animate([{ opacity: 1 }, { opacity: 0 }], { duration: Math.round(ZOOM_MS * 0.78), easing: "ease-in", fill: "forwards" }); } catch (e) { }
      }
      try {
        if (zoomAnim) zoomAnim.cancel();
        zoomAnim = img.animate(kf, { duration: Math.round(ZOOM_MS * 0.78), easing: ZOOM_EASE, fill: "forwards" });
        zoomAnim.finished.then(finish, finish);   // cancel 时 finished reject，两边都收
      } catch (e) { finish(); return; }
      // 兜底：标签页切后台时 WAAPI finished 可能延后，别把关闭按钮点死
      zoomExitTimer = setTimeout(finish, Math.round(ZOOM_MS) + 140);
    }

    function zoomRealClose(dlg, trigger) {
      zoomBypass = true;
      try { if (trigger) trigger.click(); } catch (e) { }
      zoomDlg = null;
      zoomSrcFor = null;
      try { if (dlg) dlg.removeAttribute(ZOOM_ATTR); } catch (e) { }
    }

    // 捕获阶段监听：早于 React 根容器的冒泡处理，能拦下「关闭」改成「先播退场」。
    function onZoomClick(e) {
      if (zoomBypass) { zoomBypass = false; return; }
      if (!cfg.on) return;
      const dlg = zoomDlg;
      if (!dlg || !document.contains(dlg)) return;
      const t = e.target;
      if (!t || t.nodeType !== 1) return;
      let btn = null;
      try { btn = t.closest('[class*="_close_"]'); } catch (err) { }
      if (!btn || !dlg.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      // ⚠ 必须 stopImmediatePropagation：宿主把 Escape / close 的监听挂在**同一节点**
      //   （window keydown / document click）上，stopPropagation 挡不住同节点后续监听
      //   ⇒ 会绕过我们的退场、立刻卸载灯箱（r30 首轮实测 C1 失败就是这个）。
      e.stopImmediatePropagation();
      zoomPlayClose(dlg, () => zoomRealClose(dlg, btn));
    }

    function onZoomKey(e) {
      if (zoomBypass) { zoomBypass = false; return; }
      if (!cfg.on || e.key !== "Escape") return;
      const dlg = zoomDlg;
      if (!dlg || !document.contains(dlg)) return;
      let btn = null;
      try { btn = dlg.querySelector('[class*="_close_"]'); } catch (err) { }
      if (!btn) return;            // 没找到关闭按钮就不接管，交给宿主原生逻辑
      e.preventDefault();
      e.stopPropagation();
      // ⚠ 必须 stopImmediatePropagation：宿主把 Escape / close 的监听挂在**同一节点**
      //   （window keydown / document click）上，stopPropagation 挡不住同节点后续监听
      //   ⇒ 会绕过我们的退场、立刻卸载灯箱（r30 首轮实测 C1 失败就是这个）。
      e.stopImmediatePropagation();
      zoomPlayClose(dlg, () => zoomRealClose(dlg, btn));
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ④f 通用微动效（r32）：设置弹窗页签切换 / 右侧栏面板展开·收起（P1）
    //     用户 2026-10-22 m01292：「动效 p1 也要做」= 上一轮审计列出的 P1：
    //       · 设置弹窗 nav 切换 ⇒ `.VOzbGW_options` 内容原地替换（kid 恒 1），宿主零动画；
    //       · 右侧栏 P3OORG_panel 展开/收起 ⇒ 容器宽度直接跳变（panel 无 width/transform 过渡）；
    //       · composer 附件缩略图 hover ⇒ 只有 cursor 反馈（纯 CSS，走 buildCss 那条）。
    //     规范：交互反馈档 = 180~220ms + cubic-bezier(.2,.8,.2,1)（不是 438ms 弹簧档）——
    //     页签切换/侧栏开合是「操作反馈」不是「浮层入场」，用长弹簧会显得拖沓。
    //     只动 transform/opacity/width；reduce-motion 时全部跳过。
    //     ⚠ 选择器不写死 CSS-module 哈希：设置窗用 role+data-shortcut-modal 锚定，
    //       右侧栏用 tabCell 反查 panel，都能扛版本升级。
    // ──────────────────────────────────────────────────────────────────────────
    const UI_EASE = "cubic-bezier(.2,.8,.2,1)";
    const UI_TAB_MS = 190;
    const UI_PANEL_MS = 200;
    const UI_RSB_NATIVE_ONLY = true; // r100：右侧栏开合交还宿主，不再由 dsh-motion 接管。
    const UI_CONTENT_MS = 180;
    let uiTabs = 0, uiPanels = 0;
    let uiPanelAnim = null;
    let uiCenterAnim = null;
    // r38：右栏开合的「代」与待办意图。用户快速二次点击时，旧动画的 finish 会 replay 第二次点击，
    // 导致「收起 → 凸现 → 再收起」（2026-10-22 用户复现）。用代际作废旧回调 + 同向忽略 / 反向排队。
    let uiRsbGen = 0;
    let uiRsbIntent = null;   // true=正在展开, false=正在收起
    let uiRsbPending = null;  // { open, tg } 动画结束后要做的反向操作

    // r40：右栏开合的事件流水（用户单次点击仍「收起后又凸现」⇒ 需要真机证据）。
    // 控制台 `window.__dshMotion.dbgRsb()` 直接读；环形 120 条，超了丢最旧。
    let uiRsbLog = [];
    let uiRsbLastReplayAt = 0;
    let uiRsbClosedAt = 0;    // r44：最近一次收起动画 finish 的时刻（区分「宿主瞬态回开」与「真的展开」）
    let uiRsbCoverOn = false; // r44：视觉盖是否生效（html 级属性 + 行内双保险）
    let uiRsbHoldOn = false;  // r70：展开等待期的 html 级 hold（visibility:hidden，见 setRsbHold）
    function radius4(el, fallback) {
  try {
    const cs = getComputedStyle(el);
    const v = (k) => { const n = parseFloat(cs[k]); return (isFinite(n) && n > 0) ? n : (fallback || 0); };
    return [v("borderTopLeftRadius"), v("borderTopRightRadius"), v("borderBottomRightRadius"), v("borderBottomLeftRadius")];
  } catch (e) { return [fallback || 0, fallback || 0, fallback || 0, fallback || 0]; }
}
function radius4Str(a) { return a.map((n) => (Math.round(n * 10) / 10) + "px").join(" "); }
function rsbLog(ev, extra) {
      try {
        const row = { t: Math.round(performance.now()), ev };
        if (extra) for (const k in extra) row[k] = extra[k];
        try {
          const c = document.querySelector('[class*="rightbarCol"]');
          const pnl = document.querySelector('[data-sidebar-right-panel]');
          row.col = c ? Math.round(c.getBoundingClientRect().width) : null;
          row.open = pnl ? pnl.hasAttribute('data-sidebar-right-open') : null;
        } catch (e) { }
        uiRsbLog.push(row);
        if (uiRsbLog.length > 120) uiRsbLog.shift();
      } catch (e) { }
    }
    let rsbBypass = false;
    // r46：真机取证 —— 收起完成后 1.6s 内，记录中心列/面板的尺寸与属性变化。
    // 目的：区分「宿主把面板重新画出来（尺寸/属性变化）」与「纯合成层闪烁（DOM 无变化）」。
    function watchAfterClose() {
      const o = rsbColOf();
      const col = o && o.col ? o.col : null;
      const panel = (o && o.panel) || document.querySelector('[data-sidebar-right-panel]');
      if (!col && !panel) return;
      const t0 = performance.now();
      const rec = [];
      const tag = (n) => (n === col ? "col" : n === panel ? "panel" : "other");
      let ro = null, mo = null;
      try {
        ro = new ResizeObserver((ents) => {
          for (const e of ents) rec.push({ t: Math.round(performance.now() - t0), ev: "resize", who: tag(e.target), w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) });
        });
        if (col) ro.observe(col);
        if (panel) ro.observe(panel);
      } catch (e) { }
      try {
        mo = new MutationObserver((ms) => {
          for (const mu of ms) rec.push({ t: Math.round(performance.now() - t0), ev: "mut", who: tag(mu.target), attr: mu.attributeName });
        });
        const opt = { attributes: true, attributeFilter: ["style", "class"] };
        if (col) mo.observe(col, opt);
        if (panel) mo.observe(panel, { attributes: true, attributeFilter: ["style", "class", "data-sidebar-right-open", "hidden"] });
      } catch (e) { }
      setTimeout(() => {
        try { ro && ro.disconnect(); } catch (e) { }
        try { mo && mo.disconnect(); } catch (e) { }
        try {
          const o2 = rsbColOf();
          const curW = o2 && o2.col ? Math.round(o2.col.getBoundingClientRect().width) : -1;
          const coverNow = document.documentElement.hasAttribute("data-dshm-rsb-cover");
          console.info("[dsh-motion] rsb-post-close " + JSON.stringify({ colW: curW, cover: coverNow, n: rec.length, rec: rec.slice(0, 60) }));
        } catch (e) { }
      }, 1600);
    }

    function findSettingsDialog() {
      try {
        return document.querySelector('[role="dialog"][aria-modal="true"][data-shortcut-modal="settings"]')
          || document.querySelector('[data-shortcut-modal="settings"]');
      } catch (e) { return null; }
    }

    // 设置弹窗：点 nav cell 之后宿主同步换掉 options 内容，下一帧给 options 播入场。
    function playPaneIn() {
      if (!cfg.on || reduceOn()) return false;
      const dlg = findSettingsDialog();
      if (!dlg) return false;
      let opts = null;
      try { opts = dlg.querySelector('[class*="_options"]'); } catch (e) { }
      if (!opts) return false;
      try {
        opts.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0px)" }],
          { duration: UI_TAB_MS, easing: UI_EASE, fill: "backwards" });
      } catch (e) { return false; }
      uiTabs++;
      return true;
    }

    function isSettingsTabClick(target) {
      try {
        if (!target || target.nodeType !== 1 || !target.closest) return false;
        const cell = target.closest('button[class*="_navCell"]');
        if (!cell) return false;
        const dlg = findSettingsDialog();
        return !!(dlg && dlg.contains(cell));
      } catch (e) { return false; }
    }

    // 右侧栏容器：真正决定布局的是 `rightbarCol`（宽 0 = 收起 / 420 = 展开），
    // 里面的 `P3OORG_panel` 恒为 420 宽、被父列裁剪。用 `_tabCell_` 反查 panel 再上溯到列，
    // 不写死哈希前缀；几何校验（右半屏、高 >300）避免误认左栏/其它面板。
    // ⚠ 别拿 `_panel` 当归一化目标：`closest('[class*="_panel"]')` 会先命中 `_panelBody`，
    //   动画到它身上 = 内容被压扁、外层列宽不动（r32 第一版实拍：面板宽度恒 420、中心列
    //   在动画结束后才跳变）。必须动画 `rightbarCol`。
    function rsbColOf() {
      try {
        const vw = (window.innerWidth || 1500);
        // ① 展开态：从 tab 内容反查（`_tabCell_` 一定在）
        const cells = document.querySelectorAll('[class*="_tabCell_"]');
        for (let i = 0; i < cells.length; i++) {
          const p = cells[i].closest('[class*="_panel"]');
          if (!p) continue;
          const col = p.closest('[class*="rightbarCol"]');
          if (!col) continue;
          const r = col.getBoundingClientRect();
          if (r.height > 300 && r.left > vw * 0.4) return { col: col, panel: p };
        }
        // ② 收起态：宿主可能按需挂载右侧栏内容（`_tabCell_` 不在 DOM）⇒ 直接按容器类名找，
        //    几何筛「贴右半屏、高 >300」，避免误认左栏/其它 column。
        const cols = document.querySelectorAll('[class*="rightbarCol"]');
        for (let i = 0; i < cols.length; i++) {
          const col = cols[i];
          const r = col.getBoundingClientRect();
          if (!(r.height > 300) || r.left < vw * 0.4) continue;
          return { col: col, panel: col.querySelector('[class*="_panel"]') || col };
        }
        return null;
      } catch (e) { return null; }
    }

    // 材质根：glass-patch 的「收起态抹底」规则打在 [data-sidebar-right-panel] 上（= P3OORG_panel），
    // 不是 _panelBody ⇒ 动画期间要在这个元素上挂豁免属性，否则展开的 220ms 是透明面板。
    function uiRsbRoot(o) {
      try {
        if (!o) return null;
        if (o.col && o.col.querySelector) {
          const r = o.col.querySelector('[data-sidebar-right-panel]');
          if (r) return r;
        }
        if (o.panel && o.panel.closest) {
          const r = o.panel.closest('[data-sidebar-right-panel]');
          if (r) return r;
        }
        return o.panel || o.col || null;
      } catch (e) { return o && (o.panel || o.col) || null; }
    }

    // 目标宽度 = 内部 panel 的固有宽度（收起时宿主把列宽设 0，但 panel 仍 420）。
    function rsbTargetWidth(o) {
      // 只认「右侧栏展开宽」区间；收起态容器里量到的 DOM 宽可能是别的残值（实测 675），不能用。
      try {
        const r = o.panel.getBoundingClientRect();
        if (r.width >= 380 && r.width <= 460) return Math.round(r.width);
      } catch (e) { }
      return 420;
    }

    // 中心列：与右栏同处一个 flex 行，宿主收/展时会同步改它的宽度（1220 ↔ 800）。
    // r34：用户报「收起来异常」—— 之前只动画右栏列宽，中心列停着不动 220ms 再跳变，
    // 视觉上就是右侧先空出一块、然后整页突然变宽。r34 起两边同一条曲线一起走。
    function rsbCenterOf() {
      try {
        const vw = (window.innerWidth || 1500);
        const cols = document.querySelectorAll('[class*="centerCol"]');
        for (let i = 0; i < cols.length; i++) {
          const r = cols[i].getBoundingClientRect();
          if (r.height > 300 && r.width > 300 && r.left < vw * 0.6) return cols[i];
        }
        return null;
      } catch (e) { return null; }
    }

    // ── 右侧栏开合（r36 重设计；用户 m03206「侧栏动画还有很大的问题，需要完全重新设计」）
    // 旧 r34 实现逐帧实测（.probe/recon-r38-rsb.mjs）的两个根因：
    //   开：拦住 click 先播「空列展开」，宿主此时还没展开 ⇒ 前 200ms 右栏是空列（entries=0），
    //       播完重放 click 内容才整块挂载（t≈340ms 才看到内容）= 两段式；
    //   关：播完才把 click 交给宿主，内容先停住、边界后一步走完。
    // 新做法（一段连续运动，会话右边界 ≡ 侧栏左边界，同帧同曲线）：
    //   · 实测布局：右栏是**右缘固定**的列（展开时 x=1080 宽 420），中心列宽度从它自己的
    //     左缘 280 起算 ⇒ 两条可视边界其实是同一条线 = 280 + centerWidth。
    //   · 开 = 宿主先行 + 侧栏从右缘滑入：宿主 click 后立刻用行内 width 冻住中心列（旧宽），
    //     同时给右栏 `translateX(w)`（此时它还在视口外，不可见）；next frame 起两段同曲线
    //     动画：center width cw→cw-w、col transform translateX(w)→0。
    //     两段位移按同一缓动推进 ⇒ 侧栏左缘 1500-420p 与中心列右缘 1500-420p 逐帧重合，
    //     不会出现空列/错位；内容在宿主 commit 时就已挂载（不是动画结束才出现）。
    //   · 关 = 动画先行：center cw→cw+w、col translateX(0)→w；播完再重放宿主 click
    //     （那时侧栏已在视口外，列宽 420→0 不可见，无跳变）。
    //   · 规范（design-motion-principles）：默认不动 layout 属性，但「推送式布局」要移动边界
    //     只能用中心列宽度驱动；只此一条、只 200ms、动画期挂 contain: layout paint 限制重排
    //     范围、结束立刻还原。内容不加 scale / 不额外淡入（它是随边界滑入的，再加会重复）。
    //   · reduce-motion 直接跳过（交还宿主），不进动画路径。
    function uiRsbFreezeCenter(center, cw) {
      try {
        center.style.width = cw + "px";
        center.style.overflow = "hidden";
        center.style.contain = "layout paint";
      } catch (e) { }
    }

    function uiRsbCleanup(center, col) {
      try {
        if (center) { center.style.width = ""; center.style.overflow = ""; center.style.contain = ""; }
      } catch (e) { }
      try {
        // r68：clipPath 是展开前的「整列裁掉」隐藏手段（r70 起改用 html 级 hold，这里保留清理
        // 以防上一代残留），收尾必须一起清，否则列会一直保持 0 宽可见区。
        if (col) { col.style.transform = ""; col.style.willChange = ""; col.style.clipPath = ""; }
      } catch (e) { }
      clearRsbHold();
      try {
        const root = document.querySelector('[data-sidebar-right-panel]');
        if (root) root.removeAttribute("data-dshm-rsb-anim");
      } catch (e) { }
    }

    // r44：视觉盖从「行内 visibility」升级为「html 级属性 + 样式表 !important + 行内」三保险。
    // 真机 r43 仍能看到闪回：宿主在 React 重渲染时会整体改写面板的 style（实测写成
    // `width:420px; --dsh-sidebar-width:420px;`），行内 visibility 可能被覆盖/丢失，且面板若被
    // React 重挂则行内值不跟着新节点走；html 属性不归 React 管，任何时刻的新面板节点都会被压住。
    function setRsbCover() {
      uiRsbCoverOn = true;
      try { document.documentElement.setAttribute("data-dshm-rsb-cover", ""); } catch (e) { }
      try { const c = rsbColOf(); if (c && c.col) c.col.style.visibility = "hidden"; } catch (e) { }
      try { const r = document.querySelector('[data-sidebar-right-panel]'); if (r) r.style.visibility = "hidden"; } catch (e) { }
      rsbLog("cover-set");
    }
    function clearRsbCover(why) {
      if (!uiRsbCoverOn) return;
      uiRsbCoverOn = false;
      rsbLog("cover-clear", { why: why || "" });
      try { document.documentElement.removeAttribute("data-dshm-rsb-cover"); } catch (e) { }
      try { const c = rsbColOf(); if (c && c.col) c.col.style.visibility = ""; } catch (e) { }
      try { const r = document.querySelector('[data-sidebar-right-panel]'); if (r) r.style.visibility = ""; } catch (e) { }
    }

    // r70：展开前的「藏」—— html 级 hold 属性 + `visibility:hidden`（见 buildCss ⓶e）。
    //   为什么不用 r68 的 `col.style.clipPath`：clip-path 只裁剪，元素**仍然参与绘制**；等待宿主
    //   commit 的那几帧里面板已经挂载（420×950、带 backdrop-filter），每帧都要被裁着画一遍，
    //   实测正是最慢的几帧（215/232/233/266ms）。visibility:hidden 直接跳过绘制与 backdrop
    //   采样，且 wallpaper `safeRoot` 的 visible 判据会直接判 false ⇒ 不会「先建 plate 再摘」。
    function setRsbHold() {
      uiRsbHoldOn = true;
      try { document.documentElement.setAttribute("data-dshm-rsb-hold", ""); } catch (e) { }
    }
    function clearRsbHold() {
      if (!uiRsbHoldOn) return;
      uiRsbHoldOn = false;
      try { document.documentElement.removeAttribute("data-dshm-rsb-hold"); } catch (e) { }
    }

    // r100：右栏开合交还宿主。取消本插件残留动画/几何并清除旧代视觉状态，
    // 然后让原始 click 正常继续传播；不得 preventDefault、重放或再启动 UI_RSB 动画。
    function uiRsbNativeHandoff() {
      ++uiRsbGen;
      uiRsbIntent = null;
      uiRsbPending = null;
      try { if (uiPanelAnim) uiPanelAnim.cancel(); } catch (e) { }
      try { if (uiCenterAnim) uiCenterAnim.cancel(); } catch (e) { }
      uiPanelAnim = null;
      uiCenterAnim = null;
      let o = null, center = null;
      try { o = rsbColOf(); } catch (e) { }
      try { center = rsbCenterOf(); } catch (e) { }
      const col = (o && o.col) || (() => { try { return document.querySelector('[class*="rightbarCol"]'); } catch (e) { return null; } })();
      try { uiRsbCleanup(center, col); } catch (e) { }
      uiRsbCoverOn = false;
      uiRsbHoldOn = false;
      try {
        const html = document.documentElement;
        html.removeAttribute("data-dshm-rsb-cover");
        html.removeAttribute("data-dshm-rsb-hold");
        const root = document.querySelector('[data-sidebar-right-panel]');
        if (root) { root.style.visibility = ""; root.removeAttribute("data-dshm-rsb-anim"); }
        if (col) col.style.visibility = "";
      } catch (e) { }
    }

    // 交还宿主：必须延后一拍再派发 click —— 在 capture 处理器里同步点同一个按钮,
    // 宿主 React 不响应这种嵌套派发（r36 实测：col 恒 0 / 内容不挂载）。
    function uiRsbHandOff(tg) {
      // r43/r44：交还宿主时（含 reduce-motion / 找不到列）必须摘掉视觉盖，否则展开后面板是 hidden。
      clearRsbCover("handoff");
      clearRsbHold();
      try {
        setTimeout(() => {
          rsbBypass = true;
          try { tg.el.click(); } catch (e) { }
        }, 0);
      } catch (e) { }
    }

    // 重放宿主点击：不信任捕获时存下的按钮节点（React 可能在动画期间重渲染替换它，
    // 点在游离节点上不会触发宿主 = 用户 2026-10-22 报的「收起闪一下又凸现」）。
    function uiRsbToggleNow(tg) {
      try {
        const wantClose = !!(tg && tg.close);
        const re = wantClose ? /收起右侧边栏/ : /打开右侧边栏/;
        let el = null;
        try {
          const all = document.querySelectorAll('button[aria-label]');
          for (let i = 0; i < all.length; i++) {
            const b = all[i];
            if (re.test(b.getAttribute('aria-label') || '')) { el = b; break; }
          }
        } catch (e) { }
        if (!el && tg && tg.el && tg.el.isConnected) el = tg.el;
        if (!el) return false;
        if (!wantClose) clearRsbCover("replay-open");
        rsbBypass = true;
        uiRsbLastReplayAt = performance.now();
        rsbLog("replay", { close: wantClose, aria: el.getAttribute("aria-label") || "" });
        // r41：若点到游离节点，click 不会冒泡到 document，rsbBypass 会永久卡住 ⇒ 400ms 兜底复位，
        // 否则之后用户的一次真实点击会被放行给宿主（看起来像「又动了一次」）。
        try { setTimeout(() => { rsbBypass = false; }, 400); } catch (e) { }
        try { el.click(); return true; } catch (e) { return false; }
      } catch (e) { return false; }
    }

    // r70：等待宿主 commit 改成「ResizeObserver 主哨 + 低频 rAF 只负责超时」。
    //   旧实现每个 rAF 都 `col.getBoundingClientRect()` —— 那是在宿主 React 刚写完 DOM 之后
    //   **强制同步布局**（写→读→写 = layout thrash），实测每次展开要这样读 5–12 帧，而这正是
    //   样式重算 476ms/46 次里属于我们的一半。RO 回调在布局之后触发，几何读的是缓存；只有
    //   RO 不可用（老浏览器 / col 未连接）时才退回逐帧 rAF 探测。
    function uiRsbWaitCommit(col, cb, fail) {
      let done = false, tries = 0, ro = null, raf = 0;
      const stop = () => {
        try { if (ro) ro.disconnect(); } catch (e) { }
        try { if (raf) cancelAnimationFrame(raf); } catch (e) { }
        raf = 0;
      };
      const settle = (ok) => {
        if (done) return;
        done = true; stop();
        try { if (ok) cb(); else if (fail) fail(); else cb(); } catch (e) { }
      };
      const probe = () => { try { return col.getBoundingClientRect().width > 8 } catch (e) { return false } };
      try {
        if (typeof ResizeObserver === "function") {
          ro = new ResizeObserver(() => { if (!done && probe()) settle(true); });
          ro.observe(col);
        }
      } catch (e) { ro = null; }
      const tick = () => {
        raf = 0;
        if (done) return;
        tries += 1;
        // 有 RO 时不在这里读几何（那会重新变成逐帧强制布局），只数帧做超时兜底。
        if (!ro && probe()) { settle(true); return; }
        if (tries > (ro ? 40 : 12)) { settle(ro ? probe() : false); return; }
        try { raf = requestAnimationFrame(tick); } catch (e) { settle(false); }
      };
      try { raf = requestAnimationFrame(tick); } catch (e) { settle(false); }
    }

    // open=true 展开，false 收起；返回是否接管（false = 已直接交还宿主）。
    function uiRsbRun(open, tg) {
      if (UI_RSB_NATIVE_ONLY) return false;
      rsbLog("run", { open });
      const o = rsbColOf();
      if (!o || !o.col || !o.col.isConnected) { rsbLog("run-no-col"); uiRsbHandOff(tg); return false; }
      if (!cfg.on || reduceOn()) { uiRsbHandOff(tg); return false; }
      const col = o.col;
      const center = rsbCenterOf();
      if (!center) { uiRsbHandOff(tg); return false; }
      // 动画进行中又点：同向 → 忽略（否则旧 finish 的 replay 会造成第二次 toggle = 收回两次）；
      // 反向 → 排队，等当前动画落地后再跑（不打断，避免中间态鬼影）。
      // r39：意图要保留到宿主状态真正落地（cleanupNow）为止。r38 只覆盖「动画进行中」，
      // 而 finish() 之后、宿主 commit 之前（约 1–4 帧，低帧率更久）这段窗口里再点一次，
      // 会起第二个 run → 第二次 replay 宿主 click → 关了又开 = 用户录屏里 00:03 的凸现。
      if (uiRsbIntent !== null) {
        rsbLog("run-busy", { intent: uiRsbIntent });
        if (uiRsbIntent === open) return true;
        uiRsbPending = { open, tg };
        return true;
      }
      // r39：几何已在目标态 = 重复点击 / 上一发已收效，直接忽略；否则会做「反向几何动画」
      // （关态下 fromC=1220 → 1640 的荒诞中间帧 = 用户录屏 00:03 的凸现）。
      // 注意用列宽而不是 data-sidebar-right-open：属性是 React commit 后的状态，可能与几何差一帧。
      try {
        const cur = Math.round(col.getBoundingClientRect().width);
        if (open && cur > 100) { rsbLog("run-already-open", { cur }); return true; }
        if (!open && cur <= 8) { rsbLog("run-already-closed", { cur }); return true; }
      } catch (e) { }
      const gen = ++uiRsbGen;
      uiRsbIntent = open;
      uiRsbPending = null;
      // r43/r44：展开前必须摘掉视觉盖（收起结束后面板一直压着），否则展开后面板是 hidden。
      if (open) clearRsbCover("run-open");
      let w = 420;
      try { w = rsbTargetWidth(o) || 420; } catch (e) { }
      let cw = 0;
      try { cw = Math.round(center.getBoundingClientRect().width); } catch (e) { }
      if (!cw) { uiRsbHandOff(tg); return false; }
      let finished = false;
      // 收尾必须等宿主状态真的落地再清行内值 —— 否则「动画归 0 → 立刻清行内 width → 宿主还是展开态」
      // 会闪回一次 420/800 再被宿主收起 = 用户 2026-10-22 报的「收回两次 / 闪一下又凸现」（r37 修）。
      let toC = 0;
      const drainPending = () => {
        const q = uiRsbPending;
        uiRsbPending = null;
        if (!q) return;
        try { requestAnimationFrame(() => { try { uiRsbRun(q.open, q.tg); } catch (e) { } }); } catch (e) { }
      };
      const cleanupNow = () => {
        rsbLog("cleanup");
        uiRsbIntent = null;
        try { if (uiPanelAnim) uiPanelAnim.cancel(); } catch (e) { }
        try { if (uiCenterAnim) uiCenterAnim.cancel(); } catch (e) { }
        uiPanelAnim = null;
        uiCenterAnim = null;
        try { uiRsbCleanup(center, col); } catch (e) { }
        drainPending();
      };
      const waitHostClosed = (cb) => {
        let tries = 0;
        let retried = 0;
        let calm = 0;   // r42：几何连续安静帧数
        const tick = () => {
          if (UI_RSB_NATIVE_ONLY || gen !== uiRsbGen) return;
          let closed = false;
          let wideGeo = false;
          try {
            const r = document.querySelector('[data-sidebar-right-panel]');
            closed = !r || !r.hasAttribute('data-sidebar-right-open');
            wideGeo = col.getBoundingClientRect().width > 8;
          } catch (e) { }
          tries += 1;
          if (tries % 4 === 0) rsbLog("wait", { tries, closed, wide: wideGeo });
          // r42：属性摘掉 ≠ 面板已从画面上消失。宿主可能「先摘态、后落宽度」（或经 CSS 过渡），
          // 这中间我们一清 translateX(420) 面板就整块回来 = 用户录屏 frame 124–130 的凸现。
          // 必须等「属性已摘 + 列宽真的 ≤8 连续 2 帧」才算落地，行内 translateX 期间一直压着面板。
          if (closed && !wideGeo) {
            calm += 1;
            if (calm >= 2) { try { cb(); } catch (e) { } return; }
          } else {
            calm = 0;
          }
          if (closed && wideGeo) { try { col.style.transform = "translateX(" + w + "px)"; } catch (e) { } }
          // 补点（r40 收紧）：必须「几何仍明显展开（col 宽 > 200）」且距上次 replay > 250ms 才补 ——
          // 否则宿主 commit 慢时，第一次 replay 其实已生效，第二次 click 又把面板打开 = 单次点击也整块凸现。
          let wide = true;
          try { wide = col.getBoundingClientRect().width > 200; } catch (e) { }
          if (tries % 8 === 0 && retried < 2 && wide && performance.now() - uiRsbLastReplayAt > 250) {
            retried += 1;
            rsbLog("retry-replay", { tries });
            uiRsbToggleNow(tg);
          }
          if (tries > 40) { rsbLog("wait-timeout", { tries, closed, wide: wideGeo }); try { cb(); } catch (e) { } return; }
          try { requestAnimationFrame(tick); } catch (e) { try { cb(); } catch (e2) { } }
        };
        try { requestAnimationFrame(tick); } catch (e) { try { cb(); } catch (e2) { } }
      };
      // r41：关完之后再挂 ~900ms 看护。用户单次点击仍偶发「收起后又整块凸现」，
      // 在没抓到真机根因前先做自愈：只要面板又出现（列宽 >100）就立刻压回去（行内 translateX(w)）
      // 并重放一次关闭 click，把它按住；`gen` 变化（用户又展开）立即退出，不干扰新操作。
      const armCloseWatch = () => {
        if (gen !== uiRsbGen) return;
        let calm = 0;
        let fixed = 0;
        const t0 = performance.now();
        const stopWatch = () => { try { const r = document.querySelector('[data-sidebar-right-panel]'); if (r && gen === uiRsbGen) r.removeAttribute("data-dshm-rsb-anim"); } catch (e) { } };
        try { const r0 = document.querySelector('[data-sidebar-right-panel]'); if (r0) r0.setAttribute("data-dshm-rsb-anim", ""); } catch (e) { }
        const tick = () => {
          if (gen !== uiRsbGen) { stopWatch(); return; }
          // r44：宿主两段提交会「瞬态回开」——attr 先被重新加上、隔一两帧又摘掉。r43 在这里直接摘盖，
          // 面板就整块画出来了（真机的「闪一下又凸现」）。所以：刚收起 <650ms 内的回开一律当作宿主瞬态，
          // 不摘盖、压回并补一次关闭 click；>650ms 才认为是别的入口真的展开（此时必须摘盖，否则打不开）。
          try {
            const r2 = document.querySelector('[data-sidebar-right-panel]');
            if (r2 && r2.hasAttribute("data-sidebar-right-open")) {
              const since = performance.now() - uiRsbClosedAt;
              if (since < 650) {
                rsbLog("glitch-reopen", { since: Math.round(since) });
                try { console.warn("[dsh-motion] rsb-glitch-reopen since=" + Math.round(since) + " log=" + JSON.stringify(uiRsbLog.slice(-24))); } catch (e) { }
                try { col.style.transform = "translateX(" + w + "px)"; } catch (e) { }
                if (!fixed) { fixed += 1; try { uiRsbToggleNow(tg); } catch (e) { } }
                calm = 0;
              } else {
                clearRsbCover("external-open");
                stopWatch();
                return;
              }
            }
          } catch (e) { }
          let cw2 = 0;
          try { cw2 = col.getBoundingClientRect().width; } catch (e) { }
          if (cw2 > 100) {
            rsbLog("rebound-detected", { cw: Math.round(cw2) });
            try { col.style.transform = "translateX(" + w + "px)"; col.style.willChange = "transform"; } catch (e) { }
            if (!fixed) { fixed += 1; try { uiRsbToggleNow(tg); } catch (e) { } }
            calm = 0;
          } else {
            calm += 1;
          }
          const el = performance.now() - t0;
          if ((el > 900 && calm > 6) || el > 2400) {
            stopWatch();
            if (gen === uiRsbGen) { try { col.style.transform = ""; col.style.willChange = ""; } catch (e) { } }
            return;
          }
          try { requestAnimationFrame(tick); } catch (e) { stopWatch(); }
        };
        try { requestAnimationFrame(tick); } catch (e) { stopWatch(); }
      };
      const finish = () => {
        // 旧代（被打断/被同向重复点击取代）的回调一律作废：否则它会 replay 第二次宿主点击，
        // 造成「收起 → 凸现 → 再收起」。
        if (finished || gen !== uiRsbGen) return;
        finished = true;
        rsbLog("finish", { open: open });
        uiPanels++;
        // 动画终点先落成行内值：后面 cancel 动画时不会回弹到宿主旧态（收起尤其关键）。
        try {
          center.style.width = toC + "px";
          center.style.overflow = "hidden";
          center.style.contain = "layout paint";
        } catch (e) { }
        // r68：展开路径不再落行内 transform（终点值 = 宿主终值 none）：只要 rightbarCol 上有一帧
        // 「静态 transform」而 wallpaper 恰好刷新认领，就会判 safeRoot=false 撤掉玻璃；只有收起
        // 路径靠 translateX(w) 把面板压在屏外，保留。
        if (!open) { try { col.style.transform = "translateX(" + w + "px)"; } catch (e) { } }
        // r43/r44：视觉盖 —— 宿主收起是「先摘状态、后落宽度」的两段提交，中间任何一帧都可能把面板画回来。
        // 动画已经结束（面板在视口外），把面板压住直到下次展开；r44 起用 html 属性承载，React
        // 重渲染/重挂面板也压得住（r43 只有行内值，真机仍能看到闪回）。
        if (!open) {
          setRsbCover();
          uiRsbClosedAt = performance.now();
          // r46：再挂 1.6s 收尾取证（尺寸/属性变化），见 watchAfterClose。
          try { watchAfterClose(); } catch (e) { }
          // r45：真机取证 —— 每次收起自动把本次开合流水打到 console，
          // 不需要用户在「闪烁的一瞬间」抓任何东西；事后从 console 直接复制即可。
          try { console.info("[dsh-motion] rsb-close-trace " + JSON.stringify(uiRsbLog.slice(-24))); } catch (e) { }
          try {
            setTimeout(() => {
              try {
                if (gen !== uiRsbGen) return;
                const r0 = document.querySelector('[data-sidebar-right-panel]');
                if (col.getBoundingClientRect().width <= 8 && (!r0 || !r0.hasAttribute("data-sidebar-right-open"))) clearRsbCover("auto");
              } catch (e) { }
            }, 6000);
          } catch (e) { }
        }
        const done = () => { try { requestAnimationFrame(cleanupNow); } catch (e) { cleanupNow(); } };
        if (open) {
          // 开：宿主在 click 时就已 commit，行内终值 = 宿主终值。r68 起**同步**收尾（不再 rAF）：
          // 动画 finished 后仍带 fill:both 的 translateX(0)，若跨帧再 cancel，rightbarCol 会有一帧
          // 静态 transform（wallpaper 一次刷新就撤认领 = 材质闪）。cancel 与清行内同一 tick 完成，
          // 且 translateX(0) ≡ none ≡ 宿主终值 ⇒ 零跳变。
          cleanupNow();
          return;
        }
        // 关：先重放 click 让宿主落到收敛态（列宽 0 / center 1220），再清行内值 —— 两者相同，无跳变。
        const doneClosed = () => {
          try { requestAnimationFrame(() => { cleanupNow(); armCloseWatch(); }); } catch (e) { cleanupNow(); }
        };
        try {
          setTimeout(() => {
            if (UI_RSB_NATIVE_ONLY || gen !== uiRsbGen) return;
            // 宿主可能已经因为别的路径收态（重复 click / 用户连点），此时不要再点一次。
            let already = false;
            try {
              const r = document.querySelector('[data-sidebar-right-panel]');
              already = !r || !r.hasAttribute('data-sidebar-right-open');
            } catch (e) { }
            rsbLog("post-anim", { already: already, before: true });
            if (!already) uiRsbToggleNow(tg);
            waitHostClosed(doneClosed);
          }, 0);
        } catch (e) { done(); }
      };
      const start = () => {
        if (UI_RSB_NATIVE_ONLY || gen !== uiRsbGen) return;
        try {
          const fromC = open ? cw : Math.round(center.getBoundingClientRect().width);
          toC = Math.round(fromC + (open ? -w : w));
          if (open) uiRsbFreezeCenter(center, fromC);
          uiCenterAnim = center.animate([{ width: fromC + "px" }, { width: toC + "px" }],
            { duration: UI_PANEL_MS, easing: UI_EASE, fill: "forwards" });
          uiPanelAnim = col.animate([{ transform: "translateX(" + (open ? w : 0) + "px)" }, { transform: "translateX(" + (open ? 0 : w) + "px)" }],
            // r68：fill 从 forwards 改成 both —— 动画创建到首帧开始之间（pending 期）也能拿到
            // 第一个关键帧 translateX(w)，这正是下面「同帧解除 clip 裁切」敢做的前提：
            // 摘掉裁切的同一帧里列已经由动画本身挪到屏外，不会露出「未动画、未裁切」的面板。
            { duration: UI_PANEL_MS, easing: UI_EASE, fill: "both" });
          // r70：动画已建好（fill:both ⇒ 首帧 translateX(w) 立即生效、面板在屏外），同 tick 摘 hold。
          clearRsbHold();
          uiPanelAnim.finished.then(finish, finish);
        } catch (e) { finish(); }
      };
      try { const root0 = document.querySelector('[data-sidebar-right-panel]'); if (root0) root0.setAttribute("data-dshm-rsb-anim", ""); } catch (e) { }
      if (open) {
        // 宿主先行（内容立刻挂载）：先把中心列冻回旧宽、把侧栏挪到视口外（都不可见），
        // 再延迟一帧重放宿主 click —— 不能在 capture 处理器里同步 click 同一个按钮
        // （实测宿主 React 不响应这种嵌套派发），必须等本轮事件派发结束。
        uiRsbFreezeCenter(center, cw);
        // r68：**不要**再用「will-change:transform + 静态 translateX(w)」把侧栏挪到视口外。
        //   真因（2026-11-18 逐帧取证）：wallpaper 的 surface 认领（`data-we-surface-runtime`）
        //   会逐级检查面板祖先，命中 ①`will-change` 匹配 /transform|filter|opacity|contain/
        //   ②静态 `transform !== none` 且没有正在跑的有限 transform 动画 ⇒ 判 safeRoot=false
        //   并**撤认领**，面板玻璃（tint）与模糊底板（`[data-we-surface-plate]`）一起消失，
        //   只剩 wallpaper 的兜底实色 `--we-panel-color` = rgb(35,35,36)。而撤认领后该面板不在
        //   wallpaper 的 records 里，我们清行内值引发的 mutation 再也不会触发重新认领 ⇒ 动画结束
        //   摘下 `data-dshm-rsb-anim` 那一刻就没有任何一套材质在画 = 用户看到的「到既定位置瞬间
        //   恢复原本材质」（实测基线：1007ms 摘属性露 rgb(35,35,36)，1166ms 才重新认领；
        //   去掉 will-change 后整段无裸帧）。
        //   clip-path 不属于 wallpaper 的安全判据（它只查 transform/opacity/filter/contain/
        //   will-change 与 overflow 裁切），所以用它把整列裁成 0 宽既能藏住面板，又不丢认领。
        //   r70：改用 html 级 hold（visibility:hidden）藏面板，不再用 col.clipPath ——
        //   clip-path 只是把列裁成 0 宽，面板**照样要被绘制**（420×950 + backdrop-filter），
        //   而这段正是等宿主 commit 的空窗（实测最慢 4 帧全在这里：215–266ms）。hidden 不入绘制、
        //   不采 backdrop，wallpaper 也因 visible=false 不会先建 plate 再摘。
        setRsbHold();
        try {
          setTimeout(() => {
            if (UI_RSB_NATIVE_ONLY || gen !== uiRsbGen) return;
            uiRsbToggleNow(tg);
            uiRsbWaitCommit(col, start, () => {
              if (UI_RSB_NATIVE_ONLY || gen !== uiRsbGen) return;
              // 宿主没打开 = click 被吞：清掉冻结值、交还宿主重试（宁可没动画，也不要空列动画）
              try { uiRsbCleanup(center, col); } catch (e) { }
              uiRsbHandOff(tg);
            });
          }, 0);
        } catch (e) { start(); }
      } else {
        try { col.style.willChange = "transform"; } catch (e) { }
        start();
      }
      try { setTimeout(finish, UI_PANEL_MS + 420); } catch (e) { }
      return true;
    }

    function rsbToggleOf(target) {
      try {
        if (!target || target.nodeType !== 1 || !target.closest) return null;
        const b = target.closest('button[aria-label]');
        if (!b) return null;
        const l = b.getAttribute("aria-label") || "";
        if (/收起右侧边栏/.test(l)) return { el: b, close: true };
        if (/打开右侧边栏/.test(l)) return { el: b, close: false };
        return null;
      } catch (e) { return null; }
    }

    // 统一入口：设置页签继续由 dsh-motion 补入场；右侧栏开合（r100）一律交给宿主原生处理。
    function onUiClick(e) {
      if (rsbBypass) { rsbBypass = false; return; }
      if (!cfg.on) return;
      const t = e.target;
      // r113b：侧栏/底部面板开合前先进入 :has() 静默窗口（capture 阶段，早于 React commit）。
      // ⚠ r113d：右栏开合这条路径要先把几何读取（uiRsbNativeHandoff 里的 gBCR）做完再摘规则。
      //   否则 CSSOM 一变脏，后面的 gBCR 就会强制布局/样式重算（LoAF 实测 click 任务里
      //   forcedStyleAndLayout ≈40ms）。所以 tg 分支的 sqArm 挪到清理之后。
      try {
        const sb = t && t.closest ? t.closest("button[aria-label]") : null;
        if (sb && !rsbToggleOf(t) && /侧边栏|侧栏|侧板|底部面板/.test(sb.getAttribute("aria-label") || "")) sqArm(900);
      } catch (e2) { }
      if (isSettingsTabClick(t)) {
        try { requestAnimationFrame(() => { try { playPaneIn(); } catch (err) { } }); } catch (err) { }
        return;
      }
      const tg = rsbToggleOf(t);
      if (!tg) return;
      if (UI_RSB_NATIVE_ONLY) {
        uiRsbNativeHandoff();
        try { sqArm(900); } catch (e) { }
        return; // 不 preventDefault / stopPropagation / 重放；让宿主收到原始 click。
      }
      // r47：右栏「收起」完全交还宿主 —— 不 preventDefault、不播动画、不盖、不重放。
      // 同时清掉可能残留的盖/排队（其它入口展开时用过盖），避免收起后右栏打不开。
      if (tg.close) {
        try { clearRsbCover("native-close"); } catch (e) { }
        try { clearRsbHold(); } catch (e) { }   // r70：别把 hold 留给下一次展开
        try { uiRsbIntent = null; uiRsbPending = null; } catch (e) { }
        try { sqArm(900); } catch (e) { }
        return;
      }
      try { const r = document.querySelector('[data-sidebar-right-panel]'); if (r) r.style.visibility = ""; } catch (e) { }
      const o = rsbColOf();
      if (!o) return;                  // 找不到右侧栏 ⇒ 不拦，交给宿主
      let cur = 0;
      try { cur = o.col.getBoundingClientRect().width; } catch (e) { }
      if (tg.close ? cur < 100 : cur > 100) return;   // 状态与按钮语义不一致就不插手
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      uiRsbRun(true, tg);
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ⑤ 观察器
    //     ⚠ 第七轮把它从「只看 body 直系」放宽成 `subtree:true`：命令面板
    //       （`_3e4SsG_menu`）**不是** portal，它挂在 composer 的
    //       `[data-slot=conversation.input.overlay]` 里，只看 body 直系会完全漏掉。
    //       放宽的代价由 considerTree 控制：先 `matches()` 快速否定，只有「新增的确实是一棵
    //       有子元素的树」时才 `querySelectorAll`。流式输出新增的绝大多数是文本节点（nodeType 3，
    //       第一行就跳过）。实测代价见 probes/motion-observer-cost.mjs。
    // ──────────────────────────────────────────────────────────────────────────
    let observer = null;
    // 诊断计时：`subtree:true` 是第七轮放宽的（原来只看 body 直系）。本工作区的老账里
    // **旧版 dsh-motion 就是因为「全局 MutationObserver 扫描的固定开销」被删掉的**，
    // 所以这次必须能量出实际成本 —— 见 probes/motion-observer-cost.mjs 与 stats().obs。
    const obs = { recs: 0, nodes: 0, ms: 0, defer: 0, flush: 0 };
    // r65-perf：本插件自己的内部节点（阴影代理 / 退场鬼影）永远不是「新浮层」。
    //   它们由 makeShade/exitClone 自己管理；若进识别管线，`shapePopup()`/`isHoverPreviewCard()`
    //   会对它们读 computed style ⇒ 把「插入代理造成的布局失效」在观察器微任务里现场 flush
    //   （实测每个代理 40–60ms；5 个并行动画 ≈270ms）。跳过不改任何标记结果：
    //   代理/鬼影 pointer-events:none，也不会是 HoverCard / hovertip / 灯箱。
    function isOwnNode(nd) {
      try {
        if (!nd || nd.nodeType !== 1 || !nd.hasAttribute) return false;
        return nd.hasAttribute(SHADE_ATTR) || nd.hasAttribute("data-dshm-ghost") || nd.hasAttribute("data-dshm-exit");
      } catch (e) { return false; }
    }
    function onMutations(records) {
      if (!cfg.on) return;                       // 关掉时一行活都不干（观察器本身不动）
      const t0 = performance.now();
      obs.recs += records.length;
      // ⚠ r66：这里**不再每批置 null**。宿主新版把卡包进 portal span 后，同一帧里
      //   除了「删旧壳 + 加新壳」还会有壳内补内容的 Mutation；新卡的 mark 是 rAF 延迟执行，
      //   中途来一批无关 Mutation 就会把换行上下文冲掉。改由 hoverCarryGeo() 的 300ms TTL
      //   + prevRect 一次性消费兜底（未消费的旧矩形最多活 300ms）。
      // ── r27：先扫整批 —— 悬浮预览卡换行 = 同一批「删旧卡 + 加新卡」 ─────────────
      //   旧卡：不播鬼影退场（用户要的「不是上一个缩小消失」）；
      //   新卡：mark() 里用旧卡矩形做 carry 起点（一个气泡从旧行滑到新行）。
      //   ⚠ 必须整批预扫：records 顺序里「加」可能排在「删」之前，逐条处理会漏。
      //   ⚠ r66：新增/删除的可能是 `span._portal_*` 包装层而不是卡本身 ⇒ 用 hoverCardOf()
      //     穿透包装层解析；skip 集合放**被删的顶层节点**（整个壳），否则鬼影克隆的是壳、
      //     或者壳里的卡继续走 ④b 退场（用户看到的「旧卡缩小收回」）。
      //   ⚠ 只对 body 级的 MutationRecord 下探（卡的挂点在 body）：流式输出时每批会有几十个
      //     子节点增删，逐个子树 querySelector 会把观察器成本放大。
      let navAdded = null, navRemoved = [];
      // r73：被删的预览卡顶层节点（portal 壳或卡本身）—— 删除循环里整棵跳过 ④b 鬼影，
      //   直接 releaseTree（预览卡退场 = 直接消失：不缩小、不位移，与 navbar 一致）。
      let hoverRemovedSet = null;
      // r74：被删预览卡顶层节点 → 卡节点（退场分档要查它是否处于「已收回」状态）
      let hoverRemovedCard = null;
      try {
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          const tg = rec.target;
          const bodyRec = tg === document.body || (tg && tg.nodeType === 1 && tg.parentElement === document.body);
          if (!bodyRec) continue;
          for (let j = 0; j < rec.addedNodes.length; j++) {
            const nd = rec.addedNodes[j];
            if (nd.nodeType !== 1 || isOwnNode(nd) || (nd.hasAttribute && nd.hasAttribute("data-dshm-exit"))) continue;
            if (nd.parentElement !== document.body && !bodyLevel(nd)) continue;
            const c = hoverCardOf(nd, false);
            if (c) {
              // r76：预览小窗改为单实例接管 —— 我们自己那张常驻卡不是宿主卡，跳过；
              //   引导窗口里宿主卡一出现就先藏起来（下一帧克隆成模板，用户无感）；
              //   接管完成后宿主卡若还冒出来（拦截漏网），同样藏掉，绝不让两个窗口并存。
              if (c.hasAttribute && c.hasAttribute(NAV_PREVIEW_ATTR)) continue;
              // r76：只接管**会话行**的预览卡（几何反查）；工作区行/其它 HoverCard 保持宿主
              //   行为（motion 照常打标、播液态、上玻璃）。
              const ownerRow = navPrevCardRow(c);
              if (ownerRow) {
                if (navPrevBootRow) {
                  // 引导期：把卡挪到屏幕外（而不是 visibility:hidden —— 隐藏会让 motion 的
                  //   looksLikeSurface 判它不可见、拒绝打标 ⇒ 抓到的是没玻璃的基础卡）。
                  //   用户看不到；材质上身（mark 的 rAF + HOVERQ 204ms）后抓模板。
                  try { c.style.left = "-9999px"; c.style.top = "-9999px"; } catch (e) { }
                  try { setTimeout(() => { try { navPrevBootCapture(c); } catch (e) { } }, 360); } catch (e) { }
                } else if (navPrevReady) {
                  try { c.style.visibility = "hidden"; } catch (e) { }
                }
              }
              navAdded = c;
              // r73：滚动中 / 已收回状态下挂出来的卡**同步**先藏（mark 是 rAF 延迟执行的，
              //   不藏就会有一帧卡直接闪现在新位置 = 用户说的「很卡」）。
              try { if (hoverSuppressed()) { hideHoverCard(c); scheduleHoverReveal(HOVER_SETTLE_MS); } } catch (e) { }
            }
          }
          for (let j = 0; j < rec.removedNodes.length; j++) {
            const nd = rec.removedNodes[j];
            if (nd.nodeType !== 1 || isOwnNode(nd)) continue;
            const c = hoverCardOf(nd, true);
            if (c) {
              navRemoved.push({ node: nd, card: c });
              (hoverRemovedSet || (hoverRemovedSet = new Set())).add(nd);
              (hoverRemovedCard || (hoverRemovedCard = new Map())).set(nd, c);
            }
          }
        }
      } catch (e) { }
      try {
        const nowMs = performance.now();
        if (navAdded && navRemoved.length === 1) {
          // exitInfo 的 x/y 是**视觉**矩形（mark 时量的 rV）⇒ 钉位卡记的就是它被钉住的
          //   位置，链式换行时直接当下一跳的起点即可（不会退回宿主自然位置）。
          const info = exitInfo.get(navRemoved[0].card);
          if (info && info.w > 8 && info.h > 8) {
            navSwap = { prevRect: { x: info.x, y: info.y, w: info.w, h: info.h }, skip: new WeakSet([navRemoved[0].node]), ts: nowMs };
          }
        } else if (navRemoved.length) {
          // r71：跨批换卡（滚动风暴 / 快速换行时宿主常常分两批提交）——
          //   鬼影照常播（真离开时它自己播完），但把定格矩形记进 hoverSwap；下一张卡
          //   mark() 的 hoverCarryGeo() 在 TTL 内取消鬼影、从它当前位置接手（纯平移），
          //   不再出现「旧卡缩小消失 + 新卡 204ms clip morph」两段重叠。
          const pick = navRemoved[navRemoved.length - 1];
          const info = exitInfo.get(pick.card);
          if (info && info.w > 8 && info.h > 8) {
            hoverSwap = { info: { x: info.x, y: info.y, w: info.w, h: info.h }, ghost: null, node: pick.node, ts: nowMs };
          }
        }
      } catch (e) { }
      // ── r74/r75：预览小窗「钉位切换」判定（赶在绘制之前、删除循环之前）────────────
      //   用户 m00462：「如果两个预览小窗临近，位置合理，就不改变小窗的位置，只改变内容」。
      //   新卡此时已插入 DOM 但还没绘制：先量它的真实矩形，和旧卡位置比，临近 ⇒ 打
      //   HOVER_PIN_ATTR + 行内 transform 钉在旧卡位置（mark 里据此不 carry、不播液态）。
      //   ⚠ r75（用户 m00650）：不再给旧卡做静态垫层 —— 任何时刻只允许一个小窗
      //   （官方 navbar 预览就是单元素）。跨批换卡（宿主把删/加分两批提交）也能钉：
      //   用 hoverSwap 鬼影的当前位置当旧卡位置，钉住后立刻杀掉鬼影（同样不留副本）。
      //   远距 / 滚动中 ⇒ 不钉，交给 r27 的 carry 滑移或 r73 的收回逻辑。
      try {
        const nowMs = performance.now();
        if (navAdded && !hoverSuppressed()) {
          let prevRect = null;
          let consumedSwap = false;
          if (navSwap && navRemoved.length === 1) {
            prevRect = navSwap.prevRect;
          } else if (!navSwap && hoverSwap && (nowMs - hoverSwap.ts) <= HOVER_SWAP_MS) {
            const hs = hoverSwap;
            let rect = null;
            try { if (hs.ghost && hs.ghost.isConnected) rect = hs.ghost.getBoundingClientRect(); } catch (e) { }
            if (!rect || !(rect.width > 8) || !(rect.height > 8)) {
              rect = { x: hs.info.x, y: hs.info.y, width: hs.info.w, height: hs.info.h };
            }
            prevRect = { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
            consumedSwap = true;
          }
          if (prevRect) {
            const nr = navAdded.getBoundingClientRect();
            const cand = hoverPinCandidate(nr, prevRect);
            if (cand) {
              navAdded.style.transform = "translate3d(" + cand.dx.toFixed(2) + "px," + cand.dy.toFixed(2) + "px,0)";
              navAdded.setAttribute(HOVER_PIN_ATTR, "");
              if (consumedSwap) {
                // 跨批：鬼影（旧卡缩小动画）当场杀掉 —— 否则会和钉住的新卡同时可见
                try { releaseTipGhost(hoverSwap); } catch (e) { }
                hoverSwap = null;
              }
              navSwap = null;   // 已被 pin 消费，别让 hoverCarryGeo 再拿去做滑移
            }
          }
        }
      } catch (e) { }
      // ── r28：上下文洞察 hovertip 跨格 =「连贯气泡」────────────────────────────
      //   小格之间有 3px 间隙：慢速跨过时宿主会先卸掉旧气泡、再挂一个**新元素**（同一批
      //   或相邻几批 Mutation）。这里先把旧气泡的**定格几何**记进 tipSwap（鬼影句柄等
      //   ④b 建好后补挂）；新气泡 mark() 里的 tipCarryGeo() 会消费它：
      //     · 取消旧气泡的缩小鬼影（用户点名不要「上一个缩小消失」）；
      //     · 新气泡从旧气泡的当前位置起步，只跑 .14s 纯平移（复用 r27 carry 档）。
      //   ⚠ 必须在删除处理之前扫（同一批里「加」可能排在「删」前面，逐条处理会漏）。
      try {
        let tipRemoved = null;
        for (let i = 0; i < records.length; i++) {
          const rec = records[i];
          for (let j = 0; j < rec.removedNodes.length; j++) {
            const nd = rec.removedNodes[j];
            if (nd.nodeType === 1 && isHoverTipRemoval(nd)) tipRemoved = nd;
          }
        }
        if (tipRemoved) {
          const info = exitInfo.get(tipRemoved);
          if (info && info.w > 8 && info.h > 8) {
            tipSwap = { info: { x: info.x, y: info.y, w: info.w, h: info.h }, ghost: null, ts: performance.now() };
          }
        }
      } catch (e) { }
      // ── r30：图片灯箱（ImageLightbox）入场 ─────────────────────────────────────
      //   灯箱是 portal 到 body 的新节点，组件自身零动效 —— 只能在这里「发现即接管」：
      //   标记 + WAAPI FLIP 从被点缩略图的位置长出（源矩形由 pointerdown 记下）。
      //   灯箱被任何路径卸载时同步清句柄，避免下一轮拿陈旧引用播动画。
      try {
        if (zoomDlg && !document.contains(zoomDlg)) {
          zoomDlg = null;
          try { if (zoomAnim) zoomAnim.cancel(); } catch (e) { }
          zoomAnim = null;
        }
        if (!zoomDlg && cfg.on) {
          let found = null;
          for (let i = 0; i < records.length && !found; i++) {
            const add = records[i].addedNodes;
            for (let j = 0; j < add.length; j++) {
              const nd = add[j];
              if (nd.nodeType === 1 && isZoomDialog(nd)) { found = nd; break; }
            }
          }
          if (found) { zoomDlg = found; zoomPlayOpen(found); }
        }
      } catch (e) { }
      // r67：退场跨 record 合并（见循环后的处理段）；removedAll 保留「所有被删元素」，
      //   退场结束后统一 releaseTree（内部打标/代理必须收干净，否则 markedCount 泄漏）。
      const exitBatch = [];
      const removedAll = [];
      for (let i = 0; i < records.length; i++) {
        const rec = records[i];
        // 压力信号分类：元素节点 = DOM 重渲染速率；文本节点 / characterData = 流式 token。
        let addEl = 0, addTxt = 0;
        for (let j = 0; j < rec.addedNodes.length; j++) {
          const nd = rec.addedNodes[j];
          obs.nodes++;
          if (nd.nodeType === 1) addEl++; else if (nd.nodeType === 3) addTxt++;
          if (nd.nodeType === 1 && !isOwnNode(nd)) { tipMiniScan(nd); considerTree(nd); }
        }
        if (rec.type === "characterData") addTxt++;
        if (addEl || addTxt) noteMutations(addEl, addTxt);
        // ④c 原位克隆要用 DOM 位置：MutationRecord 的 target/nextSibling 正是被删节点的锚点
        const ctx = (rec.target && rec.target.nodeType === 1) ? { parent: rec.target, next: rec.nextSibling } : null;
        for (let j = 0; j < rec.removedNodes.length; j++) {
          obs.nodes++;
          const rn = rec.removedNodes[j];
          // r74/r75：预览小窗退场分三档（用户 m00001 + m00462 + m00650）：
          //   ① 滚轮收回 / 已隐藏 ⇒ 直接消失（navbar 语义，不播任何动画）；
          //   ② 换行（钉位或远距）⇒ 旧卡**当场消失**，不留任何副本：钉位时新卡已在旧卡位置
          //      换好内容（单窗口）；远距时新卡从旧卡位置 carry 出来（也是单窗口）。
          //   ③ 最终离开（没有新卡）⇒ 交回 ④b 的液态鬼影（缩小收回），恢复 r27b 的消失动效。
          if (hoverRemovedSet && hoverRemovedSet.has(rn)) {
            try {
              const hc = (hoverRemovedCard && hoverRemovedCard.get(rn)) || null;
              const hidden = wheelStorm() || (hc ? hc.hasAttribute(HOVER_HIDE_ATTR) : rn.hasAttribute(HOVER_HIDE_ATTR));
              if (hidden) {
                try { releaseTree(rn); } catch (e) { }
              } else if (navAdded || (navSwap && navSwap.skip && navSwap.skip.has(rn))) {
                // 换行（钉位时预扫已把 navSwap 置 null ⇒ 用 navAdded 兜底判「这批有新卡」）
                try { releaseTree(rn); } catch (e) { }
              } else {
                if (rn.nodeType === 1) removedAll.push(rn);
                collectExit(rn, exitBatch, ctx);
              }
            } catch (e) { try { releaseTree(rn); } catch (e2) { } }
            continue;
          }
          // r27：换行的旧卡直接消失（新卡会从它的位置 carry 出来），不克隆鬼影 ——
          //   否则「旧卡缩小消失 + 新卡从锚点长出」正是用户点名要消掉的重叠动画。
          if (navSwap && navSwap.skip && navSwap.skip.has(rn)) continue;
          if (rn.nodeType === 1) removedAll.push(rn);
          if (isOwnNode(rn)) continue;
          collectExit(rn, exitBatch, ctx);
        }
      }
      // r69：第三方微型提示被「连祖先一起」删掉时，removedNodes 的根不是它本人 ⇒
      //   每批 mutation 后扫一遍在管集合（通常 0–2 个），命中即播退场（见 ④g）。
      try { tipMiniSweep(); } catch (e) { }
      // ── ④b r67：整批一次处理 ──────────────────────────────────────────────────
      //   旧实现「每个 MutationRecord 一个 batch」+「同批 >2 视为 teardown 跳过」：React 每个
      //   removeChild 一条 record ⇒ 两个浮层先后卸掉就是两条 record、两条 batch，既永远碰不到
      //   teardown 门槛，又让「关弹窗连带关掉它的子浮层」整批丢动画。现在跨 record 合并：
      //   一次插入、一帧动画、一次 releaseTree 判定。
      if (exitBatch.length) {
        // 单批上限：一次卸载超过 6 个浮层基本是「切会话 / 整页换树」，逐个动画只会更糟。
        const maxPlay = Math.min(exitBatch.length, 6);
        if (exitBatch.length > 6) exitBatched += exitBatch.length - 6;
        const taken = [];
        for (let k = 0; k < maxPlay; k++) {
          let gh = null;
          try { gh = playExit(exitBatch[k][0], exitBatch[k][1], exitBatch[k][2]); } catch (e) { }
          if (gh) taken.push(gh);
          // r28：hovertip 的退场鬼影先挂到 tipSwap 上 —— 紧接着出现的新气泡会立刻取消它
          //   并从它的当前位置接手；没有新气泡（真离开）时它照常播完缩小。
          try { if (gh && tipSwap && !tipSwap.ghost && isHoverTipRemoval(exitBatch[k][0])) tipSwap.ghost = gh; } catch (e) { }
          // r71：悬浮卡的跨批换行鬼影同样先挂到 hoverSwap 上 —— 下一张卡 mark() 会取消它、
          //   从它当前位置接手；没有新卡（真离开）时它照常播完缩小。
          try { if (gh && hoverSwap && !hoverSwap.ghost && exitBatch[k][0] === hoverSwap.node) hoverSwap.ghost = gh; } catch (e) { }
        }
        // 复用鬼影 = 原节点：它的 unmark 推迟到退场结束（否则材质在动画中途被摘掉）。
        // 其余被删节点（克隆路径 / 被跳过 / 超出单批上限的）立刻 releaseTree（与旧版一致）。
        for (let k = 0; k < removedAll.length; k++) {
          const n0 = removedAll[k];
          let reused = false;
          for (let t = 0; t < taken.length; t++) if (taken[t] === n0) { reused = true; break; }
          if (reused) continue;
          try { releaseTree(n0); } catch (e) { }
        }
      }
      obs.ms += performance.now() - t0;
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ⑥ 样式表
    // ──────────────────────────────────────────────────────────────────────────
    //
    //  ── 材质：一字不差地照用 wallpaper 的「设置窗口液态玻璃」配方 ──────────────
    //  取值全部来自 wallpaper 自己的设置（写在 document.body.style，实时可变）：
    //    --we-glass-color      玻璃颜色（默认 亮 #ffffff / 暗 #0d1524）
    //    --we-glass-alpha      玻璃透明度 0.03–0.25
    //    --we-blur / -saturate / --we-glass-brightness   玻璃滑块
    //  这样模型选择器与设置窗口、composer、气泡是**同一杯玻璃**：用户拖 wallpaper 的
    //  滑杆，它们一起变 —— 这正是用户 2026-09-13 要的「统一起来」。
    //  下面的 --dshm-alpha-gain 是给本插件的安全旋钮（默认 1×，即完全跟随）。
    // ── NOT_COVERED（第十八轮）：motion 材质档**不许**碰 dsh-glass-patch 已经覆盖的表面 ──
    //   真机取证（probes/live/r17-forensics.json）证明：暗色主题下斜杠菜单同时命中
    //     html[data-dshm] body[data-ds-dark-theme] [data-dshm-glass]   ← (0,4,0) 且带 !important
    //     body[data-we-wallpaper] :is([role=menu],…,[data-trigger-menu],…)  ← (0,2,1) glass-patch 的同源配方
    //   前者赢 ⇒ 菜单吃的是 wallpaper「设置窗口」那杯（读 --we-glass-color，暗色 = #0d1524，
    //   且**不乘暗色 0.4**），而输入框吃的是 `--dsw-specific-input-major`
    //   （白 × α × 0.4 = rgba(255,255,255,0.07)）⇒ 「不统一」。
    //   浅色主题下两者数值偶然相同（--we-glass-color 恰好是 #ffffff），所以此前所有
    //   headless 验证（都在浅色下跑）都得出「四字段全等」的假结论。
    //   修法：给 motion 的材质规则加一条**否定名单**，把 glass-patch 覆盖的那几族排除，
    //   让「同源配方」永远赢；motion 的材质档只对**没人管**的浮层（如无 role 的后台任务
    //   ul.QsffPG_menu）继续兜底。不是删掉档位，而是把它降为 fallback。
    const NOT_COVERED = ':not([role]):not([data-trigger-menu])'
      + ':not([class*="-tip"]):not([class*="_tip"])'
      + ':not([class*="tooltip"]):not([class*="Tooltip"])';
    // ── window 档（2026-10-21 对齐 wallpaper 1.3.x 的**真**设置窗）─────────────
    //  r23 读的是 --we-glass-color / --we-glass-alpha / --we-blur —— wallpaper 1.2 时代的
    //  变量。1.3.1 里 --we-glass-color 已无任何 CSS 消费者、且只写浅色侧 ⇒ 暗色主题必然
    //  拿到浅色玻璃（代码里的 #0d1524 兜底是死兜底）。真设置窗（wallpaper
    //  client.js:3076/3118/3139）的实际配方：
    //    底色 = color-mix(可读性地板 --we-readability-base × --we-readability-floor,
    //                     color-mix(--we-surface-tint-light|dark × --we-settings-window-alpha))
    //    bf   = blur(--we-settings-window-blur) saturate(--we-saturate) brightness(--we-glass-brightness)
    //  这里逐字照抄同一张配方表；--dshm-alpha-gain 只乘「玻璃那一半」（地板那一半不乘 ——
    //  否则等于同时改可读性下限）。⚠ 该档观感**故意**与其它菜单不同源（它就是「照抄设置窗」）；
    //  要与全站统一请用默认档 inherit。
    const WL_TINT_LIGHT = "var(--we-surface-tint-light,#ffffff)";
    const WL_TINT_DARK = "var(--we-surface-tint-dark,#0d1524)";
    const WL_FLOOR = "var(--we-readability-floor,.45)";
    const WL_BASE_LIGHT = "var(--we-readability-base,var(--we-surface-tint-light,#ffffff))";
    const WL_BASE_DARK = "var(--we-readability-base,var(--we-surface-tint-dark,#0d1524))";
    const wlWinBg = (tint, base) => "color-mix(in srgb," + base + " calc(" + WL_FLOOR + " * 100%),"
      + "color-mix(in srgb," + tint + " calc(var(--we-settings-window-alpha,.20) * 100% * var(--dshm-alpha-gain,1)),transparent)"
      + " calc((1 - " + WL_FLOOR + ") * 100%))";
    const WL_BG_LIGHT = wlWinBg(WL_TINT_LIGHT, WL_BASE_LIGHT);
    const WL_BG_DARK = wlWinBg(WL_TINT_DARK, WL_BASE_DARK);
    const WL_BF = "blur(var(--we-settings-window-blur,var(--we-blur,16px))) saturate(var(--we-saturate,1.8)) brightness(var(--we-glass-brightness,1.04)) contrast(1.01)";
    const WL_SHEEN_LIGHT = "linear-gradient(180deg,rgba(255,255,255,.10) 0%,rgba(255,255,255,.03) 38%,rgba(255,255,255,.05) 100%)";
    const WL_SHEEN_DARK = "linear-gradient(180deg,rgba(255,255,255,.07) 0%,rgba(255,255,255,.02) 38%,rgba(255,255,255,.03) 100%)";
    const WL_SHADOW = "inset 0 1px 0 rgba(255,255,255,.22),inset 0 0 0 1px rgba(255,255,255,.06),0 24px 80px rgba(0,7,18,.35)";



    // ══════════════════════════════════════════════════════════════════════════
    //  ④i 凝胶按压（r54）：触发按钮「按扁 → 回弹」，配合经典弹簧入场
    //   用户 2026-10-25：「移除现有的两滴分离效果吧，把凝胶按压的效果增加到原有的
    //   经典弹簧动效上」⇒ r52/r53 的两滴分离（液态档、goo 等值线、覆盖层）整段删除，
    //   只保留按钮这一下按压反馈。
    //   · 只对「小按钮（≤480×140、宽 ≥24）触发的近距菜单」生效；提示/hover/slide/
    //     carry（连贯气泡）不按 —— 它们不是「点开一个菜单」的语义。
    //   · 时长跟弹簧 response 同一条时间线（默认 ≈300ms），与面板入场同步感更强。
    //   · reduce-motion / 流式降级（busyNow）直接跳过；连点时同一代按压不叠加。
    //   · 不碰面板几何（面板仍由 ② 的 clip+tf 弹簧负责），也不建任何额外层。
    // ══════════════════════════════════════════════════════════════════════════
    let gelPressCount = 0;

    function gelPress(ae, kind, ar) {
      try {
        if (!ae || !ae.animate || !cfg.on || !cfg.spring) return false;
        if (kind !== KIND_MENU) return false;
        if (reduceOn() || busyNow()) return false;
        const tag = String(ae.tagName || "").toUpperCase();
        if (tag !== "BUTTON" && tag !== "A" && ae.getAttribute("role") !== "button") return false;
        // r114：用 mark() 已经量好的锚点矩形，别在这里再读一次布局。
        //   材质开时，前面的行内样式刚写完，这次 getBoundingClientRect 会强制
        //   整页样式重算（实测占单次 mark 的 ~78ms），动画还没开始就先卡一帧。
        const r = ar || ae.getBoundingClientRect();
        if (r.width > 480 || r.height > 140 || r.width < 24) return false;
        if (ae.hasAttribute("data-dshm-gel")) return false;     // 连点：不叠加
        const dur = Math.round(Math.max(200, Math.min(360, springCurve(cfg.response, cfg.damping, 48).durationMs * 0.7)));
        ae.setAttribute("data-dshm-gel", "");
        const a = ae.animate([
          { transform: "scale(1,1)", offset: 0 },
          { transform: "scale(1.045,.905)", offset: 0.22 },
          { transform: "scale(.978,1.028)", offset: 0.58 },
          { transform: "scale(1,1)", offset: 1 }
        ], { duration: dur, easing: "linear" });
        const done = () => { try { ae.removeAttribute("data-dshm-gel"); } catch (e) { } };
        try { a.onfinish = done; a.oncancel = done; } catch (e) { }
        try { setTimeout(done, dur + 400); } catch (e) { }
        gelPressCount++;
        return true;
      } catch (e) { return false; }
    }

    // ── ⑨b 设置页 UI：样式（r55）────────────────────────────────────────────
    //  参考 dsh-cost-meter「显示」页的版式语言：标题 + 分段页签 + 左预览/右检查器
    //  + 底部折叠的高级设置。全部只吃 DSH 主题 token，暗色/亮色都成立。
    //  ⚠ 这套类名（dshm-set-*）只服务设置页，不匹配任何宿主元素；容器查询挂在 .dshm-set
    //    上（设置窗内容区实测 564px 宽，左右两栏 + 窄屏自动上下堆叠）。
    function settingsCss() {
      return `
.dshm-set{--dshm-set-accent:var(--dsw-alias-state-business-primary,#4d6bfe);--dshm-set-accent-soft:color-mix(in srgb,var(--dshm-set-accent) 14%,transparent);--dshm-set-line:var(--dsw-alias-border-l3,rgba(127,127,127,.22));--dshm-set-line-soft:var(--dsw-alias-border-l1,rgba(127,127,127,.14));--dshm-set-card:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08)));--dshm-set-raise:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 78%,transparent);--dshm-set-warn:var(--dsw-alias-state-warning-primary,#f0b232);position:relative;container:dshm-set / inline-size;display:flex;flex-direction:column;color:var(--dsw-alias-label-primary,#f5f6f7);font-size:13px;line-height:1.6;padding:2px 0 8px;-webkit-font-smoothing:antialiased}
.dshm-set *{box-sizing:border-box}
.dshm-set-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin:0 0 10px}
.dshm-set-head-main{min-width:0}
.dshm-set-head h3{margin:0 0 4px;font-size:16px;font-weight:600;line-height:1.35;letter-spacing:.01em}
.dshm-set-head p{margin:0;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-secondary,#cfd3d6);max-width:440px}
.dshm-set-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 16px}
.dshm-set-chip{display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 8px;border-radius:7px;border:1px solid var(--dshm-set-line-soft);background:var(--dshm-set-card);color:var(--dsw-alias-label-secondary,#cfd3d6);font-size:11px;line-height:1;white-space:nowrap}
.dshm-set-chip i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-chip-live i{background:var(--dshm-set-accent);box-shadow:0 0 0 3px var(--dshm-set-accent-soft)}
.dshm-set-chip-warn{color:var(--dshm-set-warn);border-color:color-mix(in srgb,var(--dshm-set-warn) 40%,transparent)}
.dshm-set-banner{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:0 0 14px;padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--dshm-set-warn) 42%,transparent);background:color-mix(in srgb,var(--dshm-set-warn) 9%,transparent);font-size:12px;line-height:1.6}
.dshm-set-banner b{display:block;margin:0 0 2px;font-weight:600}
.dshm-set-banner p{margin:0;font-size:11px;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-banner .dshm-set-switch{flex:0 0 auto;gap:8px;justify-content:flex-end}
.dshm-set-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 12px}
.dshm-set-tabs{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--dshm-set-card);border:1px solid var(--dshm-set-line-soft)}
.dshm-set-tabs button{appearance:none;-webkit-appearance:none;border:0;border-radius:7px;padding:0 14px;height:28px;background:transparent;color:var(--dsw-alias-label-secondary,#cfd3d6);font:inherit;font-size:12px;line-height:1;cursor:pointer;transition:background .16s ease,color .16s ease}
.dshm-set-tabs button:hover{color:var(--dsw-alias-label-primary,#f5f6f7);background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06))}
.dshm-set-tabs button[aria-selected=true]{background:var(--dshm-set-accent-soft);color:var(--dsw-alias-label-primary,#f5f6f7);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dshm-set-accent) 46%,transparent)}
.dshm-set-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#cfd3d6);cursor:pointer;user-select:none}
.dshm-set-check input{width:14px;height:14px;margin:0;accent-color:var(--dshm-set-accent);cursor:pointer}
.dshm-set-main{display:grid;grid-template-columns:minmax(0,1fr) clamp(210px,38cqi,248px);gap:18px;align-items:start;margin:0 0 2px}
.dshm-set-scene{display:flex;flex-direction:column;gap:10px;min-width:0;padding:12px 12px 10px;border-radius:14px;background:var(--dshm-set-card);border:1px solid var(--dshm-set-line-soft)}
.dshm-set-scene-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-scene-head b{font-weight:500;font-size:11px;color:var(--dsw-alias-label-secondary,#cfd3d6);letter-spacing:.02em}
.dshm-set-scene-head span{font-variant-numeric:tabular-nums}
.dshm-set-stage{position:relative;height:252px;border-radius:10px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:radial-gradient(130% 90% at 50% -10%,color-mix(in srgb,var(--dshm-set-accent) 18%,transparent),transparent 68%),radial-gradient(90% 70% at 18% 110%,color-mix(in srgb,var(--dshm-set-accent) 8%,transparent),transparent 70%),color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 34%,transparent);box-shadow:inset 0 0 0 1px var(--dshm-set-line-soft)}
.dshm-set-scene-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dshm-set-hint{margin-left:auto;text-align:right;font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--dshm-set-line);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 46%,transparent);color:var(--dsw-alias-label-primary,#f5f6f7);font:inherit;font-size:12px;line-height:1;cursor:pointer;transition:background .15s ease,border-color .15s ease}
.dshm-set-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06));border-color:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 48%,var(--dshm-set-line))}
.dshm-set-btn:active{transform:translateY(1px)}
.dshm-set-btn:disabled{opacity:.45;cursor:default;transform:none}
.dshm-set-btn-sm{height:26px;padding:0 9px;border-radius:7px;font-size:11px}
.dshm-set-near{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:12px;width:100%;height:100%;padding:12px}
.dshm-set-specimen{position:relative;display:flex;align-items:center;justify-content:center;width:264px;max-width:100%;height:104px;border-radius:10px;border:1px dashed color-mix(in srgb,var(--dshm-set-accent) 34%,transparent);cursor:pointer;transition:border-color .16s ease,background .16s ease}
.dshm-set-specimen:hover{border-color:color-mix(in srgb,var(--dshm-set-accent) 66%,transparent);background:var(--dshm-set-accent-soft)}
.dshm-set-spec-tag{position:absolute;right:0;top:-19px;padding:0 6px;border-radius:5px;background:var(--dshm-set-raise);color:var(--dshm-set-accent);font-style:normal;font-size:10px;line-height:16px;white-space:nowrap;box-shadow:0 1px 10px rgba(0,0,0,.16);pointer-events:none}
.dshm-set .dshm-pv.dshm-set-pop{position:relative;display:flex;flex-direction:column;justify-content:center;width:248px;height:88px;max-width:100%;border-radius:18px;overflow:hidden;background-color:var(--dsw-menu-surface-fill,#43454a73);background-image:linear-gradient(180deg,rgba(255,255,255,.06),transparent 46%);border:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.16));box-shadow:var(--dsw-elevation-panel,0 14px 40px rgba(0,0,0,.3)),inset 0 1px 0 rgba(255,255,255,.08);backdrop-filter:blur(20px) saturate(1.5);-webkit-backdrop-filter:blur(20px) saturate(1.5)}
.dshm-set-menu-row{display:flex;align-items:center;justify-content:space-between;gap:8px;height:44px;padding:0 14px;font-size:12px;color:var(--dsw-alias-label-primary,#f5f6f7)}
.dshm-set-menu-row+.dshm-set-menu-row{border-top:1px solid var(--dshm-set-line-soft)}
.dshm-set-menu-row>span{display:flex;align-items:center;gap:7px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshm-set-menu-row em{flex:none;font-style:normal;font-size:10px;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-menu-row svg{flex:none;color:var(--dshm-set-accent)}
.dshm-set-composer{display:flex;flex-direction:column;gap:8px;width:min(100%,310px);padding:9px 11px 8px;border-radius:20px;background:color-mix(in srgb,var(--dsw-specific-input-major,#273a5f) 74%,var(--dsw-menu-surface-fill,#43454a73));border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.22));box-shadow:0 10px 28px rgba(0,0,0,.16),inset 0 1px 0 rgba(255,255,255,.06)}
.dshm-set-composer-line{display:flex;align-items:center;min-height:22px;font-size:12px;color:var(--dsw-alias-label-caption,var(--dsw-alias-label-tertiary,#adb2b8))}
.dshm-set-composer-row{display:flex;align-items:center;gap:7px}
.dshm-set-composer-plus{display:grid;place-items:center;flex:none;width:22px;height:22px;border-radius:50%;background:var(--dsw-alias-bg-layer-3,rgba(127,127,127,.2));color:var(--dsw-alias-label-secondary,#cfd3d6);font-size:14px;line-height:1}
.dshm-set-composer-trigger{display:inline-flex;align-items:center;gap:3px;height:22px;padding:0 8px;border-radius:11px;background:var(--dsw-alias-bg-layer-3,rgba(127,127,127,.2));color:var(--dsw-alias-label-secondary,#cfd3d6);font-size:11px;white-space:nowrap}
.dshm-set-composer-trigger u{text-decoration:none;font-size:8px;opacity:.75;transform:translateY(1px)}
.dshm-set-composer-send{display:grid;place-items:center;margin-left:auto;flex:none;width:24px;height:24px;border-radius:50%;background:color-mix(in srgb,var(--dshm-set-accent) 72%,transparent);color:var(--dsw-alias-label-inverse,#fff);font-size:12px;line-height:1}
.dshm-set-far{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:100%;padding:16px;cursor:pointer}
.dshm-set-far:before{content:"";position:absolute;inset:0;background:radial-gradient(80% 70% at 50% 40%,rgba(0,0,0,.18),rgba(0,0,0,.34));opacity:.85}
.dshm-set-far-dialog{position:relative;display:flex;flex-direction:column;gap:12px;width:min(300px,100%);padding:14px 16px 15px;border-radius:16px;background-color:var(--dsw-menu-surface-fill,#43454a73);background-image:linear-gradient(180deg,rgba(255,255,255,.06),transparent 46%);border:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.16));box-shadow:var(--dsw-elevation-panel,0 24px 70px rgba(0,0,0,.4)),inset 0 1px 0 rgba(255,255,255,.08);backdrop-filter:blur(22px) saturate(1.5);-webkit-backdrop-filter:blur(22px) saturate(1.5)}
.dshm-set-far-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px;font-weight:600}
.dshm-set-far-x{font-style:normal;font-size:11px;line-height:1;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-far-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:26px;padding-top:9px;border-top:1px solid var(--dshm-set-line-soft);font-size:11px;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-far-row:first-of-type{padding-top:0;border-top:0}
.dshm-set-skel{display:inline-block;height:6px;border-radius:3px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 30%,transparent)}
.dshm-set-skel-pill{width:56px;height:22px;border-radius:11px;background:color-mix(in srgb,var(--dshm-set-accent) 46%,transparent)}
.dshm-set-far-actions{display:flex;justify-content:flex-end;gap:8px;padding-top:2px}
.dshm-set-hover{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;width:100%;height:100%;padding:18px}
.dshm-set-hover-bubble{position:relative;display:flex;align-items:center;gap:8px;max-width:100%;padding:8px 12px;border-radius:12px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-primary,#f5f6f7);cursor:pointer;background-color:var(--dsw-menu-surface-fill,#43454a73);background-image:linear-gradient(180deg,rgba(255,255,255,.06),transparent 46%);border:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.16));box-shadow:var(--dsw-elevation-panel,0 12px 34px rgba(0,0,0,.32)),inset 0 1px 0 rgba(255,255,255,.08);backdrop-filter:blur(18px) saturate(1.5);-webkit-backdrop-filter:blur(18px) saturate(1.5)}
.dshm-set-hover-bubble:after{content:"";position:absolute;left:50%;bottom:-5px;width:9px;height:9px;margin-left:-4.5px;transform:rotate(45deg);background:inherit;border-right:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.16));border-bottom:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.16))}
.dshm-set-hover-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dshm-set-accent);box-shadow:0 0 0 3px var(--dshm-set-accent-soft)}
.dshm-set-hover-bubble em{font-style:normal;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-hover-target{display:inline-flex;align-items:center;gap:8px;padding:7px 11px;border-radius:9px;border:1px dashed color-mix(in srgb,var(--dshm-set-accent) 52%,transparent);background:color-mix(in srgb,var(--dsw-menu-surface-fill,#43454a73) 62%,transparent);font-size:11px;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-hover-avatar{flex:none;width:18px;height:18px;border-radius:50%;background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 28%,transparent)}
.dshm-set-heat{display:grid;grid-template-columns:repeat(13,1fr);gap:4px;width:min(100%,208px);margin-top:-2px}
.dshm-set-heat i{display:block;aspect-ratio:1;border-radius:3px;background:var(--dshm-set-accent)}
.dshm-set-hover-target em{font-style:normal;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-inspector{min-width:0;padding:2px 0 4px 16px;border-left:1px solid var(--dshm-set-line-soft);font-size:12px}
.dshm-set-insp-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#f5f6f7)}
.dshm-set-insp-head em{font-style:normal;font-weight:400;font-size:10px;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-group{display:flex;flex-direction:column;gap:9px;margin:0 0 12px}
.dshm-set-group-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 7px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-group-h em{font-style:normal;font-weight:400;font-size:10px;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-divider{height:1px;margin:13px 0;background:var(--dshm-set-line-soft)}
.dshm-set-note{margin:0;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-switch{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:26px;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-primary,#f5f6f7);cursor:pointer;user-select:none}
.dshm-set-switch>span{flex:1;min-width:0}
.dshm-set-switch input{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:34px;height:20px;margin:0;padding:0;border-radius:20px;border:1px solid var(--dsw-alias-border-l2,rgba(127,127,127,.24));background:var(--dsw-alias-bg-layer-3,rgba(127,127,127,.2));cursor:pointer;transition:background .16s ease,border-color .16s ease}
.dshm-set-switch input:before{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-secondary,#cfd3d6);transition:transform .16s ease,background .16s ease}
.dshm-set-switch input:checked{background:var(--dshm-set-accent);border-color:color-mix(in srgb,var(--dshm-set-accent) 80%,#fff)}
.dshm-set-switch input:checked:before{background:#fff;transform:translateX(14px)}
.dshm-set-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.dshm-set-field-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-field-head b{font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary,#f5f6f7)}
.dshm-set-range{appearance:none;-webkit-appearance:none;width:100%;height:18px;margin:0;background:transparent;cursor:pointer}
.dshm-set-range::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(to right,var(--dshm-set-accent) 0,var(--dshm-set-accent) var(--dshm-set-pct,50%),color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 24%,transparent) var(--dshm-set-pct,50%),color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 24%,transparent) 100%)}
.dshm-set-range::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:12px;height:12px;margin-top:-4px;border-radius:50%;background:var(--dsw-alias-label-primary,#fff);border:1px solid color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 45%,transparent);box-shadow:0 1px 4px rgba(0,0,0,.35);transition:transform .12s ease}
.dshm-set-range:hover::-webkit-slider-thumb{transform:scale(1.08)}
.dshm-set-range::-moz-range-track{height:4px;border-radius:2px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 24%,transparent)}
.dshm-set-range::-moz-range-progress{height:4px;border-radius:2px;background:var(--dshm-set-accent)}
.dshm-set-range::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:var(--dsw-alias-label-primary,#fff)}
.dshm-set-selectwrap{position:relative;min-width:0}
.dshm-set-select{width:100%;height:30px;padding:0 26px 0 9px;border-radius:8px;border:1px solid var(--dshm-set-line);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 52%,transparent);color:var(--dsw-alias-label-primary,#f5f6f7);font:inherit;font-size:12px;line-height:1;cursor:pointer;appearance:none;-webkit-appearance:none}
.dshm-set-select option{background:var(--dsw-alias-bg-layer-2,#1a1d24);color:var(--dsw-alias-label-primary,#f5f6f7)}
.dshm-set-selectwrap:after{content:"";position:absolute;right:11px;top:50%;width:6px;height:6px;margin-top:-4px;border-right:1.5px solid var(--dsw-alias-label-secondary,#cfd3d6);border-bottom:1.5px solid var(--dsw-alias-label-secondary,#cfd3d6);transform:rotate(45deg);opacity:.55;pointer-events:none}
.dshm-set-presets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.dshm-set-preset{display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:5px;border-radius:9px;border:1px solid var(--dshm-set-line);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 40%,transparent);color:var(--dsw-alias-label-secondary,#cfd3d6);font:inherit;font-size:11px;line-height:1.4;cursor:pointer;transition:border-color .15s ease,background .15s ease,color .15s ease}
.dshm-set-preset:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.06));border-color:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 45%,var(--dshm-set-line))}
.dshm-set-preset[aria-pressed=true]{border-color:var(--dshm-set-accent);background:var(--dshm-set-accent-soft);color:var(--dsw-alias-label-primary,#f5f6f7);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dshm-set-accent) 60%,transparent)}
.dshm-set-preset-thumb{position:relative;display:block;height:46px;border-radius:6px;overflow:hidden;background:linear-gradient(165deg,color-mix(in srgb,var(--dsw-alias-bg-layer-3,#ffffff12) 92%,transparent),color-mix(in srgb,var(--dsw-alias-bg-layer-1,#ffffff08) 92%,transparent))}
.dshm-set-preset-thumb i{position:absolute;display:block;height:4px;border-radius:2px;background:color-mix(in srgb,var(--dsw-alias-label-tertiary,#adb2b8) 30%,transparent)}
.dshm-set-preset-thumb i:nth-child(1){left:8px;right:34px;top:8px}
.dshm-set-preset-thumb i:nth-child(2){left:8px;right:18px;top:16px}
.dshm-set-preset-thumb i:nth-child(3){left:50%;bottom:5px;width:40%;height:13px;transform:translateX(-50%);border-radius:7px;background:color-mix(in srgb,var(--dshm-set-accent) 52%,transparent);box-shadow:0 2px 8px rgba(0,0,0,.18)}
.dshm-set-preset[data-p=soft] .dshm-set-preset-thumb i:nth-child(3){width:30%;height:10px;border-radius:5px}
.dshm-set-preset[data-p=bouncy] .dshm-set-preset-thumb i:nth-child(3){bottom:3px;width:46%;height:15px;border-radius:8px}
.dshm-set-preset[data-p=snappy] .dshm-set-preset-thumb i:nth-child(3){width:24%;height:9px;border-radius:5px}
.dshm-set-preset>span:last-child{display:block;text-align:center;white-space:nowrap}
.dshm-set-spec{display:flex;flex-direction:column;margin:0 0 12px;padding:2px 10px;border-radius:9px;border:1px solid var(--dshm-set-line-soft);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 38%,transparent)}
.dshm-set-spec-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:27px;font-size:11px;border-top:1px solid var(--dshm-set-line-soft)}
.dshm-set-spec-row:first-child{border-top:0}
.dshm-set-spec-row span{color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-spec-row b{font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set-fold{margin-top:14px;border-radius:12px;border:1px solid var(--dshm-set-line-soft);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 22%,transparent)}
.dshm-set-fold>summary{display:flex;align-items:baseline;gap:10px;padding:10px 14px;cursor:pointer;list-style:none;font-size:12px;font-weight:600}
.dshm-set-fold>summary::-webkit-details-marker{display:none}
.dshm-set-fold>summary:after{content:"";margin-left:auto;width:6px;height:6px;border-right:1.5px solid var(--dsw-alias-label-secondary,#cfd3d6);border-bottom:1.5px solid var(--dsw-alias-label-secondary,#cfd3d6);transform:rotate(45deg);opacity:.55;transition:transform .18s ease}
.dshm-set-fold[open]>summary:after{transform:rotate(225deg)}
.dshm-set-fold>summary em{font-style:normal;font-weight:400;font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-fold .dshm-set-geometry{margin-top:0;border:0;background:none;padding-top:0}
.dshm-set-geometry{margin-top:14px;padding:12px 14px 14px;border-radius:12px;border:1px solid var(--dshm-set-line-soft);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 22%,transparent)}
.dshm-set-geometry-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 0 10px}
.dshm-set-geometry-head .dshm-set-group-h{margin:0}
.dshm-set-geo-hint{font-size:10px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-geo-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px 16px;margin-top:12px}
.dshm-set-group-h b{font-weight:600}
.dshm-set-general{margin-top:14px;padding:0 14px;border-radius:12px;border:1px solid var(--dshm-set-line);background:color-mix(in srgb,var(--dsw-alias-bg-base,#0d1524) 26%,transparent)}
.dshm-set-general>summary{display:flex;align-items:center;gap:7px;padding:11px 0;font-size:12px;font-weight:500;color:var(--dsw-alias-label-primary,#f5f6f7);cursor:pointer;list-style:none;user-select:none}
.dshm-set-general>summary::-webkit-details-marker{display:none}
.dshm-set-general>summary:before{content:"";flex:none;width:0;height:0;border-left:5px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent;opacity:.6;transition:transform .16s ease}
.dshm-set-general[open]>summary:before{transform:rotate(90deg)}
.dshm-set-general>summary span{font-weight:400;font-size:11px;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-general-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px 18px;padding:2px 0 14px}
.dshm-set-general-grid .dshm-set-switch{min-height:24px}
.dshm-set-general-note{grid-column:1/-1;margin:-2px 0 0;font-size:10px;line-height:1.55;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-actions{display:flex;flex-wrap:wrap;gap:8px;padding:0 0 14px}
.dshm-set-refract{padding:10px 0 2px;border-top:1px solid var(--dshm-set-line-soft)}
.dshm-set-diag{padding:9px 0 11px;border-top:1px solid var(--dshm-set-line-soft);font-size:10px;line-height:1.65;color:var(--dsw-alias-label-tertiary,#adb2b8)}
.dshm-set-diag>summary{display:flex;align-items:center;gap:6px;padding:3px 0;font-size:11px;color:var(--dsw-alias-label-secondary,#cfd3d6);cursor:pointer;list-style:none;user-select:none}
.dshm-set-diag>summary::-webkit-details-marker{display:none}
.dshm-set-diag>summary:before{content:"\\203a";display:inline-block;line-height:1;transition:transform .16s ease}
.dshm-set-diag[open]>summary:before{transform:rotate(90deg)}
.dshm-set-diag p{margin:3px 0 0;word-break:break-word}
.dshm-set-diag b{font-weight:500;color:var(--dsw-alias-label-secondary,#cfd3d6)}
.dshm-set :is(button,select,input):focus-visible,.dshm-set summary:focus-visible{outline:2px solid var(--dshm-set-accent);outline-offset:2px}
@keyframes dshm-set-far-in{from{opacity:0;transform:translate3d(0,60px,0)}to{opacity:1;transform:none}}
@keyframes dshm-set-tip-in{from{opacity:0;transform:translate3d(0,6px,0) scale(.94);clip-path:inset(34% 20% 4% 20% round 12px)}to{opacity:1;transform:none;clip-path:inset(0 0 0 0 round 12px)}}
@keyframes dshm-set-veil-in{from{opacity:0}to{opacity:1}}
html[${ATTR_ON}] .dshm-set-far-dialog[data-play]{animation:dshm-set-far-in var(--dshm-set-dur,280ms) cubic-bezier(.32,.72,0,1) both}
html[${ATTR_ON}] .dshm-set-hover-bubble[data-play]{animation:dshm-set-tip-in var(--dshm-set-dur,204ms) cubic-bezier(.22,1.12,.3,1) both}
@container dshm-set (max-width:540px){
.dshm-set-inspector{padding:14px 0 0;border-left:0;border-top:1px solid var(--dshm-set-line-soft)}
.dshm-set-general-grid{grid-template-columns:minmax(0,1fr)}
.dshm-set-geo-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@container dshm-set (max-width:470px){
.dshm-set-head{flex-direction:column;align-items:stretch;gap:10px}
.dshm-set-head p{max-width:none}
.dshm-set-head>.dshm-set-btn{align-self:flex-start}
.dshm-set-presets{grid-template-columns:repeat(2,minmax(0,1fr))}
.dshm-set-stage{height:236px}
}
@container dshm-set (max-width:360px){
.dshm-set-tabs button{padding:0 10px}
.dshm-set-specimen{height:104px}
.dshm-set-geo-grid{grid-template-columns:minmax(0,1fr)}
}
`;
    }

    function buildCss() {
      const matWindow = cfg.mat === "window";
      const S = springCurve(cfg.response, cfg.damping, 48);
      // ⚠ 几何 = **真实 rect morph**（clip-path inset 从锚点处的小圆长成整块面板），不是 uniform scale。
      //   依据：从 Apple WWDC25 官方演示逐帧提取 —— 文字从不被缩放、圆角独立插值（见
      //   docs/ios26-liquid-glass-motion-research.md §3）。用 clip-path 还有个额外好处：
      //   起始裁剪盒很小 ⇒ **内容天然被延迟显露**，与实测「前 230ms 读不到文字」一致，不需要额外 stagger。
      //   ⚠ 已实测（probes/motion-clip-test.mjs）：clip-path **不会**裁掉元素自身的 backdrop-filter
      //     （圆内玻璃照常、圆外是裸背景）；但**会**裁掉外阴影 —— 靠 fill-mode:backwards
      //     在动画结束后整体撤掉 clip-path，阴影随即回来。阴影「不实时」的问题由代理元素解决（见 ①b）。
      //
      // ⚠⚠ 两条动画、两条不同的缓动（2026-09-13 第四轮定稿，别合并回去）：
      //    · `dshm-glass-tf`（transform）用**带过冲**的弹簧 ⇒ scale/translate 会冲过 1 再弹回来，
      //      这就是用户要的「q 弹」。
      //    · `dshm-glass-clip`（clip-path）用**截顶到 1** 的同一条弹簧。原因：clip 的过冲伸到
      //      盒子外、视觉上什么都没有；但弹簧随后会**欠冲**（<1），那一刻裁剪盒又缩回盒内，
      //      把面板自己的外阴影一闪一闪地露出来。截顶后 clip 单调收拢到 0，不再有这种闪。
      const Sclip = springCurve(cfg.response, cfg.damping, 48, true);
      animDurMs = S.durationMs;   // 预算的兜底释放定时器与面板动画同一条弹簧
      const kf = cfg.spring
        ? "@keyframes dshm-glass-clip{"
        + "from{clip-path:inset(var(--dshm-ci-top) var(--dshm-ci-right) var(--dshm-ci-bottom) var(--dshm-ci-left) round var(--dshm-ci-r0))}"
        + "to{clip-path:inset(0 0 0 0 round var(--dshm-r1))}}"
        // r58：`var(--dshm-tf-base,translateZ(0))` = 作者（宿主 CSS module）的定位变换，作为
        //   **最外层前缀**与我们的 delta 复合（CSS transform 列表最左侧最外层 ⇒ 等价于
        //   「在作者的坐标系里做动画」）。不写前缀时宿主 Tooltip 的 `translate(-50%,-100%)`
        //   会被整条替换掉 ⇒ 动画期间气泡错位、结束瞬间闪现到最终位置（用户 2026-10-27 报的 bug）。
        //   ⚠ 兜底必须是恒等 `translateZ(0)`、不能是空/`none`：空值让整条声明 invalid ⇒ transform
        //     掉回 none；`none` 也不能和后面的函数拼在一条列表里（none 只能单独出现）。
        + "@keyframes dshm-glass-tf{"
        + "from{transform:var(--dshm-tf-base,translateZ(0)) translate3d(var(--dshm-dx,0px),var(--dshm-dy,0px),0) scale(var(--dshm-sx,1),var(--dshm-sy,1))}"
        + "to{transform:var(--dshm-tf-base,translateZ(0)) translate3d(0,0,0) scale(1,1)}}"
        // r106：nomorph 档只淡入，不写 transform。旧版带 `var(--dshm-tf-base) scale(.96)`，
        //   而 baseTransformOf 对含旋转/缩放的作者 transform 返回 null ⇒ 兜底 translateZ(0)
        //   反而把作者定位整条覆盖 = nomorph 本来要避免的跳位。
        + "@keyframes dshm-glass-fade{from{opacity:0}to{opacity:1}}"
        // ⚠ 阴影代理**没有** CSS 关键帧了（第六轮）：它的动画是逐帧烘焙的 WAAPI 序列，
        //   因为「可见轮廓」是 transform×clip 两条曲线的乘积，一条 CSS 缓动表达不了。
        //   见 shadeKeyframes()。
        : "";   // r29：非 spring 档不再定义死代码 dshm-glass-in —— 规则改走 veil 覆盖，见下方


      let css = "";

      if (cfg.tokens) {
        // 这三个 token 在主题里是**空值** ⇒ 任何 var(--ds-ease-out) 引用都会让整条声明失效。
        css += ":root{--ds-transition-duration-normal:.2s;--ds-ease-out:cubic-bezier(.16,1,.3,1);--ds-ease-in:cubic-bezier(.4,0,1,1)}";
      }

      // ── ⓵ 远距弹窗：面板浮出（纯位移，不淡入淡出）──
      //
      // ⚠⚠ 三条血泪约束（2026-09-13 实机翻车后定稿，改之前先读完）
      //  ① 绝不给定为祖先的 overlay 加任何动画。设置窗的面板带 backdrop-filter
      //     （wallpaper 的玻璃），而它的祖先 [role="presentation"] 就是遮罩层；
      //     给祖先加 opacity/transform 动画会让它成为 **Backdrop Root**，
      //     面板的 backdrop-filter 随即采不到背景 ⇒ 整片玻璃消失。
      //  ② 用 `backwards`，不要用 `both`/`forwards`。both/forwards 让动画**永远处于
      //     「在效」状态**，transform 一直挂在元素上，包含块被永久固化。
      //  ③ 不用 `:has()`。后代匹配的 :has() 在每次 DOM 变更时都要重算，流式会话下
      //     代价极高。这里用结构选择器 [role="presentation"] > [role="dialog"]。
      // 整条包 :where() ⇒ 特异性 0 ⇒ 第三方弹窗自带动效都能盖过我们。
      // 运动规格照抄 fish-term（components/GuideOverlay.ets）：cubic-bezier(.32,.72,0,1)、
      // translateY(60px)、280ms，**没有 scale**。
      css += "@keyframes dshm-veil-in{from{opacity:0}to{opacity:1}}";
      // r106：走独立 `translate` 属性而不是 transform 关键帧。宿主常用 transform 做居中
      //   （translate(-50%,-50%)），整条替换会让弹窗在 280ms 里跳到静态位置、结束再闪回。
      //   translate 与 transform 叠加生效（收窄逻辑 r19 起就是这么用的），纯平移的观感不变。
      css += "@keyframes dshm-far-in{from{translate:0 60px}to{translate:0 0}}";
      css += ":where(html[" + ATTR_FAR + "] [role=\"presentation\"] > [role=\"dialog\"])"
        + "{animation:dshm-far-in .28s var(--dshm-ease,cubic-bezier(.32,.72,0,1)) backwards}";
      // r34：宿主也有「直挂 body 的 [role=dialog][aria-modal]」（提示词增强、确认框等，没有
      // [role=presentation] 遮罩父层），此前完全没有入场动画（硬弹）⇒ 用户说弹窗质感没被统一。
      css += ":where(html[" + ATTR_FAR + "] :is([role=\"dialog\"][aria-modal=\"true\"], dialog:modal):not([data-dshm-zoom]))"
        + "{animation:dshm-far-in .28s var(--dshm-ease,cubic-bezier(.32,.72,0,1)) backwards}";
      // ⚠ 设置面板是 800×800 + wallpaper 的 backdrop-filter + 一整个重子树，位移它会拖垮帧率。
      //   实测（6 轮 × 每次开窗，关掉侧栏 dot 动画以隔离，probes/motion-settings-perf.mjs）：
      //     完全不动画 45fps / 现状 translateY(60) 280ms 11fps / 只动 opacity 18fps
      //     / +contain:paint 21fps / +面板去模糊 24fps / 位移缩到 16px 20fps
      //   ⇒ contain:paint 是唯一「零观感代价」的有效手段：把重绘限制在 dialog 内部、不往外逃逸。
      //   ⚠ 它同时会把溢出 dialog 盒子的后代裁掉 ⇒ **只在动画进行的那 280ms 内开启**，
      //     由 animationstart / animationend 驱动 html[data-dshm-anim]（见 mount，含 420ms 兜底）。
      //   ⚠ fish-term 那边不卡不是因为它做对了什么：它的设置面板是**不透明纯色**
      //     （backgroundColor: bgSurface）+ 系统原生 bindSheet(CenterType)，由窗口合成器合成，
      //     压根不花 Web 渲染器的钱。DSH 这块是实时毛玻璃 + 重子树，能做的是**把重绘范围关小**。
      css += "html[" + ATTR_ANIM + "] :where([role=\"presentation\"] > [role=\"dialog\"]){contain:paint}";

      // ── ⓵b 设置窗的「页面外背景遮罩」：r60 恢复（用户 2026-10-28 要求加回）──
      //   历史：2026-09-13 用户曾要求移除 —— 那层遮罩**不是**设置面板自己的 box-shadow，
      //   而是 shell 画的兄弟节点 `div.VOzbGW_mask`：`background:rgba(0,0,0,.24)`
      //   + `backdrop-filter:blur(2px)`，铺满整个视口（1600×913、cover=1），只在设置窗打开时存在：
      //     [role=presentation].VOzbGW_overlay
      //       ├ div.VOzbGW_mask     ← 就是它
      //       └ div.VOzbGW_panel[role=dialog]
      //   当时用下面三条 `!important`（背景透明 + 去 backdrop-filter）把它藏掉了。
      //   ⚠ r60 起**整条删除**：不再覆盖，遮罩回到宿主 / wallpaper 的默认配方
      //     （`--dsw-alias-bg-mask-1` 底色 + `--dsw-mask-blur` 模糊，wallpaper 在场时会被它改写成
      //      玻璃同源 blur）。面板自己那圈 `0 24px 80px rgba(0,7,18,.35)` 一直没动。
      //   要再藏遮罩请加回历史规则，别再动宿主 mask 变量（glass-patch 明确不动它们）。

      // ── ⓶ 近距弹窗：玻璃 + 弹簧 ──
      css += "html[" + ATTR_ON + "]{--dshm-ease:cubic-bezier(.32,.72,0,1);--dshm-from:" + (+cfg.from || 0.86) + "}";
      // r105：材质总闸关闭（默认）⇒ 下面整段材质都不发射，只留动效。
      if (cfg.material) {
        css += "html[" + ATTR_ON + "]{--dshm-alpha-gain:" + (+cfg.alphaGain || 1) + "}";
        css += "html[" + ATTR_ON + "]{--dshm-glass-tint:250 251 253}";
        css += "html[" + ATTR_ON + "] body[data-ds-dark-theme]{--dshm-glass-tint:22 26 34}";
        // r111：镜面边缘光是元素自己的 background-image（见 ②b / ios26Paint），
        //   尺寸必须铺满整块玻璃；属性由 mark() 打、unmark() 摘。
        css += "html[" + ATTR_ON + "] [data-dshm-ios26],html[" + ATTR_ON + "] [data-dshm-ios26-composer]{background-size:100% 100%!important;background-repeat:no-repeat!important;background-origin:border-box!important;background-clip:border-box!important}";

        if (matWindow) {
          // 材质 = wallpaper「设置窗口」的配方原样（含高光/内描边/扩散阴影），只把选择器换成我们的标记。
          // ⚠ 2026-10-21：去掉 NOT_COVERED —— r23 的 window 档 100% 命中自己的否定名单
          //   （近距族全带 role / data-trigger-menu / *-tip），那条规则**从未生效过**，
          //   用户看到的仍是 inherit 那杯玻璃。这一档要成立就必须真的压过 glass-patch ❷
          //   （其规则无 !important，所以这里的 !important 稳赢）。
          css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "]{"
            + "background-color:" + WL_BG_LIGHT + "!important;"
            + "background-image:" + WL_SHEEN_LIGHT + "!important;"
            + "-webkit-backdrop-filter:" + WL_BF + "!important;"
            + "backdrop-filter:" + WL_BF + "!important;"
            + "box-shadow:" + WL_SHADOW + "!important}";
          css += "html[" + ATTR_ON + "] body[data-ds-dark-theme] [" + ATTR_MARK + "]{"
            + "background-color:" + WL_BG_DARK + "!important;"
            + "background-image:" + WL_SHEEN_DARK + "!important}";
        }
      }

      css += kf;

      // ── ⓷ 材质补齐（第八轮）：让「没有毛玻璃」的浮层与模型选择器逐字段同源 ──
      //   配方照抄 `dsh-glass-patch` 给菜单那一档（**同一批 token**），所以两处永远同源：
      //     backdrop-filter: blur(var(--dsp-blur)) saturate(var(--dsp-sat)) brightness(var(--dsp-bright))
      //   取值全部带兜底（`--we-*` → 硬默认），补丁不在场时也不会退化成空声明。
      //   ⚠ 只对**已被认定为近距浮层**的元素生效（`[data-dshm-glass]`），不会外溢到别处。
      if (cfg.material && cfg.mat === "inherit") {
        const GLASS_BF = "blur(var(--dsp-blur,var(--we-blur,16px)))"
          + " saturate(var(--dsp-sat,var(--we-saturate,1.8)))"
          + " brightness(var(--dsp-bright,var(--we-glass-brightness,1.04)))";
        // ── ⓷b 祖先 Backdrop Root 的解锁（第九轮）────────────────────────────────
        //   把祖先的 backdrop-filter 搬到它的 ::before 上 —— 伪元素不是任何元素的**祖先**，
        //   所以「玻璃照旧、root 消失」，被它关住的后代重新采得到页面。
        //   实测见 probes/motion-slash-blur-diag.mjs：命令面板的祖先 `uV2eYG_card` 带
        //   backdrop-filter ⇒ 面板自己的毛玻璃空转（开/关 MAE 0.8、条纹原样）；
        //   把祖先的 bf 关掉后才真正模糊（MAE 113）。
        css += "html[" + ATTR_ON + "] [data-dshm-noroot]{"
          + "-webkit-backdrop-filter:none!important;backdrop-filter:none!important}";
        css += "html[" + ATTR_ON + "] [data-dshm-noroot]::before{"
          + "content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;z-index:-1;"
          + "-webkit-backdrop-filter:var(--dshm-anc-bf)!important;backdrop-filter:var(--dshm-anc-bf)!important}";
        css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-nobf]{"
          + "-webkit-backdrop-filter:" + GLASS_BF + "!important;backdrop-filter:" + GLASS_BF + "!important}";
        if (cfg.unifySolid) {
          // 不透明底（如会话顶部子代理树 / 后台任务菜单）⇒ 换成菜单那杯玻璃：
          // 同一个底色 token + 同一条毛玻璃。不加这条「背景没有模糊」就永远修不好
          // —— 底不透明时毛玻璃再强也看不见。
          // ⚠ 2026-10-21：去掉 NOT_COVERED —— `-solid` 的用途就是给「不透明底的浮层」换玻璃，
          //   而这类浮层恰恰多是 role=button / role=tree（带 role）⇒ 旧规则带 :not([role])
          //   等于把它变成**死属性**（属性挂上了、规则永不命中）。只在标记已有该属性时生效。
          css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-solid]{"
            + "background-color:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-3))!important;"
            + "background-image:none!important;"
            + "-webkit-backdrop-filter:" + GLASS_BF + "!important;backdrop-filter:" + GLASS_BF + "!important}";
          // ── r19 撤掉：body 直系 role=button 预览卡的强制透明 ──
          //   round12 按当时要求加的纯透明（用户 2026-09-14 原话），r19 用户报
          //   「点击出现的上下文小窗、对话条目悬浮预览纯透明、没有统一玻璃」——
          //   就是这一条命中的（body 直接 portal + role=button + 被形状路径打标）。
          //   现在改回统一：这类卡走 glass-patch ❷ 的 [data-dshm-glass] 收敛
          //   （composer 同款 token/渐变/bf/阴影）。入场动画（HOVERQ/TIP 配速）
          //   与 veil 不受影响。如需恢复纯透明，把下面这块加回来即可。
          //   （规则已删除，注释保留为还原指引。）
        }
      }
      // 缓动优先用 linear() 弹簧（合成器逐帧求值，任意刷新率都连续）；
      // 老引擎不认 linear() 时整条 animation 会失效，所以先给一条 cubic-bezier 版本兜底。
      //
      // ⚠ `will-change:transform` 不是可有可无的装饰：实测（headless 软光栅、4 轮 ×184 帧）
      //   没有它时入场期间会出现 5 帧 >50ms（最大 133ms）；加上之后 >50ms 归零、
      //   最大 33ms、平均帧 19.7→17.6ms —— 效果等同于「根本不播动画」。原因是
      //   backdrop-filter 元素在动画开始时才被提升为合成层，第一帧的栅格化正好砸在
      //   动画最贵的位置上。它随 [data-dshm-glass] 出现/消失，弹窗关掉即随之回收。
      //   代价：transform 会成为 fixed 后代的包含块 —— 实测被标记的弹窗内没有任何
      //   position:fixed 后代（子菜单是独立 portal），见 probes/motion-unify-verify.mjs。
      const animClip = "dshm-glass-clip " + S.durationMs + "ms ";
      const animTf = "dshm-glass-tf " + S.durationMs + "ms ";
      const both = (e1, e2) => "animation:" + animClip + e1 + " backwards," + animTf + e2 + " backwards";
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "]{transform-origin:var(--dshm-origin,50% 100%);"
        + "will-change:transform,clip-path;" + both("cubic-bezier(.32,.72,0,1)", "cubic-bezier(.22,1.12,.3,1)") + "}";
      css += "@supports (animation-timing-function:linear(0,1)){"
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "]{" + both(Sclip.easing, S.easing) + "}}";
      // ── r51：角形状统一 ──
      //   宿主全局 `corner-shape: superellipse(1.5)`（比正圆更「方」的超椭圆角，Chrome 新特性）。
      //   dsh-motion 的 clip-path 只能用圆形圆角：动画期间角是圆的，动画结束 clip 移除后
      //   角落回超椭圆 ⇒ 用户看到「四个角突变 / 像被裁过」。这里把被接管的浮层统一成
      //   `corner-shape: round`，动画期与结束后的角形状完全一致；半径仍由 border-radius 决定。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "],"
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "]::before,"
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "]::after{corner-shape:round!important}";
      // bubble=0 或行内 transform 定位 ⇒ 没有起始裁剪盒，退回「淡入 + 轻微放大」
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-nomorph]{"
        + "animation:dshm-glass-fade " + S.durationMs + "ms linear backwards}";
      // r112：iOS 液滴档由 WAAPI 接管，压掉经典两条 CSS 入场。属性必须保留到 unmark，
      //   否则摘掉的一瞬间基础规则重新命中、动画会从头再播一遍（r27b 同一教训）。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-iosmotion]{animation:none!important}";
      // r114：首帧画出之前先压住入场动画（见 mark() 的双 rAF 释放）。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-hold]{animation-play-state:paused!important}";
      // 无锚点（bubble 为 null）：没有起始裁剪盒 ⇒ 只发 tf（缩放/位移），不发无效 clip。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-noclip]{"
        + "animation:dshm-glass-tf " + S.durationMs + "ms cubic-bezier(.22,1.12,.3,1) backwards}";
      css += "@supports (animation-timing-function:linear(0,1)){"
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-noclip]{"
        + "animation:dshm-glass-tf " + S.durationMs + "ms " + S.easing + " backwards}}";

      // ── ⓶b 悬浮提示（role=tooltip）：同一条弹簧解析式的**短档** ──
      //   为什么不能跟菜单同一时长：菜单是「点开、留着看」，提示是「手一过就出现、手一移就走」。
      //   438ms 的过冲弹簧落在 88×26 的小气泡上又慢又黏，而且指针一移开动画还没播完。
      //   这里换成 response 150ms / ζ=1.0（无过冲，约 200ms），几何仍是同一套
      //   clip-path rect morph + 位移 + 扭曲 —— 所以是「同一个效果，按元素尺度配速」。
      //   ⚠ 必须排在基础规则与 `@supports` 之后：特异性高一层（多一个 [data-dshm-kind]），
      //     同特异性时也必须靠后者胜出。
      const tipPair = springPair(KIND_TIP);
      const Sc = springCurve(tipPair.resp, tipPair.zeta, 48);
      const ScClip = springCurve(tipPair.resp, tipPair.zeta, 48, true);
      // r106：也排除 noclip（无锚点 ⇒ 没有 --dshm-ci-* / --dshm-r1，clip 关键帧整条无效）。
      const TIPQ = "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-kind=\"" + KIND_TIP + "\"]:not([data-dshm-nomorph]):not([data-dshm-noclip])";
      if (cfg.tips) {
        const tipRule = (e1, e2) => TIPQ + "{animation:"
          + "dshm-glass-clip " + Sc.durationMs + "ms " + e1 + " backwards,"
          + "dshm-glass-tf " + Sc.durationMs + "ms " + e2 + " backwards}";
        css += tipRule("cubic-bezier(.32,.72,0,1)", "cubic-bezier(.22,1.12,.3,1)");
        css += "@supports (animation-timing-function:linear(0,1)){" + tipRule(ScClip.easing, Sc.easing) + "}";
      } else {
        // 「关掉悬浮提示」时，提示不能只是掉回 `[data-dshm-glass]` 的菜单档 —— 那就等于没关。
        css += TIPQ + "{animation:none}";
      }

      // ── ⓶c 悬浮预览卡（会话/工作区行的 HoverCard）：提示级配速 ──
      //   用户 2026-09-14：「navbar 悬浮预览窗动效特别卡顿」。归因（probes/glass-round12b.mjs C）：
      //   开/关 motion 入场都有同一个 67ms 顿挫（官方 hover 内容挂载，非我们），而 438ms 的
      //   菜单弹簧把入场窗口 p95 拉到 ~50ms（软光栅；hover 反馈本就该 <200ms，提示档同理）。
      //   几何仍是同一套 morph，只换短弹簧（Sc 复用提示档的 response 150/ζ 1.0）。
      //   放 TIPQ 之后：与透明材质规则同选择器，不同声明互不干扰。
      //   r66：选择器从 `body > […][role=button]` 改成 mark() 主动打的 HOVER_ATTR ——
      //     宿主 0.2.1 起把卡包进 `body > span._portal_*`，旧结构选择器整条失配，
      //     卡片掉回 438ms 菜单弹簧（用户报的「换行不再连贯」的一半原因）。
      const HOVERQ = "html[" + ATTR_ON + "] [" + ATTR_MARK + "][" + HOVER_ATTR + "]:not([data-dshm-nomorph])";
      const hoverRule = (e1, e2) => HOVERQ + "{animation:"
        + "dshm-glass-clip " + Sc.durationMs + "ms " + e1 + " backwards,"
        + "dshm-glass-tf " + Sc.durationMs + "ms " + e2 + " backwards}";
      css += hoverRule("cubic-bezier(.32,.72,0,1)", "cubic-bezier(.22,1.12,.3,1)");
      css += "@supports (animation-timing-function:linear(0,1)){" + hoverRule(ScClip.easing, Sc.easing) + "}";
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][" + HOVER_ATTR + "][data-dshm-nomorph]{animation:dshm-glass-fade " + Sc.durationMs + "ms linear backwards}";

      // ── ⓶d 斜杠菜单：设置窗同款上下滑入（用户 2026-09-14 点名，非液态弹入）──
      //   几何逐字照抄远距那条（translateY(60px)→none，.28s，同缓动，同 backwards）。
      //   判定在 mark()（data-dshm-slide：trigger-menu 外壳且无 role，模型菜单有 role 不受影响）。
      //   放 HOVERQ 之后：特异性（2 属性）高于基础弹簧规则，靠选择器胜出，无需 !important。
      //   幽灵同样命中本条，但 ⓸ 的 animation:none!important 在后面压住 + WAAPI 接管退场。
      // ⚠ r59：斜杠滑入再**并列**一条「底边钉住」的 clip 动画（为什么不能只靠 z 沉底见 ⓶d-b）。
      //   两条都是**单段**关键帧（0→100）、同 duration / 同缓动 / 同 backwards ⇒ 每个时刻
      //   `inset-bottom ≡ 平移量 dy`，视口里可见底边始终钉在静息位置（底边不跟着往下走）。
      //   clip 的圆角必须用元素自己的 `--dshm-r1`（r51：clip 只能画圆/椭圆角，别让角形状突变）。
      css += "@keyframes dshm-slide-clip{from{clip-path:inset(0 0 60px 0 round var(--dshm-r1,0px))}"
        + "to{clip-path:inset(0 0 0 0 round var(--dshm-r1,0px))}}";
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-slide]:not([data-dshm-nomorph])"
        + "{animation:dshm-far-in .28s var(--dshm-ease,cubic-bezier(.32,.72,0,1)) backwards,"
        + "dshm-slide-clip .28s var(--dshm-ease,cubic-bezier(.32,.72,0,1)) backwards}";
      // ── ⓶d-b 斜杠菜单「从输入框后面抽出来」的入场观感（r20 诉求，r59 换实现）──────────
      //   用户 2026-09-14：「斜杠菜单要在输入框的更底一层，不能覆盖输入框」—— 原因：far-in 从
      //   +60px 下方升起，而静息底边离卡片顶只有 4px ⇒ 入场全程扫过输入框脸上（morph 时代是
      //   原位长大，从不盖输入框）。用户要的是「从输入框后面抽出来」。
      //   r20 的做法是给滑入面写 `z-index:-1`（卡片子树内），指望负层被「关在卡片里」= 卡片
      //   盖住菜单下半截。⚠ r57 实测这个前提**不成立**：卡片 `[data-composer-card]` 是
      //   `position:relative` + `z-index:auto` + `isolation:auto` + 无 bf（hero 页与普通会话页
      //   都是）⇒ 负 z 逃到外层 SC 的最底，连卡片本身都压不住它，反而被**同一 SC 里所有
      //   in-flow 内容**压住：hero 页 = 「探索未至之境」标题（`[class*=headline]`）+ 工作区/模式
      //   行（`[class*=heroWorkspaceRow]`，坐在卡片顶上 8px、与菜单底部 band 重叠 28px）；
      //   普通会话页 = 消息流里压进菜单 band 的任意文本/气泡。用户 m00005 的截图就是这一行
      //   盖在菜单上（原话「斜杠菜单应该在上层」）。
      //   ⇒ 负 z 撤掉：菜单必须回到卡片之上 —— 卡片是 positioned 且 `z-index:auto`，它的整棵
      //   子树压在同一个 SC 的所有 in-flow 兄弟之上（这正是要的层叠）。
      //   ⚠ 试过的错解，别再走（原 ⓶d-c 已删）：
      //     ① 让卡片成为 stacking context（`isolation:isolate` / `z-index` / `will-change` /
      //        `contain` 任何写法都一样，r57 实测三者在 hero 页像素**完全相同**）：z 序对了，
      //        但卡片自带一个全尺寸 `::before` 材质层（`position:absolute; z-index:-1;
      //        background:color(srgb .482 .498 .529 / .92)`），卡片一旦成为 SC 它就被**关回
      //        卡片内** —— 从「藏在壁纸/外层负层后面」变成「压在卡片底上」⇒ 卡片内部整体变亮
      //        （PIL 实测 mean 8.44 / p99 15 / max 46，卡片顶边多一条高光带；前后帧在
      //        `.probe/out/r57/d-{base,iso}.png`）。调 `::before` 补偿更糟（z-index:0 ⇒ max 116；
      //        position:relative ⇒ mean 70 彻底变样）。
      //     ② 把 SC 挂到卡片父层/祖父层（`*:has(> [data-composer-card])`）：卡片材质基本保住
      //        （mean 0.54），但选中的祖先层会随宿主 DOM 重构漂移，且祖先一旦把 hero 行包进去
      //        就重新失效 —— 判据不稳，不采用。
      //   最终做法（r59）：滑入面**不加负 z**，靠 ⓶d 里并列的 `dshm-slide-clip` 造观感 ——
      //   元素下移 60px 的同时把底边裁掉 60px，两条单段关键帧共用同一 duration/缓动 ⇒ 每个
      //   时刻 `inset-bottom ≡ dy`，视口里**可见底边始终钉在静息位置**（实测静止底边 464、
      //   卡片顶 468 ⇒ 全程不侵入卡片），看起来仍像从输入框那一侧抽出来。
      //   ⚠ 只删 `z-index:-1` 不补 clip = 把 2026-09-14 的问题带回来：入场那 200ms 菜单条目会
      //   明文压在输入框/hero 行上（`.probe/out/r57b/v2-entrance-60.png` 可复现）。
      //   ⚠ 也别改回「卡片子树 + 负 z + !important」：负 z 一旦逃出卡片，`overflow:visible` 的
      //   卡片根本裁不住它（r20 当年 elementFromPoint 看到的「沉下去了」其实是被页面内容压的）。
      //   判据：`.probe/verify-r57-slash-z.mjs` —— 重叠点首位命中变成菜单、入场期间菜单可见
      //   底边始终 ≤ 卡片顶、卡片像素零差异（新规则一行都不碰卡片）。

      // ── ⓶e composer 附件缩略图 hover（r32 P1，纯 CSS 无 JS）────────────────────
      //   用户 m01292「动效 p1 也要做」：composer 草稿图缩略图原来只有 cursor 反馈。
      //   只动 transform（合成器层）+ 极短时长，不碰布局；hover 抬 2px + 图内轻微放大，
      //   按下回弹 0.97。`@media (hover:hover)` 排除触屏粘滞 hover；
      //   `prefers-reduced-motion: no-preference` 时才有动效（reduce 用户要点就变，不播）。
      //   ⚠ 宿主缩略图本身没有 transform/transition，这里补的是缺省反馈，不是覆盖宿主。
      // r38：宿主 _tabCell_ 自带 transition: transform .3s，与右栏两段动画叠加会像「动两次」。
      // r70：属性实际打在 `[data-sidebar-right-panel]` 上（不是 <html>），旧选择器 `html[...]`
      //   永不命中 = 死规则，宿主 300ms 过渡一直是活的 ⇒ 改成从面板往下找。
      css += "[data-sidebar-right-panel][data-dshm-rsb-anim] [class*='_tabCell_']{transition-duration:0ms!important}";
      // r44：视觉盖的样式表保险（属性在 <html> 上，React 重渲染/重挂面板都压得住）
      css += "html[data-dshm-rsb-cover] [data-sidebar-right-panel],html[data-dshm-rsb-cover] [class*='rightbarCol']{visibility:hidden!important}";
      // r70：展开前的「藏」改用 html 级 hold（替代 r68 的 col.clipPath）。visibility:hidden 的元素
      //   **不参与绘制**，所以等待宿主 commit 的那几帧里面板不再被画一次（clipPath 只是裁剪，
      //   面板照样带 backdrop-filter 参与 paint，实测那几帧最慢：215–266ms/帧）；同时 wallpaper 的
      //   safeRoot 判 visible=false ⇒ 不会先认领再撤（旧路径会「建 plate → 摘 plate」抖一次）。
      css += "html[data-dshm-rsb-hold] [data-sidebar-right-panel],html[data-dshm-rsb-hold] [class*='rightbarCol']{visibility:hidden!important}";
      const THUMBQ = "html[" + ATTR_ON + "] [data-composer-card] button[class*='_thumbnail']";
      css += THUMBQ + "{transition:transform .18s cubic-bezier(.2,.8,.2,1)}";
      css += THUMBQ + " img{transition:transform .22s cubic-bezier(.2,.8,.2,1)}";
      css += "@media (hover:hover) and (prefers-reduced-motion: no-preference){"
        + THUMBQ + ":hover{transform:translateY(-2px)}"
        + THUMBQ + ":hover img{transform:scale(1.05)}"
        + "}";
      css += "@media (prefers-reduced-motion: no-preference){"
        + THUMBQ + ":active{transform:scale(.97);transition-duration:.08s}"
        + "}";

      // ── ⓶f 图片灯箱（ImageLightbox）：还原成「遮罩」而不是「一块不透明板」（r61）──
      //   用户 2026-11-14：「点击打开图片有很厚重的遮罩，这不符合设计目标」。实测（暗色）：
      //   灯箱根 background-color = rgb(13,21,36)（**完全不透明**）+ 宿主遮罩 rgba(0,0,0,.5)
      //   + blur(10px) ⇒ 整屏全黑，后面的壁纸/会话一律看不见。
      //   根因不是宿主那条遮罩规则，而是两处「把整屏遮罩容器当成浮层面板」的误伤：
      //     ① wallpaper「第三方表面实底底板」（设置项 floaterSolidBase，默认开，源码注释 #277）：
      //        body[data-we-glass-page][data-we-floater-solid] :where([role="dialog"])
      //          :not([data-we-surface-runtime]):not([data-we-host-dialog])
      //          { background-color: var(--we-readability-base) !important; backdrop-filter:none !important }
      //        它的本意是给第三方弹窗垫一块可读底板；宿主的灯箱根是**遮罩容器**（host CSS 里
      //        `._backdrop_*{position:fixed;inset:0}` 根本没有背景），被误判成面板。
      //     ② glass-patch 给所有 role=dialog 铺的对话框白釉（--dsp-sheen-img-dialog + 外阴影）。
      //   修法 = **只抵消这两层非表面填充**，遮罩本身原样留给宿主 / wallpaper：
      //     · 根：background-color/background-image/box-shadow/backdrop-filter 全部清掉；
      //     · 遮罩：暗度取宿主 token 的 60%（暗 0.30 / 浅 0.14）—— 整屏看图不需要面板型模态的
      //       0.5；模糊**不碰**，继续走 wallpaper 玻璃包写的通道 --dsw-mask-blur
      //       （= blur(var(--we-blur)) saturate(--we-saturate) …，跟着壁纸「玻璃模糊」滑杆走）。
      //   ⚠ 选择器只认「根 > stage > mask」这个结构（与 isZoomDialog() 同源判据），
      //     设置窗（mask 是 panel 的**兄弟**）与任何别 aria-modal 对话框都不匹配。
      //   ⚠ wallpaper 关掉（无 body[data-we-glass-page]）时本条整条失效 —— 那种情况下根本来
      //     就没有背景，不需要我们兜底；这也是「依附 wallpaper」的边界。
      //   ⚠ 特异性：(0,2,1)+(0,2,0)+(0,2,0) = (0,6,1) > wallpaper 的 (0,4,1)，且同为 !important。
      if (cfg.material) {
        const LIGHTBOX = "body[data-we-glass-page] :is([role=\"dialog\"][aria-modal=\"true\"])"
          + ":has(> [class*=\"_stage_\"] > [class*=\"_mask_\"])";
        css += LIGHTBOX + "{background-color:transparent!important;background-image:none!important;"
          + "box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}";
        css += LIGHTBOX + " > [class*=\"_stage_\"] > [class*=\"_mask_\"]"
          + "{background:color-mix(in srgb,var(--dsw-alias-bg-mask-1,#00000080) 60%,transparent)!important}";
      }

      // ── ⓾ 诊断高亮（r20，用户侧判据：设置页开关，默认关）──────────────
      //   红 = 被认定为浮层（打标）；绿 = 正在被收窄（max-width/translate 生效中）。
      //   outline 不占布局、不触发重排；观察器只盯 childList，属性变化不惊动它。
      //   幽灵也带 mark ⇒ 退场那一瞬会闪一下红框，属预期（正好能看见退场）。
      css += "html[" + ATTR_DBG + "] [" + ATTR_MARK + "]{outline:2px solid rgba(255,60,60,.9)!important;outline-offset:-2px}"
        + "html[" + ATTR_DBG + "] [data-dshm-clamped]{outline:2px solid rgba(0,200,60,.95)!important;outline-offset:-2px}";

      // ── ⓸ 消失幽灵：把「出现态」逐属性搬过来（第十七轮）───────────────────────────
      //   克隆现在保留全部属性（含 data-dshm-glass / -nobf / -solid / -kind），代价是
      //   入场那条 [data-dshm-glass]{animation:…} 会**也命中幽灵**，于是幽灵在退场 WAAPI
      //   之下再叠一条 438ms 入场弹簧（CSS 动画 vs WAAPI：WAAPI 在合成顺序上赢，
      //   但 transform-origin/起点帧仍会被扰动）。
      //   ⇒ 显式点掉幽灵的 CSS 动画，顺手把合成提示**钉死成与出现态相同** ——
      //     这正是「收起瞬间材质不能变」的构造性保证：will-change 一致 ⇒ 合成层一致
      //     ⇒ backdrop-filter 采样路径一致。!important 能压过 [data-dshm-kind="tip"]
      //     那几条更高特异性的规则（important 比特异性优先）。
      //   ⚠ r67：不止根节点 —— 复用鬼影（r67 prepareGhost reuse）是**原节点**重新挂回文档，
      //     它子树里那些按 `[role="dialog"][aria-modal]` 命中的 CSS 入场动画（dshm-far-in 280ms）
      //     会**重新起播**，与退场 WAAPI 抢 transform（实测 overlay 鬼影里面的设置窗
      //     在退场首帧被 far-in 拉回 translateY(60px)，收起方向整个反了）。
      //     子树一律 animation:none —— 退场动画全部走 WAAPI，不受影响。
      css += "html[" + ATTR_ON + "] [data-dshm-exit],html[" + ATTR_ON + "] [data-dshm-exit] *{animation:none!important}";
      css += "html[" + ATTR_ON + "] [data-dshm-exit]{will-change:transform,clip-path!important;pointer-events:none!important}";

      // ── 非弹簧档（cfg.spring=false）：短促淡入，不留硬切（r29）───────────────
      //  基础/提示/hover/nomorph 规则引用的 dshm-glass-clip / -tf 只在 spring 档定义；
      //  不覆盖的话关掉「Q弹弹簧入场」= 一条无效动画 = 硬切（审计实测 getAnimations().length=0）。
      //  用纯 opacity 的 veil-in（不带 transform）：顺带避开 nomorph 档 438ms 超预算与
      //   fade 关键帧的 transform 覆盖行内定位两个老问题。
      //  ⚠ !important 压过 TIPQ/HOVERQ/slide 的高特异性规则；reduce/cheap/noanim 块更靠后，
      //    仍在 reduce 下按各自优先级覆盖本条。
      if (!cfg.spring) css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "]"
        + "{animation:dshm-veil-in .16s cubic-bezier(.2,.8,.2,1) backwards!important}";

      // ── 无障碍降级：位移与弹簧一律让路，只留极短淡入 ──
      //   ⚠⚠ 2026-09-13 用户报「扭曲参数、附加缩放效果修改无效」时**实测证实**的一环：
      //     `prefers-reduced-motion: reduce` 命中时整条几何动画被换掉（animation 列表为空），
      //     而**材质是静态 CSS、照常生效** ⇒ 现场看起来正是「材质能变、几何参数全都不动」。
      //     Windows/鸿蒙的「减少动画效果」开关就是这条媒体查询。所以：
      //       · 设置页会**实时显示**这个状态并给出覆盖开关（forceMotion）；
      //       · forceMotion 打开时**整块不发射** —— 没有别的手段能取消一条媒体查询。
      if (!cfg.forceMotion) css += "@media (prefers-reduced-motion:reduce){"
        // ⚠ r29 修：必须 !important。提示/悬浮卡/斜杠/noclip 的源规则特异性都更高
        //   （TIPQ 0,4,1；HOVERQ 0,5,2；slide 0,4,1），旧写法不带 important ⇒ 它们全部照跑
        //   弹簧/滑入（审计实测 reduce 下 tip/hover 仍 204ms clip+tf、slide 仍 280ms、noclip 仍 438ms）。
        //   !important 比特异性优先，一条即可覆盖全族，不必逐条对齐 :not()。
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "]{animation:dshm-veil-in .12s linear backwards!important}"
        // 鬼影靠 WAAPI 退场，CSS 动画必须继续为 none（否则会被上面那条 important 打开）。
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-exit]{animation:none!important}"
        // r106：远距弹窗也要留「极短淡入」，不能硬切（上面的口径本来就写着只留淡入）。
        + ":where(html[" + ATTR_FAR + "] [role=\"presentation\"] > [role=\"dialog\"]){animation:dshm-veil-in .12s linear backwards!important}"
        + ":where(html[" + ATTR_FAR + "] :is([role=\"dialog\"][aria-modal=\"true\"]):not([data-dshm-zoom])){animation:dshm-veil-in .12s linear backwards!important}}";

      // ── ⑨ 设置页里的「重播预览」──────────────────────────────────────────────
      //   为什么要它：弹簧是**前重**的 —— ζ=0.58 / response 280 时 e(t) 在 t=100ms 就走完
      //   88%（实测：t=0 起手 scale 0.666，t=100ms 已到 0.961）⇒ warp / from / lift / 气泡
      //   这几个**几何**旋钮的全部可见动作只有约 6 帧；而材质是静态 CSS，改一下就看得见。
      //   于是「拖滑杆看不出区别」≈「参数改了没反应」。预览把同一套几何就地重播，
      //   并且可 4× 慢放、拖滑杆自动重播。
      //   ⚠ 刻意用**独立的动画名** dshm-pv-*：全局 animationstart 钩子（远距 contain:paint、
      //     阴影代理）只认 dshm-far-in / dshm-glass-clip，看不见预览，零耦合。
      if (cfg.spring) {
        const pvAnim = (e1, e2) => "animation:dshm-pv-clip var(--dshm-pv-dur,438ms) " + e1
          + " backwards,dshm-pv-tf var(--dshm-pv-dur,438ms) " + e2 + " backwards;will-change:transform,clip-path";
        css += "@keyframes dshm-pv-clip{"
          + "from{clip-path:inset(var(--dshm-pv-ct,0px) var(--dshm-pv-cr,0px) var(--dshm-pv-cb,0px) var(--dshm-pv-cl,0px) round var(--dshm-pv-r0,17px))}"
          + "to{clip-path:inset(0 0 0 0 round var(--dshm-pv-r1,20px))}}"
          + "@keyframes dshm-pv-tf{"
          + "from{transform:translate3d(0,var(--dshm-pv-dy,0px),0) scale(var(--dshm-pv-sx,1),var(--dshm-pv-sy,1))}"
          + "to{transform:none}}";
        css += "html[" + ATTR_ON + "] .dshm-pv{position:relative;overflow:hidden;border-radius:20px;"
          + "background:var(--dsw-alias-bg-layer-3,color-mix(in srgb,#888888 22%,transparent));"
          + "box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2,rgba(127,127,127,.30))}";
        css += "html[" + ATTR_ON + "] .dshm-pv[data-play]{"
          + pvAnim("cubic-bezier(.32,.72,0,1)", "cubic-bezier(.22,1.12,.3,1)") + "}";
        css += "@supports (animation-timing-function:linear(0,1)){"
          + "html[" + ATTR_ON + "] .dshm-pv[data-play]{" + pvAnim(Sclip.easing, S.easing) + "}}";
        // ⚠ 预览必须**照着真机演**：reduce 命中而用户没覆盖时，真机只有一个 120ms 淡入，
        //   预览也就不许动 —— 否则「预览里很弹、实机一动不动」比没有预览更误导人。
        //   放在预览规则**之后**且特异性相同（html[data-dshm] .dshm-pv[data-play]），
        //   靠后来居上胜出；顺序反过来会被预览规则盖掉。
        if (!cfg.forceMotion) css += "@media (prefers-reduced-motion:reduce){"
          + "html[" + ATTR_ON + "] .dshm-pv[data-play]{animation:none}}";
      }

      // ── 并行动画预算的降级档（2026-10-21）──────────────────────────────
      //  放在最后：!important 才能压过前面所有 [data-dshm-glass] / 提示档 / reduce 规则。
      //  cheap = 超预算：只动 opacity（合成器），不跑 clip/tf、不建阴影代理；
      //  none  = 视口外/后台标签：直接终态，零动画。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-cheap]"
        + "{animation:dshm-veil-in .16s linear backwards!important;will-change:opacity!important}";
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][data-dshm-noanim]"
        + "{animation:none!important;will-change:auto!important}";
      // ── r73：滚轮滚动 ⇒ 预览小窗立即收回（用户 m00001）────────────────────────
      //   visibility:hidden 不参与 paint、不建合成层（卡仍留在布局里，宿主 place() 量
      //   offsetHeight 照常）；animation:none 把正在跑的 cheap veil 一起停掉 ⇒ 整段滚动
      //   期间零动画、零重绘。摘掉这个属性后 cheap veil 会**从头**重播 = 淡入（见
      //   tryHoverReveal）。这就是「滚轮时直接收回、停稳后再出现」的全部机制。
      //   ⚠ 选择器**不依赖 ATTR_MARK**：onMutations 预扫的隐藏发生在 mark（rAF）之前，
      //     那时卡上只有 HOVER_ATTR + HOVER_HIDE_ATTR。
      css += "html[" + ATTR_ON + "] [" + HOVER_HIDE_ATTR + "]"
        + "{visibility:hidden!important;opacity:0!important;animation:none!important;"
        + "transition:none!important;pointer-events:none!important;will-change:auto!important}";
      // ── r74/r75：预览小窗「钉位切换」= 官方 navbar 语义（m00462 + m00650）──────────
      //  预扫已把新卡用**行内 transform** 钉在旧卡位置，位置不动、内容就地换 ⇒ 这里把入场
      //  动画全部压成 none（!important 压过 HOVERQ 提示档、base 的 clip+tf、nomorph 的 fade
      //  变体，也压过 cheap 档）。官方 navbar 切内容时同样没有淡入淡出，只有位置过渡。
      //  ⚠ r75：r74 这里是 150ms opacity 交叉淡入，但新卡淡入时旧卡垫层还在 ⇒ 两个窗口重叠
      //  （用户 m00650）；垫层已删，这里也必须同步改成「无动画」，否则新卡会从 0 淡入闪一下。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][" + HOVER_ATTR + "][" + HOVER_PIN_ATTR + "]{"
        + "animation:none!important;will-change:auto!important}";

      // ── 悬浮预览卡换行：连贯气泡（r27）──────────────────────────────────
      //  官方 navbar 预览是**同一元素**：换 bar 时内容即换、位置用 top 过渡滑过去，
      //  dsh-motion 只在它出现/消失时播液态。会话行每行一个独立 HoverCard 元素，做不到
      //  「同一元素」，于是换行时让新卡从旧卡的位置/尺寸起步（mark() 里写 --dshm-dx/-dy/
      //  -sx/-sy），这里只发 `dshm-glass-tf` 一条 180ms 的纯合成器位移+缩放：
      //  ⇒ 视觉上就是一个气泡从旧行连贯地滑/长到新行，没有「上一个缩小消失」。
      //  ⚠ !important：必须压过基础规则（clip+tf 两条）与 @supports 的 linear() 版本。
      //  ⚠ 材质/描边/阴影仍由 [data-dshm-glass] 的静态规则提供（进入时已打标），动画结束
      //    只摘 carry 属性、不回退任何材质。
      //  过渡时长/缓动逐字对齐官方 navbar 的 `top .14s cubic-bezier(.2,.8,.2,1)`
      //  （只平移、不缩放 —— 缩放会把文字压扁，用户说「抽出不得体」）。
      css += "html[" + ATTR_ON + "] [" + ATTR_MARK + "][" + CARRY_ATTR + "]{"
        + "animation:dshm-glass-tf .14s cubic-bezier(.2,.8,.2,1) backwards!important;"
        + "will-change:transform!important}";
      // 无障碍：系统「减少动效」且用户没强制覆盖时，换行也不做动画（瞬时到位）。
      if (!cfg.forceMotion) css += "@media (prefers-reduced-motion:reduce){"
        + "html[" + ATTR_ON + "] [" + ATTR_MARK + "][" + CARRY_ATTR + "]{animation:none!important;will-change:auto!important}}";

      // ── 同一元素的气泡移格（r28）：上下文洞察 hovertip ──────────────────────
      //  宿主 dsh-context 的悬浮提示是**全页一个元素**（body 直系 #lc-hovertip-bubble，
      //  role=tooltip，行内 left/top 由 React 直接改），结构上就等价于官方 navbar 预览
      //  （同一个元素、内容即换），但它的 CSS 只给 opacity 过渡、没有位置过渡 ⇒ 瞬跳。
      //  这里把 navbar 的原配方 `top .14s cubic-bezier(.2,.8,.2,1)` 原样挪过来（left+top），
      //  opacity 仍用它自己那条（同一组 token，不改变出现/消失的观感）。
      //  跨 3px 间隙导致的「卸载再挂」由 tipCarryGeo() 的 carry 接手（见 mark()）。
      //  ⚠ 只对**已落位**的气泡生效（[data-dshm-tipglide] 由 armTipGlide 延迟打上）：
      //    宿主挂载时先渲染 left:0/top:0 再切真实位置，若挂载期就有这条过渡，
      //    气泡会从视口左上角「飞」过来（实测过）。
      //  ⚠ 选择器用宿主稳定 id + 普通类名（lc-* 不是 CSS module 哈希）。
      const TIPGLIDE = "html[" + ATTR_ON + "] #lc-hovertip-bubble[" + TIPGLIDE_ATTR + "]"
        + ",html[" + ATTR_ON + "] .lc-hovertip[" + TIPGLIDE_ATTR + "]";
      css += TIPGLIDE + "{transition:left .14s cubic-bezier(.2,.8,.2,1),"
        + "top .14s cubic-bezier(.2,.8,.2,1),"
        + "opacity var(--ds-transition-duration,.2s) var(--ds-ease-in-out,ease-in-out)}";
      // 无障碍：系统要求减少动效时位置直接到位（只留宿主自己的 opacity 过渡）。
      if (!cfg.forceMotion) css += "@media (prefers-reduced-motion:reduce){"
        + TIPGLIDE + "{transition:opacity var(--ds-transition-duration,.2s) var(--ds-ease-in-out,ease-in-out)}}";

      // ── ⑨b 设置页 UI + 预览动画（r55）──────────────────────────────────────
      //   版式参考 dsh-cost-meter「显示」页：标题→分段页签→左预览/右检查器→底部折叠。
      //   样式本身与 cfg 无关（唯一动态位是「弹簧关掉 / reduce 命中」时预览要同口径降级）。
      css += settingsCss();
      // 弹簧关掉时真机走 160ms 淡入（r29）⇒ 预览不许还在演 438ms 弹簧，否则误导。
      if (!cfg.spring) css += "html[" + ATTR_ON + "] .dshm-set-stage .dshm-pv[data-play]{animation:dshm-set-veil-in .16s cubic-bezier(.2,.8,.2,1) both!important;will-change:opacity!important}";
      // 无障碍：系统要求减少动效且用户没强制覆盖 ⇒ 预览与真机一样只做极短淡入 / 不动。
      if (!cfg.forceMotion) css += "@media (prefers-reduced-motion:reduce){"
        + "html[" + ATTR_ON + "] .dshm-set-far-dialog[data-play],"
        + "html[" + ATTR_ON + "] .dshm-set-hover-bubble[data-play]{animation:none!important}}";

      // ── r89：子智能体目录的单层化（承 r79；用户 2026-11-23 m00003）────────────
      //   宿主 0.2.2：`[data-subagent-panel][role=dialog]`（外壳：overflow:hidden + radius 16）
      //   > `_material_`（宿主材质）+ `ZKlsPq_menuBody`（内层滚动体，壁纸 1.4.3 的
      //   `[role=dialog] … > div` 玻璃规则会给它补一层）。r79 把动效打在 menuBody 上，
      //   外壳一帧不动 ⇒ 「弹窗突然出现 + 里面的内容矩形伸缩」；r89 起动效属于外壳：
      //   `[data-subagent-panel]` 自己被打标，内层两个 div 只负责材质（见 consider() 的 r89 分支）。
      //   所以隐藏规则改由 **panel 的标记**触发（不再是 `:has(> 标记子层)`），撑满规则同样挂到
      //   面板标记上 —— 保留 r79「玻璃只涂一层、且铺满整张卡」的结论。
      //   ⚠ 只在壁纸开启时单层化：motion 的材质是 inherit 档（自己没有底色），
      //   壁纸关闭时隐藏 _material_ 会让菜单透明。
      //   r95：隐藏 _material_ 重新挂回面板标记 `[data-dshm-glass]` —— 面板被标记时
      //   由 panel 自己当唯一玻璃层；没赶上标记（热更前已打开）时保留宿主 material，
      //   它和面板同尺寸，不会再产生内缩矩形，也不会让菜单整块透明。
      if (cfg.material) {
        css += "html[" + ATTR_ON + "] body[data-we-glass-page]:not([data-we-glass-fallback]) [data-subagent-panel][" + ATTR_MARK + "] > [class*='_material_']"
          + "{display:none!important}";
        css += "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] > [class*='menuBody']"
          + "{margin:-6px!important;padding:6px!important;border-radius:16px!important;box-sizing:border-box!important}";
      }
      // r94（用户 m02237：15 个子智能体的高菜单）。壁纸 1.4.3 的
      //   `[role=dialog] … > div` 会把 menuBody 这个直接子 div 也涂成第二张玻璃；
      //   小菜单里 menuBody 撑满后与外壳重合看不出来，高菜单里 menuBody 只覆盖列表区
      //   （header 在外壳里），于是 header 下面又出现一块矩形玻璃。
      //   这里用 `:not(#…)` 把选择器提到 ID 级（(1,3,2) > 壁纸 (0,9,2)），清掉
      //   menuBody 自己的底/渐变/毛玻璃/阴影，只留外壳一层。不要删这个 `:not(#…)`：
      //   靠普通属性/类选择器压不过壁纸那条带 7 个 :not() 的规则。
      //   r97（用户 m02417）：宿主 0.2.3 的高菜单里列表外壳不一定叫 `menuBody`，
      //   但壁纸只涂面板的**直接 div 子节点** ⇒ 直接清掉所有非 `_material_` 的直接 div，
      //   不管它叫 menuBody / list / section，内层矩形都不会再出现。
      if (cfg.material) {
        css += "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] > div:not([class*='_material_']):not(#dshm-never-match),"
          + "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] > div:not([class*='_material_']) ~ [role='tree']:not(#dshm-never-match)"
          + "{background-color:transparent!important;background-image:none!important;"
          + "backdrop-filter:none!important;-webkit-backdrop-filter:none!important;box-shadow:none!important}";
      }
      //   r98：树容器本身也可能被 glass-patch 的 `[role=tree]` 基础规则补一层；
      //   子智能体目录里的 tree 只是滚动列表，不该有独立玻璃面。
      if (cfg.material) {
        css += "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] [role='tree']:not(#dshm-never-match),"
          + "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] [role='tree']:not(#dshm-never-match)::before,"
          + "html[" + ATTR_ON + "] body[data-we-glass-page] [data-subagent-panel] [role='tree']:not(#dshm-never-match)::after"
          + "{background:none!important;background-color:transparent!important;background-image:none!important;"
          + "backdrop-filter:none!important;-webkit-backdrop-filter:none!important;box-shadow:none!important}";
      }

      // ── r102：会话面板补玻璃（用户 m00003）────────────────────────────────
      //   `[data-session-panel]`（宿主 aside：`--dsw-alias-bg-layer-1` + elevation-panel，
      //   docked 贴右栏、overlay 直接压在正文上）不在 glass-patch 的浮层名单里
      //   （名单只有 `[role=tooltip|menu|listbox]` + tip/float/popover/… 类名族）；
      //   而壁纸/玻璃有一条「会话内容区清底」规则会命中它的 `[class*="_panel"]`
      //   （`body[data-we-glass-page]:not([data-we-glass-fallback]) :is([class*="_centerCol"],[class*="_conversation"]) :is(…,[class*="_panel"],…)`
      //   ⇒ background-color:transparent + 无 bf，特异性 (0,5,1)、**没有** !important）。
      //   结果：底被清干净但没有毛玻璃 ⇒ 正文文字直接透出面板（用户截图）。
      //   这里按浮层卡配方（tint × `--we-hovercard-alpha` + 镜面 sheen + bf）补一层，
      //   并用 `!important` 压过那条清底规则。
      //   ⚠ 只在玻璃开启时生效：`body[data-we-glass-page]:not([data-we-glass-fallback])`。
      //     回退档（软件光栅 / 用户关玻璃）交回宿主不透明底，不在这里涂。
      //   主题档按壁纸引擎自己的「肯定式」写法（client.js:2542-2570）：只认宿主写明的浅色，
      //   其余（含 data-ds-theme-source=dark）走暗档；两个都不是则不出手、交回宿主。
      const spGlass = (sel, themeSel, tint, lightOnly) => "html[" + ATTR_ON + "]" + themeSel + " "
        + "body[data-we-glass-page]:not([data-we-glass-fallback])" + (lightOnly ? ":not([data-ds-dark-theme])" : "")
        + " " + sel + ":not(#dshm-never-match){"
        + "background-color:color-mix(in srgb,var(" + tint + ") calc(var(--we-hovercard-alpha,.61)*100%),transparent)!important;"
        + "background-image:linear-gradient(180deg,rgba(255,255,255,.14),rgba(255,255,255,.04) 42%,rgba(255,255,255,.015))!important;"
        + "backdrop-filter:blur(var(--we-hovercard-blur,16px)) saturate(var(--we-saturate,1.7)) brightness(var(--we-glass-brightness,1.04))!important;"
        + "-webkit-backdrop-filter:blur(var(--we-hovercard-blur,16px)) saturate(var(--we-saturate,1.7)) brightness(var(--we-glass-brightness,1.04))!important}";
      const spThemes = (sel) => spGlass(sel, "[data-ds-theme-source=\"light\"]", "--we-surface-tint-light,#4f5560", true)
        + spGlass(sel, ":not([data-theme]):not([data-ds-theme-source])", "--we-surface-tint-light,#4f5560", true)
        + spGlass(sel, "[data-ds-theme-source=\"dark\"]", "--we-surface-tint-dark,#0d1524", false);
      if (cfg.material) css += spThemes("[data-session-panel]");

      // ── r103：会话框上方那一条（dsh-timeline 的 TaskDock）补玻璃（用户 m00574）────
      //   用户截图里的「会话面板玻璃质感缺…  ▓▓▓░ 0.00% ↗」= 宿主
      //   `@deepseek-ai/dsh-timeline` 的 TaskDock（`.timeline-dock-bar`，
      //   结构：title + Progress + percent + 跳转按钮）。它和输入卡同在底部这一摞，
      //   但底子是宿主的**菜单面令牌**：`timeline.css:172`
      //   `.timeline-dock-bar:before{background:var(--dsw-specific-menu)}` +
      //   `backdrop-filter:var(--dsw-menu-backdrop-filter)` ⇒ 实测 `#303136a3` +
      //   `blur(40px) saturate(1.5)`：一坨灰的 64% 实色，玻璃包**不改这两个令牌**
      //   （client.glass.js 里 `specific-menu` 零命中），所以它永远不跟输入卡一起变。
      //   做法：不另发明配方，直接让它读输入卡自己的玻璃令牌
      //   `--dsw-specific-input-major`（玻璃包在 `body[data-we-glass-page]` 上给
      //   输入卡 / 工具弹卡定义的那条 color-mix），霜也抄输入卡 `::before` 的同一组
      //   参数（`--we-blur` / `--we-saturate` / `--we-glass-brightness` + contrast 1.01）
      //   ⇒ 输入卡改一个旋钮，这条跟着一起变，不会各调各的。
      //   ⚠ 载体必须是 `::before`：宿主已经在这三个卡上用伪元素铺底，元素本身没有
      //     背景；直接给元素上 bf 会让卡内的弹层锚点（输入卡同款 fixed 后代问题）改锚。
      //   ⚠ z-index:-1 / inset:0 / border-radius:inherit / content 都由宿主给，这里只
      //     改「底 + 霜」两样，别把宿主的几何抄进来（抄了会在换肤/改版后对不上）。
      //   ⚠ **不铺镜面釉**（background-image:none）：宿主这条只有 36px 高，而釉是
      //     顶重渐变（.16→.02），薄条上会被拉成一整条更亮的白边，比输入卡还亮
      //     （实测取样 38.8 vs 输入卡 31.7）。输入卡自己的玻璃配方也只在伪元素上
      //     挂霜、卡面就是这块令牌色 ⇒ 去掉釉才是真的「跟会话框一致」。
      //   同族一并覆盖：`.timeline-annotation-editor`（宿主同一条规则）与
      //   GoalBar（`@deepseek-ai/dsh-client-ui-goal`，`.dock[data-goal-bar] > .bar`，
      //   GoalBar.module.css:42 同样是 `--dsw-specific-menu` + 菜单霜）。
      //   回退档照旧不涂：`--dsw-specific-input-major` 在回退下拿不回实底，交给宿主。
      const spCardSel = ":is(.timeline-dock-bar,.timeline-annotation-editor,[data-goal-bar] > div)";
      const spCardBefore = "html[" + ATTR_ON + "] body[data-we-glass-page]:not([data-we-glass-fallback]) "
        + spCardSel + ":not(#dshm-never-match)::before{"
        + "background-color:var(--dsw-specific-input-major,var(--dsw-alias-bg-layer-1,#1e1f26))!important;"
        + "background-image:none!important;"
        + "backdrop-filter:blur(var(--we-blur,16px)) saturate(var(--we-saturate,1.8)) brightness(var(--we-glass-brightness,1.04)) contrast(1.01)!important;"
        + "-webkit-backdrop-filter:blur(var(--we-blur,16px)) saturate(var(--we-saturate,1.8)) brightness(var(--we-glass-brightness,1.04)) contrast(1.01)!important}";
      if (cfg.material) css += spCardBefore;

      // ── r104：会话轮次导航的预览卡补玻璃（用户 m00902「这个navbar」）────────────
      //   宿主 `@deepseek-ai/dsh-client-ui-chat` 的 TurnNavigatorRail：结构是
      //   `div.slot > nav.frame[aria-label=轮次导航] > div[role="tooltip"].preview`
      //   （左侧那列轮次刻度悬停后弹出的「第 N 轮」预览卡，200×88 左右）。
      //   TurnNavigator.module.css 给它的是 `background:var(--dsw-alias-bg-layer-1)` +
      //   elevation-panel，**没有 backdrop-filter**；玻璃档下 `--dsw-alias-bg-layer-1`
      //   被重映射成 ~88% 实底 ⇒ 现场是一块不毛玻璃的近不透明深色板。
      //   motion 自己也不管这块材质：`consider()` 把 `role==="tooltip"` 收进 KIND_TIP 快速档
      //   （`lib/client.js:2329` 注释原文「导航 rail 的 role=tooltip 预览不属于这一族」），
      //   只拿进出场动画；`markMaterialGap()` 又挂在打标流程里 ⇒ 这条卡永远拿不到霜。
      //   做法：照 r102 的浮层卡配方补齐（tint × `--we-hovercard-alpha` + sheen + bf），
      //   锚点走结构、不碰 CSS-module 哈希：`nav:has(> div[role="tooltip"])`
      //   —— 全站只有这条 rail 的预览卡是 nav 的直接子节点。
      //   ⚠ 保留宿主的 `--turn-preview-center` 定位与 top .14s 过渡（我们只改底和霜）。
      const spNavTipSel = "nav:has(> div[role=\"tooltip\"]) > div[role=\"tooltip\"]";
      if (cfg.material) css += spThemes(spNavTipSel);

      // ── r81：窄屏抽屉左栏兜底（用户 m01051）────────────────────────────────
      //   宿主在 <=1100px 把左栏切成抽屉：列元素仍是 `div:has(> [data-slot="sidebar"])`，
      //   但打开动画结束后残留 `transform: matrix(1,0,0,1,0,0)`（identity 也是 finite
      //   transform）⇒ wallpaper 的 weSurfaceGeometry 判 `safeRoot=false`，永不写
      //   `data-we-surface-runtime="left-sidebar"`；桌面玻璃规则与 wallpaper 自带的
      //   `@media(max-width:1100px)` 92% 兜底都要求这个 runtime 属性 ⇒ 整列透明。
      //   内部 newSession / 选中行 / 用量卡各自带底色，叠在透明外层上就成了
      //   「嵌套的矩形玻璃」。
      //   r92：不再用 92% 近不透明；用户要的是桌面同款透壁纸玻璃。选择器同时覆盖
      //   「wallpaper 没认领 runtime」的窄屏列和软件光栅回退下的已认领列。
      //   r92（用户 m02120）：92% 近不透明会把壁纸完全盖住，用户要的是桌面同款
      //   「透壁纸的玻璃」。这里按桌面配方（tint 28% + 镜面 sheen + blur）覆盖
      //   wallpaper 的软件光栅回退（1803–1817 行，92% + bf:none）和窄屏 92% 兜底；
      //   选择器比 wallpaper 多一个 `html[data-dshm]`，且都带 !important。
      //   抽屉（未认领 runtime）与已认领的窄栏都覆盖，桌面正常玻璃仍是同一视觉。
      const sidebarGlass = (pre, extra, tint) => pre
        + " body[data-we-glass-page][data-we-left-sidebar]" + extra
        + " div:has(> [data-slot=\"sidebar\"]){"
        + "background-color:color-mix(in srgb,var(" + tint + ") 28%,transparent)!important;"
        + "background-image:linear-gradient(180deg,rgba(255,255,255,.16),rgba(255,255,255,.05) 38%,rgba(255,255,255,.02))!important;"
        + "backdrop-filter:blur(var(--we-left-sidebar-blur,10px)) saturate(var(--we-saturate,1.7)) brightness(var(--we-glass-brightness,1.04))!important;"
        + "-webkit-backdrop-filter:blur(var(--we-left-sidebar-blur,10px)) saturate(var(--we-saturate,1.7)) brightness(var(--we-glass-brightness,1.04))!important}";
      const LIGHT_LEFT = "html[" + ATTR_ON + "]";
      const DARK_LEFT = "html[" + ATTR_ON + "][data-ds-theme-source=\"dark\"]";
      if (cfg.material) {
        css += "@media (max-width:1100px){"
          + sidebarGlass(LIGHT_LEFT, "", "--we-surface-tint-light,#4f5560")
          + sidebarGlass(DARK_LEFT, "", "--we-surface-tint-dark,#0d1524")
          + sidebarGlass(LIGHT_LEFT, "[data-ds-dark-theme]", "--we-surface-tint-dark,#0d1524")
          + "}";
        css += sidebarGlass(LIGHT_LEFT, "[data-we-glass-fallback]", "--we-surface-tint-light,#4f5560")
          + sidebarGlass(DARK_LEFT, "[data-we-glass-fallback]", "--we-surface-tint-dark,#0d1524")
          + sidebarGlass(LIGHT_LEFT, "[data-ds-dark-theme][data-we-glass-fallback]", "--we-surface-tint-dark,#0d1524");
      }

      // ── r90：侧栏滚动归一化（用户 m02930）──────────────────────────────────
      //   现象：滚动侧栏时顶部「插件 / DshHoms / 上下文洞察 / 更多」跟着一起滚走，
      //   整列像一个大的滚动容器；用户要求「只有会话列表可滚、顶部按钮固定」。
      //   宿主 0.2.2-rc.5 的结构（dsh-client-ui-sidebar/src/client/SidebarRoot.tsx:410-455）
      //   是 `[data-sidebar-scrollport]`（overflow-y:auto 的 grid）
      //      > nav.panelList（顶部按钮）
      //      > div.regionArea（sidebar.workspaces slot：工作区/会话列表）
      //   —— 两块本来就在**同一个**滚动盒里，所以「整体滚」是宿主设计，不是 motion 引入的。
      //   归一化：把 scrollport 从滚动体降级为布局盒（overflow:hidden + 最后一行撑满），
      //   让 regionArea 成为唯一滚动体 ⇒ 顶部按钮静态、只有列表滚，也不会出现嵌套滚动。
      //   ⚠ 只认 `[data-sidebar-scrollport]`（宿主宽栏才写）与它的结构子元素，不写哈希类名；
      //     作用域在 html[data-dshm] 内 —— 关闭 motion 立刻回到宿主行为。
      //   grid-template-rows 与宿主同值（8px / max-content / 2px / 剩余），只把最后一行
      //   从 max-content 改成 minmax(0,1fr)，regionArea 才拿得到高度。
      //   ⚠ r91（用户 m03093「连续滚动有上限、不能从头滚到尾」）：r90 让 regionArea 成了滚动体，
      //     但工作区面板自己的 `bhn1Oq_root` 被宿主写死 `height/max-height: 784px`、内层
      //     `listArea` 再自带 `overflow-y:auto` ⇒ 又变成两层滚动（外层 152 + 内层 242），
      //     滚轮先吃掉内层那一段、再交给外层，手感就是「一次只能滚一小段」。
      //     r91 把 regionArea 也降级为布局盒（overflow:hidden、高 100%），并把面板根撑满
      //     （`> div > [data-slot="sidebar.workspaces"] > div`：宿主 slot 的 inline `display:contents`
      //     壳带稳定 data-slot；列表用 `[data-sidebar-list-area]`，别再用 `[style*=…]`/`[class*=…]`
      //     这种全文档失效源），让列表（flex:1）成为**唯一**滚动体 —— 一次滚轮可从顶到底。
      css += "html[" + ATTR_ON + "] [data-sidebar-scrollport]{overflow-y:hidden!important;"
        + "grid-template-rows:8px max-content 2px minmax(0,1fr)!important;align-content:stretch!important}";
      css += "html[" + ATTR_ON + "] [data-sidebar-scrollport]>div{overflow:hidden!important;min-height:0!important;"
        + "height:100%!important;scrollbar-width:none!important}";
      css += "html[" + ATTR_ON + "] [data-sidebar-scrollport]>div>[data-slot=\"sidebar.workspaces\"]>div{"
        + "height:100%!important;max-height:100%!important;min-height:0!important;"
        + "display:flex!important;flex-direction:column!important}";
      css += "html[" + ATTR_ON + "] [data-sidebar-scrollport]>div>[data-slot=\"sidebar.workspaces\"]>div>[data-sidebar-list-area]{"
        + "flex:1 1 0%!important;min-height:0!important;height:auto!important;overflow-y:auto!important;"
        + "scrollbar-width:none!important;overscroll-behavior:contain!important}";
      // ── r113c：右栏开合时内容与轨道同步（用户「内容先动」）────────────────────
      //   实测（.probe/perf-sidebar-toggles.mjs 的 dx / 列宽）：首次展开时面板实宽
      //   420px，但 dock 的 translateX 起点是 --dsh-sidebar-width = 739px（收起态 =
      //   面板偏好宽）；两者都跑 300ms 同缓动 ⇒ 内容走 739、轨道只走 420，内容全程
      //   领先 1.76×。修法：动画期让列裁剪、内容停在终位，边界完全由轨道决定。
      //   不动轨道、不拦点击、不改任何状态；只在 [data-animating] 的几百毫秒内生效。
      //   ⚠ 列裁剪只在动画期：静止态保持宿主「列不裁剪」的约定（fixed 子层可逃逸）。
      css += "html[" + ATTR_ON + "] [data-animating] [data-rightbar-col]{overflow:clip!important}";
      //   动画结束后列宽已经是 0，但 dock 自己的 transform 过渡还要再跑 300ms（可见性也
      //   延迟 300ms 才 hidden）。若不继续裁剪，面板会在轨道关完之后整块「闪回」再滑出。
      //   已收起时列宽本来就是 0，裁剪不改变任何可见内容。
      css += "html[" + ATTR_ON + "] [data-rightbar-collapsed] [data-rightbar-col]{overflow:clip!important}";
      css += "html[" + ATTR_ON + "] [data-animating] [data-sidebar-right-panel] [data-dockkit-host=\"dock\"],"
        + "html[" + ATTR_ON + "] [data-animating] [data-sidebar-right-panel] [data-dockkit-empty],"
        + "html[" + ATTR_ON + "] [data-animating] [data-sidebar-right-panel] [data-dockkit-divider]{"
        + "transform:none!important;transition:none!important}";
      //   页签指示条自己的 transform 过渡也归零，否则它还会先滑一段。
      css += "html[" + ATTR_ON + "] [data-animating] [data-sidebar-right-panel] [class*=\"_tabCell_\"]{transition-duration:0ms!important}";
      // ── r107：关掉会话行标题跑马灯（用户 2026-12-08）──
      //   宿主 `useHoverMarquee` = `data-marquee` + `--dsh-marquee-range/--dsh-marquee-duration`
      //   驱动的 CSS 动画（`[data-marquee]{animation:arrive … forwards}` +
      //   `[data-marquee] > .travel{animation:travel … forwards}`），无条件覆盖即可：
      //   宿主那几条规则没有 `!important`，这里逐条压掉动画/遮罩/裁剪，把标题还原成
      //   「单行 + 省略号」。属性本身由 r101 的 navPrevHostMarqueeClear 在离开行时清掉。
      if (!cfg.marquee) {
        // ⚠ 必须带 `:not(#dshm-never-match)` 抬到 id 级特异性：`@dsh-external/dsh-fix-list-title`
        //   给 `[class*="sessionRow"]:hover [class*="title"]` 写了 `text-overflow:clip!important`
        //   （(0,4,1) + !important），只用属性选择器（(0,3,1)）压不住，标题会变成「硬裁掉」而不是省略号。
        css += "html[" + ATTR_ON + "] [data-row-key] [data-marquee]:not(#dshm-never-match){"
          + "animation:none!important;-webkit-animation:none!important;"
          + "mask-image:none!important;-webkit-mask-image:none!important;"
          + "text-overflow:ellipsis!important;overflow:hidden!important}";
        css += "html[" + ATTR_ON + "] [data-row-key] [data-marquee]:not(#dshm-never-match) [class*=\"_travel\"]{"
          + "animation:none!important;-webkit-animation:none!important;transform:none!important}";
      }
      return css;
    }

    let styleEl = null;
    function applyStyle() {
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        styleEl.setAttribute("data-plugin-css", "dsh-motion");
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = buildCss();
    }

    function syncRootFlags() {
      const h = document.documentElement;
      if (cfg.on) h.setAttribute(ATTR_ON, ""); else h.removeAttribute(ATTR_ON);
      if (cfg.on && cfg.far) h.setAttribute(ATTR_FAR, ""); else h.removeAttribute(ATTR_FAR);
      if (cfg.debug) h.setAttribute(ATTR_DBG, ""); else h.removeAttribute(ATTR_DBG);
      // ── r22 镜面白总量（去泛白）─────────────────────────────────────────────
      //  用户 2026-09-15：「统一的材质有点泛白，这是 wallpaper 对输入框的配置，
      //  我希望去掉这层泛白，全局统一的」。泛白 = wallpaper 配方里那层白色镜面
      //  （background-image 白 16%→5%→2% + 内高光白 32%/8%）—— 暗色主题下最刺眼。
      //  归 glass-patch 的 `--dsp-sheen` 统一控制（那一侧把它乘进**所有**玻璃面：
      //  输入框 / 菜单 / 任务框 / 队列 / 设置窗），这里只负责把它写到 body 内联样式，
      //  保证「用户在设置页拖滑杆 → 全站一起变」。取值 0 = 完全去掉（默认）。
      //  ⚠ 即使本插件关掉（cfg.on=false）也照写：材质归 glass-patch，关动效不该改材质。
      //  r105：材质总闸关闭 ⇒ 不写，并撤掉 body 内联值（这条内联样式只有本插件写；
      //  热更时旧实例留下的值也要清掉，否则 sheen 会一直停在旧数值）。
      try {
        if (cfg.material) document.body.style.setProperty("--dsp-sheen", String(cfg.sheen));
        else document.body.style.removeProperty("--dsp-sheen");
      } catch (e) { }
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ⑥b 现场诊断（round15，用户在没有 devtools 的情况下也能把事实读给我）
    //     由来：连续几轮「改了没效果」。要么页面在跑旧 bundle，要么我量的元素不是他看的那个；
    //     两种都需要**用户侧可读的判据**。这里只读三类事实，不写任何东西：
    //       ① 页面级横向溢出（底部可左右滑动的滚动条的真身）
    //       ② glass-patch 的注入版本（grep 它 <style> 里的版本标记）—— 判断是否旧 bundle
    //       ③ 本插件的运行计数（marked / exits / overflowFixed）
    // ──────────────────────────────────────────────────────────────────────────
    function diagReport() {
      const out = { version: VERSION };
      try {
        const de = document.documentElement;
        out.viewport = window.innerWidth + "x" + window.innerHeight;
        out.scrollWidth = de.scrollWidth;
        out.hOverflow = Math.max(0, de.scrollWidth - de.clientWidth);
        // 最右元素（无过滤，含不可见的）——真机若有横向滚动条，这里就是嫌疑
        let maxR = -1e9, maxEl = null;
        for (const el of document.querySelectorAll("*")) {
          let r = null; try { r = el.getBoundingClientRect(); } catch (e) { continue; }
          if (r.width === 0 && r.height === 0) continue;
          if (r.right > maxR) { maxR = r.right; maxEl = el; }
        }
        if (maxEl) {
          const c = getComputedStyle(maxEl);
          out.rightmost = maxEl.tagName.toLowerCase() + "." + String(maxEl.className || "").slice(0, 28)
            + " right=" + Math.round(maxR) + " over=" + Math.round(maxR - window.innerWidth)
            + " pos=" + c.position + " vis=" + c.visibility;
        }
        // 溢出候选清单（position 非 static 且越界，最多 3 条）
        const cand = [];
        for (const el of document.querySelectorAll("*")) {
          const r = el.getBoundingClientRect();
          if (r.right <= window.innerWidth + 1) continue;
          const c = getComputedStyle(el);
          if (c.visibility === "hidden") continue;
          if (r.width < 20) continue;
          cand.push(el.tagName.toLowerCase() + "." + String(el.className || "").slice(0, 22)
            + " +" + Math.round(r.right - window.innerWidth) + "px pos=" + c.position);
          if (cand.length >= 3) break;
        }
        out.overflowCandidates = cand;
      } catch (e) { }
      try {
        const st = document.querySelector('style[data-plugin-css="dsh-glass-patch"]');
        const txt = st ? st.textContent : "";
        const vm = /--dsp-version:\s*"([^"]+)"/.exec(txt);
        out.glassPatch = !st ? "未注入" : (vm ? vm[1] : "旧版(需硬刷新)");
      } catch (e) { out.glassPatch = "?"; }
      out.marked = markedCount; out.exits = exitCount; out.overflowFixed = overflowFixed;
      return out;
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ⑦ 装配
    // ──────────────────────────────────────────────────────────────────────────
    function mount() {
      if (!document.body) { const t = setTimeout(mount, 200); return () => clearTimeout(t); }
      syncRootFlags();
      applyStyle();
      if (cfg.material && (cfg.mat === "refract" || cfg.mat === "ios26")) { try { ensureSvg(); } catch (e) { } }
      try {
        observer = new MutationObserver(onMutations);
        // ⚠ 必须 subtree：命令面板挂在 composer 子树里，不是 portal。见 ⑤ 的说明。
        // characterData 只用于「流式在更新」的压力信号（处理函数里只计数，不做任何扫描）。
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      } catch (e) { }
      satStart();   // r31：帧节奏监测（见「主线程帧节奏饱和检测」）
      // 指针轨迹（锚点来源之一，见 anchorEl）。用捕获阶段 + passive，只写几个字段，不做布局。
      const onPtr = (e) => {
        try { ptr.x = e.clientX || 0; ptr.y = e.clientY || 0; ptr.el = e.target; ptr.at = performance.now(); } catch (err) { }
      };
      // 指针路径的浮层收窄（第三方小窗没有 role，观察器与打标路径都收不到）
      let tipTimer = null;
      const onTipScan = () => {
        if (!cfg.on) return;
        // r123：顺带确保 navbar 预览窗的小观察器已挂（O(1) 缓存；首帧发现后才建 MO）。
        try { vllnWatch(); } catch (e) { }
        if (tipTimer) clearTimeout(tipTimer);
        tipTimer = setTimeout(() => {
          tipTimer = null;
          // r71：滚动风暴里不当场扫 —— 滚动时元素从指针下滑过会不断触发 mouseover，
          //   每次都在 90ms 后全页扫 TIP_SEL（最多 300 个 tryClamp）会与滚动抢主线程。
          //   滚动结束（时间戳静默 180ms）后这一拍会自然放行，只推迟一次。
          if (scrollStorm()) { onTipScan(); return; }
          try {
            const l = document.querySelectorAll(TIP_SEL);
            // ⚠ 上限原为 12 —— 实测（round38 ⑤）用户点名的 .lc-tip / .dsh-ocg-tip 常常排在
            //   第 12 个之后，等于「根本没被修」。放宽到 300：本循环在**不需要收窄时是纯读**
            //   （getBoundingClientRect 不写样式），一次批量读只触发一次布局，代价可忽略；
            //   只有真的越界才写，而越界的通常 0–1 个。
            for (let i = 0; i < l.length && i < 300; i++) tryClamp(l[i]);
            // r120：类名工具提示（没有 role）也要被接管。TIP_SEL 里 -tip/_tip/tooltip 一族
            //   以前只走收窄、从不进 mark；这里按「尺寸像卡片 + 在指针附近 + 有表面」补接管。
            //   微型提示（≤120×32，如 .dsh-ocg-tip 115×43 / .dsh-paperclip-tip 261×31）
            //   仍然留给 tipMini，不抢它的活。
            for (let i = 0; i < l.length && i < 40; i++) {
              const el = l[i];
              if (!el.isConnected || el.hasAttribute(ATTR_MARK) || el.hasAttribute("data-dshm-exit") || el.hasAttribute("data-dshm-ghost")) continue;
              const rr = el.getBoundingClientRect();
              if (rr.width < 120 || rr.height < 32 || rr.width > 1000 || rr.height > 600) continue;
              if (ptr.x < rr.left - 140 || ptr.x > rr.right + 140 || ptr.y < rr.top - 140 || ptr.y > rr.bottom + 140) continue;
              let c2 = null; try { c2 = getComputedStyle(el); } catch (e2) { continue; }
              if (c2.visibility === "hidden" || c2.display === "none" || +c2.opacity === 0) continue;
              if (c2.position !== "fixed" && c2.position !== "absolute") continue;
              try { if (popupGlassAncestor(el)) continue; } catch (e2) { }
              mark(el, KIND_TIP);
            }
          } catch (e) { }
        }, 90);
      };
      const PTREV = ["pointerdown", "mousedown", "contextmenu", "mouseover"];
      try { for (let i = 0; i < PTREV.length; i++) document.addEventListener(PTREV[i], onPtr, { capture: true, passive: true }); } catch (e) { }
      try { document.addEventListener("mouseover", onTipScan, { capture: true, passive: true }); } catch (e) { }
      // r71：滚动风暴信号 —— capture 才能收到**容器自己**的滚动（左栏 .scrollArea 不是
      //   document 滚动）；passive 且只写一个时间戳，绝不参与滚动路径。
      const onScrollSig = (e) => {
        lastScrollTs = performance.now();
        // r76：单实例预览不跟滚动（navbar 语义），**侧栏列表**滚动即收回；
        //   聊天区流式滚动不算（否则生成中的会话每帧都会把预览收掉）。
        try {
          const t = e && e.target;
          if (t && t.querySelector && t.querySelector(NAV_ROW_SEL)) {
            navPrevListScrollTs = performance.now();
            navPrevCancelShow();
            navPrevCancelMove();
            // r86：滚动不自动重现（同滚轮语义）。
            if (navPrevRow) navPrevHideNow();
          }
        } catch (err) { }
      };
      try { document.addEventListener("scroll", onScrollSig, { capture: true, passive: true }); } catch (e) { }
      // r73：滚轮滚动 ⇒ 预览小窗立即收回（见 ④f 区的 hideHoverCardsNow/tryHoverReveal）。
      //   用 wheel 而不是 scroll：scroll 也会被程序化滚动 / 内容撑高触发，那些不该收卡；
      //   用户要的正是「滚轮一动就收回」。capture + passive；没有预览卡时 O(1) 直接返回。
      const onWheelSig = () => {
        lastWheelTs = performance.now();
        // r86：滚轮一动立即收回，并重置 1s 悬浮计时（不再自动重现）。
        try { navPrevWheelHide(); } catch (e) { }
        if (!cfg.on || !hoverLiveN) return;
        try { hideHoverCardsNow(); } catch (e) { }
      };
      try { document.addEventListener("wheel", onWheelSig, { capture: true, passive: true }); } catch (e) { }
      // 指针静止判据（揭示时机）：只写时间戳，不做任何 DOM 查询。
      const onPtrMoveSig = () => { lastPtrMoveTs = performance.now(); };
      try { document.addEventListener("pointermove", onPtrMoveSig, { capture: true, passive: true }); } catch (e) { }
      // r76：会话行预览小窗（单实例）。capture 拦 pointerover ⇒ 宿主 HoverCard 永不挂载
      //   （换行不再有「卸载 + 挂载新卡」的 125–200ms 空窗与全文档 style recalc）；
      //   内容与位置由常驻元素自己更新（内容即换 + top .14s，照 navbar 语义）。
      const onNavHover = (e) => {
        try {
          if (!cfg.on || !navPrevReady) return;
          // r86：滚轮/列表滚动会把行滚到指针下并补发 pointerover —— 那不是「悬停」，
          //   不能借此开始 1s 计时（否则滚完 1s 小窗自己冒出来）。
          if (wheelStorm() || navPrevListStorm()) { navPrevCancelShow(); return; }
          const t = e.target;
          if (!t || t.nodeType !== 1 || !t.closest) return;
          const row = t.closest(NAV_ROW_SEL);
          if (row) {
            e.stopImmediatePropagation();
            // r83：行间缝隙（2px）穿行时，上一行的 pointerout 会排一个 140ms 隐藏；
            //   若不在这里取消，指针已经停在新行上，小窗仍会在 140ms 后自己关掉。
            navPrevCancelHide();
            const shown = !!(navPrevEl && navPrevEl.style.display !== "none" && !navPrevOuting);
            // r81：同一行内的 pointerover（子元素之间移动）不重做任何事 —— 这是此前的主要空转。
            if (shown && navPrevRow === row) return;
            // r81：换行只换内容、窗口不动；停留满 0.5s 才平移过去。未显示 ⇒ 悬停满 1s 才出现。
            if (shown && navPrevRow && navPrevRow !== row) navPrevQueueSwap(row);
            else navPrevScheduleShow(row);
            return;
          }
          if (t.closest("[" + NAV_PREVIEW_ATTR + "]")) return;
          // r81：宿主重渲染会补发「非行目标」的合成 pointerover（指针其实仍在行上）；
          //   若此时已经在另一行上，绝不能把它当成「离开行」去 scheduleHide（会清掉 0.5s 平移定时器）。
          if (navPrevRowAtPoint(e.clientX, e.clientY)) return;
          // r83：指针在行与行之间的缝隙（2px）里时，elementFromPoint 命中不到行，
          //   但指针仍在列表中 ⇒ 不是「离开」，不要排隐藏（否则扫行会闪关）。
          if (navPrevNearRowAt(e.clientX, e.clientY, t)) return;
          if (navPrevRow) navPrevScheduleHide(90);
        } catch (err) { }
      };
      try { document.addEventListener("pointerover", onNavHover, { capture: true, passive: false }); } catch (e) { }
      const onNavOut = (e) => {
        try {
          // r78：不能要求 navPrevRow 非空 —— 延迟出现期间（还没显示）离开行也必须取消倒计时。
          if (!navPrevReady) return;
          const t = e.target;
          if (!t || !t.closest) return;
          const row = t.closest(NAV_ROW_SEL);
          if (!row) return;
          // r101：宿主 0.2.3 把标题跑马灯换成了 `data-marquee` + CSS 动画（range/0.03ms、
          //   animation-fill-mode: forwards 定格）。下面的 stopImmediatePropagation 会拦掉
          //   行上的 pointerout，宿主 React 收不到 onPointerLeave ⇒ useHoverMarquee 的 rest()
          //   永不执行 ⇒ 动画永远留在滚出状态（用户 m00001「移开鼠标还在滚」）。离开行时由
          //   这里统一收掉：删 data-marquee + 两个 CSS 变量，CSS 动画一删即回原位。
          try { navPrevHostMarqueeClear(navPrevTitleOf(row)); } catch (e) { }
          if (navPrevMarqueeRow === row) navPrevMarqueeStop();
          // r82：行上的 pointerout 基本是宿主 React 的 hover 记账（pointerover 已被拦，宿主从未进入这行），
          //   但每次扫行它仍要跑一遍合成 enter/leave（4× 节流实测单次 7–12ms）。在 capture 阶段拦掉，
          //   减少扫行时主线程的空转；行/侧栏的视觉状态走 CSS :hover，不受影响。
          //   引导期（navPrevBootRow 非空）例外：那时正需要宿主收到 pointerout 去收掉模板卡，
          //   拦掉会让那张卡永远留在 DOM 里（实测离屏在 -5999，还会被别的探针当成"第一个已打标元素"）。
          if (!navPrevBootRow) e.stopImmediatePropagation();
          const to = e.relatedTarget;
          if (to && to.closest && to.closest(NAV_ROW_SEL)) return;   // 行间移动交给 pointerover
          // r81：宿主 React 重渲染会替换行节点，Chrome 会对被移除节点补发 relatedTarget=null 的
          //   pointerout ⇒ 指针其实还停在行上。用指针位置复核，避免「静止不动也被判离开」
          //   （否则每帧 cancel 掉 0.5s 平移定时器 ⇒ 停留永不生效）。
          if (navPrevRowAtPoint(e.clientX, e.clientY)) return;
          // r83：行与行之间只有 2px 缝隙，指针穿过缝隙时 elementFromPoint 命中不到行；
          //   只要还在会话列表容器内就不算「离开侧栏」，不要排隐藏（否则扫行时小窗会闪关）。
          navPrevCancelShow();
          if (navPrevNearRowAt(e.clientX, e.clientY, t)) return;
          navPrevScheduleHide(140);
        } catch (err) { }
      };
      try { document.addEventListener("pointerout", onNavOut, { capture: true, passive: true }); } catch (e) { }
      // r101：点击/离开文档时补一刀 resetTitles —— 宿主的 data-marquee 可能挂在没有预览卡的
      //   行上（悬停不足 1s 就走），不能只依赖 navPrevHideNow。
      const onNavClick = () => { try { navPrevCancelShow(); navPrevCancelMove(); if (navPrevRow) navPrevHideNow(); navPrevResetTitles(); } catch (e) { } };
      try { document.addEventListener("click", onNavClick, { capture: true, passive: true }); } catch (e) { }
      // ⚠ pointerleave 不冒泡，但 document 的 capture 监听会收到每个后代的 pointerleave。
      //   只有 relatedTarget 为空才是「真正离开文档」；行间移动（relatedTarget=新行/新元素）
      //   不能当成离开，否则刚换行就播退场（r77 首测 C1/C4 的「换行冒出 150ms 退场动画」）。
      const onNavLeaveDoc = (e) => {
        try {
          if (e && e.relatedTarget) return;
          navPrevCancelShow();
          navPrevCancelMove();
          if (navPrevRow) navPrevHideNow(true);
          navPrevResetTitles();
        } catch (err) { }
      };
      try { document.addEventListener("pointerleave", onNavLeaveDoc, { capture: true, passive: true }); } catch (e) { }
      // 启动引导：等侧栏渲染完，合成一次 hover 把宿主卡模板抓下来。
      navPrevScheduleBoot(NAV_BOOT_MS);
      // r21 点击补扫：display:none↔block 切换的浮层（酒馆 `#tavern-session-preset-panel` 等）
      // 没有 childList 变更，观察器看不见它的打开。点开它的那次点击就是最准的时机：
      // capture 监听 document 的 click（先于 React 根容器的冒泡处理），rAF 时 React 已把
      // 翻转提交到 DOM ⇒ 扫到可见态直接打标（延迟约一帧）；300ms 再扫一次兜住异步渲染。
      // 代价：一次 querySelectorAll + 未打标候选的字符串检查，已打标的走 hasAttribute 快路径。
      let clickScanT = null;
      let lastClickScanAt = 0;
      const onClickScan = () => {
        if (!cfg.on || !cfg.glass) return;
        // 节流（2026-10-21）：连点/双击/拖拽起手会在同一批里反复触发 capture click。
        // scan() 是全页 querySelectorAll + 未打标候选的样式判定，是本插件 per-click 最大开销。
        const now = performance.now();
        if (now - lastClickScanAt < 80) return;
        lastClickScanAt = now;
        try { requestAnimationFrame(() => { try { scan(); } catch (e) { } }); } catch (e) { }
        if (clickScanT) { try { clearTimeout(clickScanT); } catch (e) { } }
        try {
          clickScanT = setTimeout(() => {
            clickScanT = null;
            try { if (cfg.on && cfg.glass) scan(); } catch (e) { }
          }, 300);
        } catch (e) { }
      };
      try { document.addEventListener("click", onClickScan, { capture: true, passive: true }); } catch (e) { }
      // r30：图片放大 —— 记录点击源矩形（FLIP 起点）+ 拦截 close/Escape 播退场。
      // 注册时机：本插件在 mount() 里注册，早于任何灯箱组件挂载 ⇒ window capture
      // 先于组件的 keydown 监听执行，Escape 才能被接管。
      try { document.addEventListener("pointerdown", (e) => { try { pickZoomSrc(e.target); } catch (err) { } }, { capture: true, passive: true }); } catch (e) { }
      try {
        document.addEventListener("pointerdown", onSqPointer, { capture: true, passive: true });
        document.addEventListener("pointermove", onSqPointer, { capture: true, passive: true });
        document.addEventListener("pointerup", onSqPointer, { capture: true, passive: true });
        document.addEventListener("pointercancel", onSqPointer, { capture: true, passive: true });
      } catch (e) { }
      try {
        window.addEventListener("wheel", onQuietAll, { capture: true, passive: true });
        window.addEventListener("keydown", onQuietAll, { capture: true, passive: true });
      } catch (e) { }
      try { document.addEventListener("click", onZoomClick, { capture: true, passive: false }); } catch (e) { }
      try { window.addEventListener("keydown", onZoomKey, { capture: true, passive: false }); } catch (e) { }
      // r32：P1 微动效（设置页签切换 / 右侧栏展开收起）。不拦则完全无副作用；
      // 只有「收起右侧边栏」会在捕获阶段拦下、播完收回再重放 click（与灯箱同套路）。
      try { document.addEventListener("click", onUiClick, { capture: true, passive: false }); } catch (e) { }
      // 用 CSS 动画自己的事件来界定「动画窗口」，比 MutationObserver 扫子树便宜得多。
      // 远距动画用它开 contain:paint 窗口；近距动画用它起/收阴影代理。
      // 各加一个兜底定时器防止 animationend 被中断后标志黏住。
      // r106：contain:paint 窗口按**动画条数**计数。旧版是单例：第二条 far-in 开始时
      //   第一条的 animationend 就把窗口替所有人关掉；420ms 兜底也在每次开始时被重置。
      let animTimer = null, animN = 0;
      const animWindowOff = () => {
        animN = 0;
        if (animTimer) { try { clearTimeout(animTimer); } catch (e) { } animTimer = null; }
        document.documentElement.removeAttribute(ATTR_ANIM);
      };
      // r106：unmark→mark 重打标后，上一代的 animationcancel 才派发。元素此刻已经在跑
      //   同名新动画 ⇒ 这次取消不能释放新名额、也不能收掉新代理。
      const superseded = (e) => {
        if (e.type !== "animationcancel") return false;
        try {
          const list = e.target.getAnimations ? e.target.getAnimations() : [];
          for (let i = 0; i < list.length; i++) {
            if (list[i].animationName === e.animationName && list[i].playState === "running") return true;
          }
        } catch (err) { }
        return false;
      };
      const onAnimStart = (e) => {
        if (e.animationName === "dshm-far-in") {
          // 插入时可能还是 display:none / 未摆位 ⇒ 入场那一刻补记一次真实几何。
          try { if (isDialogEl(e.target)) trackFar(e.target); } catch (err) { }
          animN++;
          document.documentElement.setAttribute(ATTR_ANIM, "");
          if (animTimer) { try { clearTimeout(animTimer); } catch (err) { } }
          animTimer = setTimeout(animWindowOff, 420);
          return;
        }
        // ⚠ 代理在这里（而不是 mark() 里）建：mark() 是同步路径，可能被
        //   探针在一次 evaluate 里连续调 set(on/off) 触发；放到动画事件里
        //   既不影响那条「同步快照零差异」的取证口径，也避免在观测回调里做布局。
        if (e.animationName === "dshm-glass-clip") queueShade(e.target);   // r66-perf：同帧批量建代理（见 prepareShade/commitShades）
      };
      const onAnimEnd = (e) => {
        if (e.animationName === "dshm-far-in") {
          if (animN > 1) { animN--; return; }
          animWindowOff();
          return;
        }
        if (superseded(e)) return;
        if (e.animationName === "dshm-glass-clip") { animRelease(e.target); removeShade(e.target, true); }
        // 无锚点浮层（data-dshm-noclip）只跑 tf ⇒ 也必须在这里还名额，否则要等兜底
        // setTimeout(dur+500) 才释放，会白占 500ms 预算。
        else if (e.animationName === "dshm-glass-tf") {
          // ⚠ r27b：这里**不能**摘 CARRY_ATTR。摘掉的瞬间 carry 规则失效，基础
          //   `[data-dshm-glass]` 规则重新命中同一元素，clip+tf 两条液态入场动画会
          //   从头再播一遍 —— 用户报的「切换完成后弹窗四角闪烁/延伸」就是它。
          //   标记保留到 unmark（卡片卸载/设置重扫）为止；carry 动画已结束，不会重播。
          animRelease(e.target);
        }
      };
      try {
        document.addEventListener("animationstart", onAnimStart, true);
        document.addEventListener("animationend", onAnimEnd, true);
        document.addEventListener("animationcancel", onAnimEnd, true);
      } catch (e) { }
      scan();

      window.__dshMotion = {
        cfg: () => Object.assign({}, cfg),
        set: (patch) => {
          const prev = { mode: cfg.glassMode, ab: cfg.aberration, mat: cfg.mat };
          Object.assign(cfg, patch || {});
          // r62：降级纯色底的不透明度（0–1）。null / 非数 = 「未设置」，回落到 paint-budget 的旧值；
          //      0 是**合法值**（全透明），不能用 `!d` 之类的真值判断把它吞成默认。
          if (patch && ("degradeAlpha" in patch)) {
            const d = patch.degradeAlpha;
            cfg.degradeAlpha = (d === null || d === undefined || !isFinite(+d))
              ? null : Math.max(0, Math.min(1, +d));
          }
          syncSpring(patch);
          // 滤镜图里烧死了「模式」和「色散强度」⇒ 这两项一变就必须整批重建
          const needPurge = (cfg.glassMode !== prev.mode)
            || (cfg.glassMode === "aberration" && cfg.aberration !== prev.ab)
            || (cfg.mat !== prev.mat);
          if (needPurge) purgeFilters();
          // 退出实验档时把那个 0×0 的 SVG 容器也一并收掉，别在 body 上留垃圾
          if ((!cfg.material || (cfg.mat !== "refract" && cfg.mat !== "ios26")) && svgEl) {
            try { svgEl.remove(); } catch (e) { }
            svgEl = null; defsEl = null;
          }
          saveCfg(); syncRootFlags(); applyStyle(); refreshFilters();
          // 先还原再重新打标 ⇒ 所有行内值立刻生效且不会逐次漂移
          unmarkAll();
          if (cfg.on && cfg.glass) scan();
          return Object.assign({}, cfg);
        },
        on: () => window.__dshMotion.set({ on: true }),
        off: () => window.__dshMotion.set({ on: false }),
        rescan: () => { scan(); return markedCount; },
        diag: diagReport,
        // r40：右栏开合事件流水（排查「单次点击 收起后又凸现」用；用户控制台可见）
        dbgRsb: () => uiRsbLog.slice(),
        clearRsbLog: () => { uiRsbLog = []; return true; },
        resetMarkPerf: () => { markPerf.n = 0; markPerf.ms = 0; markPerf.max = 0; markPerf.geo = 0; markPerf.mat = 0; markPerf.anim = 0; markPerf.r1 = 0; markPerf.r2 = 0; markPerf.r3 = 0; markPerf.r4 = 0; return true; },
        stats: () => ({
          on: cfg.on, marked: markedCount, skipped: skipped,
          tips: !!cfg.tips, unifySolid: !!cfg.unifySolid,
          // r27：悬浮预览卡（会话/工作区行 HoverCard）—— 换行 carry 次数 / 首次出现次数。
          //   carry 卡也进 marked（液态材质照旧），这里单独计数方便回归断言。
          carry: { total: carryCount, first: carrySkipped },
          // r71：滚动风暴下的悬浮卡性能 —— 跨批换行被接手的次数 / 首卡降级 veil 的次数。
          //   快速滚动时应该看到 swap 持续增长、first 不再暴涨（修复前是 15 次完整液态入场）。
          // r73：hidden=当前被「滚轮收回」藏着的卡数；wheel=收回批次数；reveal=重新淡入次数。
          //   storm 仍是 scroll 时间戳口径（r71），wheel 口径见 wheelStorm()。
          // r74：pin=钉位切换次数（相邻行：位置不动、只换内容）；cross=旧卡静态垫层淡出次数。
          hoverPerf: { swap: hoverSwapCount, fast: hoverFastCount, storm: scrollStorm(), hidden: syncHoverHidden(), wheel: hoverWheelN, reveal: hoverRevealN, pin: hoverPinN, nav: { ready: navPrevReady, capture: navPrevCapN, show: navPrevShowN, swap: navPrevSwapN, fail: navPrevFailN, in: navPrevInN, out: navPrevOutN, pin: navPrevPinN, move: navPrevMoveN } },
          gel: { pressed: gelPressCount },
          // r28：上下文洞察 hovertip —— 跨格 carry（连贯气泡）次数 / 首次出现次数。
          tipSwap: { total: tipSwapCount, first: tipFirstCount },
          // r69：第三方微型提示（④g）—— 在管提示的入场/退场次数、被搬走的重复 title 数、
          //   当前在管数、闸门拒绝数。用户报的是「消失动效不完善 + 重复气泡」，这两条用它断言。
          tipMini: { in: tipMiniInN, out: tipMiniOutN, titles: tipMiniTitleN, live: tipMiniLive.size, skip: tipMiniSkip },
          obs: { recs: obs.recs, nodes: obs.nodes, ms: Math.round(obs.ms * 100) / 100, defer: obs.defer, flush: obs.flush },
          // r113b：侧栏 :has() 静默窗口（on=当前是否已摘规则；removed/restored 是累计条数）
          sq: { on: !!sqSaved, removed: sqRemovedN, restored: sqRestoredN },
          markPerf: {
            n: markPerf.n, ms: +markPerf.ms.toFixed(2), max: +markPerf.max.toFixed(2),
            geo: +markPerf.geo.toFixed(2), mat: +markPerf.mat.toFixed(2), anim: +markPerf.anim.toFixed(2),
            r1: +markPerf.r1.toFixed(2), r2: +markPerf.r2.toFixed(2), r3: +markPerf.r3.toFixed(2), r4: +markPerf.r4.toFixed(2),
            rest: +(markPerf.ms - markPerf.geo - markPerf.mat - markPerf.anim).toFixed(2)
          },
          // 各族浮层的实时打标数（第七轮推广后，用它一眼看出「哪一族没被收到」）
          byKind: (() => {
            const o = { menu: 0, tip: 0 };
            try {
              const l = document.querySelectorAll("[" + ATTR_MARK + "]");
              for (let i = 0; i < l.length; i++) { const k = l[i].getAttribute("data-dshm-kind") || "menu"; o[k] = (o[k] || 0) + 1; }
            } catch (e) { }
            return o;
          })(),
          mat: cfg.mat, mode: cfg.glassMode, aberration: cfg.aberration,
          spring: { response: cfg.response, damping: cfg.damping, dur: springCurve(cfg.response, cfg.damping, 8).durationMs, from: cfg.from, bubble: cfg.bubble, morph: cfg.bubble > 0,
            warp: cfg.warp, overshoot: springCurve(cfg.response, cfg.damping, 64).overshootPct, overshootCfg: cfg.overshoot },
          forceMotion: !!cfg.forceMotion,
          // ⚠⚠ 这里**不能**再写一个 `spring:` 键！上面那行的 `spring` 是算出来的弹簧对象
          //   （`spring.dur` 被设置页的预览读去当动画时长）。同名键会把它整个覆盖成布尔值 ⇒
          //   `--dshm-pv-dur` 变成 `undefinedms` ⇒ 预览那条 `animation` 声明整条失效。
          //   第七轮就是这么踩的：`motion-overshoot-verify` 的 ③ 段 4 条断言当场挂掉。
          //   布尔位一律用 `*On` 后缀，别再和对象重名。
          far: cfg.far, glass: cfg.glass, tips: cfg.tips, unifySolid: cfg.unifySolid, springOn: cfg.spring,
          reduceMotion: (() => { try { return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { return false; } })(),
          motionActive: !(() => { try { return !cfg.forceMotion && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })(),
          shades: shadesAlive, exits: exitCount, overflowFixed: overflowFixed, exitOn: !!cfg.exit,
          // r30：图片放大（ImageLightbox）—— 开/关各计一次，open=当前是否有灯箱被接管。
          zoom: { opens: zoomOpens, exits: zoomExits, open: !!zoomDlg, exiting: zoomExiting },
          // r32：P1 微动效计数（设置页签切换 / 右侧栏展开收起），probes/verify-r32.mjs 判据用。
          ui: { tabs: uiTabs, panels: uiPanels },
          // 并发指标（2026-10-21）：A/B 与「限制并行动画数量」的直接判据
          anim: { active: animActive.size, peak: animPeak, cap: animCap(), skipped: animSkipped, dur: animDurMs },
          // 流式/高负载降级状态（r25）：busy=当前是否在降级窗口、degraded=已降级的入场数
          busy: (() => {
            const now = busyNow();
            return {
              now: now,
              lastLongAgoMs: Math.round(performance.now() - lastLongAt),
              lastLongMs: Math.round(lastLongMs),
              longN: longN,
              elRate: Math.round(elRate),
              charRate: Math.round(charRate),
              satOn: satNow(), satP50: Math.round(satP50), satP95: Math.round(satP95), satSlow: Math.round(satSlow * 100),
              degraded: busyDegraded,
              exitSkipped: busyExitSkips,
              guard: !!cfg.busyGuard
            };
          })(),
          exitBudget: {
            active: exitActiveN, peak: exitPeak, cap: exitCap(), skipped: exitSkipped,
            // r67：低成本退场通道（纯 opacity / translate）+ 复用/克隆/批处理/同步成本。
            cheap: { active: exitCheapN, peak: exitCheapPeak, cap: exitCheapCap(), skipped: exitCheapSkipped, count: exitCheapCount },
            overBudget: exitOverBudget,     // 超 maxExit 预算后降级为纯淡出的 morph 次数（旧版是直接消失）
            reuse: exitReuseN, clone: exitCloneN, batched: exitBatched,
            costMs: Math.round(exitCostMs * 100) / 100,
            costMaxMs: Math.round(exitCostMax * 100) / 100,
            costN: exitCostN
          },
          rootCacheHit: rootCacheHit,
          filters: Array.from(filterIds.values()).map((f) => ({ key: f.key, id: f.id, map: f.map, disp: f.disp, primitives: f.nodes.length })),
          svg: !!(svgEl && svgEl.isConnected), style: !!(styleEl && styleEl.isConnected)
        })
      };

      return () => {
        try { satStop(); } catch (e) { }
        try { if (observer) observer.disconnect(); } catch (e) { }
        try { for (let i = 0; i < PTREV.length; i++) document.removeEventListener(PTREV[i], onPtr, { capture: true }); } catch (e) { }
        try { document.removeEventListener("mouseover", onTipScan, { capture: true }); } catch (e) { }
        try { document.removeEventListener("scroll", onScrollSig, { capture: true }); } catch (e) { }
        // r73：滚轮收回链路的监听与定时器一并收掉（否则 set(off) 后定时器还会跑）。
        try { document.removeEventListener("wheel", onWheelSig, { capture: true }); } catch (e) { }
        try { document.removeEventListener("pointermove", onPtrMoveSig, { capture: true }); } catch (e) { }
        // r76：单实例预览的监听 / 定时器 / 常驻元素一并收掉。
        try { document.removeEventListener("pointerover", onNavHover, { capture: true }); } catch (e) { }
        try { document.removeEventListener("pointerout", onNavOut, { capture: true }); } catch (e) { }
        try { document.removeEventListener("click", onNavClick, { capture: true }); } catch (e) { }
        try { document.removeEventListener("pointerleave", onNavLeaveDoc, { capture: true }); } catch (e) { }
        try { if (navPrevHideT) { clearTimeout(navPrevHideT); navPrevHideT = 0; } } catch (e) { }
        try { if (navPrevBootT) { clearTimeout(navPrevBootT); navPrevBootT = 0; } } catch (e) { }
        try { if (navPrevRevealT) { clearTimeout(navPrevRevealT); navPrevRevealT = 0; } } catch (e) { }
        try { if (navPrevShowT) { clearTimeout(navPrevShowT); navPrevShowT = 0; } } catch (e) { }
        navPrevShowRow = null;
        try { navPrevCancelMove(); } catch (e) { }
        try { navPrevMarqueeStop(); } catch (e) { }
        try { if (navPrevEl && navPrevEl.parentNode) navPrevEl.parentNode.removeChild(navPrevEl); } catch (e) { }
        navPrevEl = null; navPrevReady = false; navPrevRow = null; navPrevBootRow = null; navPrevListEl = null;
        try { if (hoverRevealTimer) { clearTimeout(hoverRevealTimer); hoverRevealTimer = null; } } catch (e) { }
        try { document.removeEventListener("click", onClickScan, { capture: true }); } catch (e) { }
        try { if (tipTimer) clearTimeout(tipTimer); } catch (e) { }
        try { if (clickScanT) clearTimeout(clickScanT); } catch (e) { }
        ptr.el = null; ptr.at = -1e9;
        try {
          document.removeEventListener("animationstart", onAnimStart, true);
          document.removeEventListener("animationend", onAnimEnd, true);
          document.removeEventListener("animationcancel", onAnimEnd, true);
        } catch (e) { }
        try { if (animTimer) clearTimeout(animTimer); } catch (e) { }
        document.documentElement.removeAttribute(ATTR_ANIM);
        observer = null;
        unmarkAll();
        // 兜底：万一有代理因为异常路径没被 unmark 带到，这里按属性全清一遍
        try { const l = document.querySelectorAll("[" + SHADE_ATTR + "]"); for (let i = 0; i < l.length; i++) l[i].remove(); } catch (e) { }
        try { const l2 = document.querySelectorAll("[data-dshm-exit]"); for (let i = 0; i < l2.length; i++) l2[i].remove(); } catch (e) { }
        shadesAlive = 0;
        try { if (svgEl) svgEl.remove(); } catch (e) { }
        try { if (styleEl) styleEl.remove(); } catch (e) { }
        svgEl = null; defsEl = null; styleEl = null;
        filterIds.clear();
        try { delete window.__dshMotion; } catch (e) { }
        const h = document.documentElement;
        h.removeAttribute(ATTR_ON); h.removeAttribute(ATTR_FAR); h.removeAttribute(ATTR_DBG);
      };
    }

    // ──────────────────────────────────────────────────────────────────────────
    //  ⑧ 设置页签（settings.section）
    //     真机观感只能在真机上定，所以把旋钮交出去，改完立刻生效。
    // ──────────────────────────────────────────────────────────────────────────
    // ──────────────────────────────────────────────────────────────────────────
    //  ⑧ 设置页签（settings.section）
    //     r55 重做：版式参考宿主里 dsh-cost-meter「显示」页的 UI 语言 ——
    //     标题 + 分段页签 + 左实时预览 / 右「调整组件」检查器 + 底部折叠的高级设置。
    //     视觉全部走 DSH token（暗/亮主题都成立），只保留 settings.section 的注册契约。
    // ──────────────────────────────────────────────────────────────────────────
    function makeSection() {
      const React = require("react");
      const h = React.createElement;

      // 图标只画两笔：不依赖字体，也不引入外部资源。
      const IconReplay = () => h("svg", { width: 13, height: 13, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M13.2 8a5.2 5.2 0 1 1-1.52-3.68" }),
        h("path", { d: "M13.4 2.4v2.9h-2.9" }));
      const IconCheck = () => h("svg", { width: 12, height: 12, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M3 8.4 6.3 11.7 13 4.6" }));

      // 预设 = 一组几何 + 弹簧参数。刻意只覆盖「手感」不覆盖材质。
      const PRESETS = [
        { key: "std", label: "标准", cfg: { bubble: 34, warp: 0.26, lift: 18, from: 0.9, response: 280, overshoot: 10.69 } },
        { key: "soft", label: "轻柔", cfg: { bubble: 22, warp: 0.16, lift: 10, from: 0.94, response: 360, overshoot: 3 } },
        { key: "bouncy", label: "弹跳", cfg: { bubble: 34, warp: 0.3, lift: 20, from: 0.88, response: 250, overshoot: 16 } },
        { key: "snappy", label: "迅捷", cfg: { bubble: 16, warp: 0.1, lift: 8, from: 0.97, response: 190, overshoot: 0 } }
      ];
      function presetHit(c, p) {
        const near = (a, b, e) => Math.abs((+a) - b) <= e;
        return near(c.bubble, p.cfg.bubble, 0.02) && near(c.warp, p.cfg.warp, 0.002) && near(c.lift, p.cfg.lift, 0.02)
          && near(c.from, p.cfg.from, 0.002) && near(c.response, p.cfg.response, 0.02) && near(c.overshoot, p.cfg.overshoot, 0.06);
      }

      // ── 设置页专用控件（都是无状态的小函数组件）──────────────────────────
      function Switch(p) {
        return h("label", { className: "dshm-set-switch", title: p.title || "" },
          h("span", null, p.label),
          h("input", { type: "checkbox", checked: !!p.checked, onChange: (e) => p.onChange(e.target.checked) }));
      }
      function Range(p) {
        const min = p.min, max = p.max;
        const v = (p.value === undefined || p.value === null || !isFinite(p.value)) ? min : +p.value;
        const pct = max === min ? 0 : Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));
        return h("div", { className: "dshm-set-field", title: p.tip || "" },
          h("div", { className: "dshm-set-field-head" }, h("span", null, p.label), h("b", null, v + (p.unit || ""))),
          h("input", {
            type: "range", className: "dshm-set-range", min: min, max: max, step: p.step, value: v,
            style: { "--dshm-set-pct": pct.toFixed(1) + "%" },
            onChange: (e) => p.onChange(parseFloat(e.target.value))
          }));
      }
      function Select(p) {
        return h("div", { className: "dshm-set-field" },
          h("div", { className: "dshm-set-field-head" }, h("span", null, p.label)),
          h("div", { className: "dshm-set-selectwrap" },
            h("select", { className: "dshm-set-select", value: p.value, onChange: (e) => p.onChange(e.target.value) },
              (p.options || []).map((o) => h("option", { key: o.value, value: o.value }, o.label)))));
      }

      return function MotionSection() {
        const [, force] = React.useState(0);
        const [tab, setTab] = React.useState("near");
        const [play, setPlay] = React.useState(0);
        const [slow, setSlow] = React.useState(false);
        const api = window.__dshMotion;
        const c = (api && api.cfg && api.cfg()) || {};
        const upd = (patch) => { if (api && api.set) { api.set(patch); force((n) => n + 1); } };
        const bump = () => setPlay((p) => p + 1);
        const st = (api && api.stats) ? api.stats() : null;
        const dg = (api && api.diag) ? api.diag() : null;
        let reduced = false;
        try { reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) { }

        const dur = (st && st.spring ? st.spring.dur : 438) || 438;
        const zeta = st && st.spring ? st.spring.damping : 0.58;
        const overshootPct = st && st.spring ? st.spring.overshoot : 10.69;
        const version = dg && dg.version ? dg.version : VERSION;
        const matLabel = !c.material ? "已停用（只留动效）"
          : c.mat === "refract" ? "液态折射（实验）"
            : c.mat === "ios26" ? "iOS 26 液态玻璃"
              : c.mat === "window" ? "照抄设置窗" : "跟随后台";

        // ── 运行中会话的「降级纯色底」不透明度（r62）─────────────────────────
        //   用户口径：这是**独立**的透明度选项，不跟壁纸的玻璃透明度走，且范围要够大。
        //   归 motion 自己存（cfg.degradeAlpha，0–1），设置页挂载/变化时推给
        //   dsh-paint-budget —— 它只把值写进 CSS 变量，不参与决策。
        //   null = 还没在本页调过 ⇒ 显示并沿用 paint-budget 的 tintAlpha（老配置 44% 不丢）。
        const degradeAlpha = (() => {
          const d = c.degradeAlpha;
          if (d === null || d === undefined || !isFinite(+d)) return null;
          return Math.max(0, Math.min(1, +d));
        })();
        React.useEffect(() => {
          if (degradeAlpha === null) return;
          try {
            const p = window.__dshPaintBudget;
            if (p && p.set) p.set({ tintAlpha: degradeAlpha });
          } catch (e) { }
        }, [degradeAlpha]);

        // ── 近距预览：几何与主弹窗逐参数同源（248×88 的模型选择器）──────────
        const PVW = 248, PVH = 88, PVR = 18;
        const pvBubble = Math.max(0, Math.min(c.bubble === undefined ? 34 : +c.bubble, PVW, PVH));
        const pvFrom = Math.max(0.3, Math.min(1.05, c.from === undefined ? 0.9 : +c.from));
        const pvWarp = Math.max(0, Math.min(0.5, c.warp === undefined ? 0.26 : +c.warp));
        const pvLift = Math.max(0, Math.min(60, c.lift === undefined ? 18 : +c.lift));
        const pvLeft = Math.max(0, Math.min(PVW - pvBubble, PVW / 2 - pvBubble / 2));
        const pvTop = Math.max(0, PVH - pvBubble);
        const pvVars = {
          "--dshm-pv-ct": pvTop.toFixed(1) + "px",
          "--dshm-pv-cr": (PVW - pvLeft - pvBubble).toFixed(1) + "px",
          "--dshm-pv-cb": (PVH - pvTop - pvBubble).toFixed(1) + "px",
          "--dshm-pv-cl": pvLeft.toFixed(1) + "px",
          "--dshm-pv-r0": (pvBubble / 2).toFixed(1) + "px",
          "--dshm-pv-r1": PVR + "px",
          "--dshm-pv-sx": (pvFrom * (1 - pvWarp)).toFixed(4),
          "--dshm-pv-sy": pvFrom.toFixed(4),
          "--dshm-pv-dy": pvLift + "px",
          "--dshm-pv-dur": ((slow ? 4 : 1) * dur) + "ms",
          transformOrigin: "50% 100%"
        };
        // 拖滑杆就自动重播 —— 「改了马上看得见」是这个预览存在的唯一理由。
        // 但连续拖动时每个 input 都重播会让动画一直在第 0 帧打转，看起来像「没动」；
        // 这里去抖 140ms：拖动过程中只更新参数，松手后补一次完整重播。
        const pvSig = [pvBubble, pvFrom, pvWarp, pvLift, dur, !!c.spring, slow].join("|");
        const pvTimer = React.useRef(0);
        const pvFirst = React.useRef(true);
        React.useEffect(() => {
          // 首帧由「元素挂载即跑 CSS 动画」负责，这里只处理**后续**参数变化；
          // 否则打开设置 / 切回近距页签时会在 140ms 后把刚播的动画再重启一遍。
          if (pvFirst.current) { pvFirst.current = false; return; }
          if (pvTimer.current) clearTimeout(pvTimer.current);
          pvTimer.current = setTimeout(() => { pvTimer.current = 0; setPlay((p) => p + 1); }, 140);
          return () => { if (pvTimer.current) { clearTimeout(pvTimer.current); pvTimer.current = 0; } };
        }, [pvSig]);

        const farDur = (slow ? 4 : 1) * 280;
        const tipDur = (slow ? 4 : 1) * 204;
        const TABS = [
          { key: "near", label: "近距弹窗", size: "模型选择器 · 248×88" },
          { key: "far", label: "远距弹窗", size: "设置窗 · 280ms" },
          { key: "tip", label: "悬浮提示", size: "提示气泡 · 204ms" }
        ];
        const tabMeta = TABS.find((t) => t.key === tab) || TABS[0];
        const chooseTab = (k) => { setTab(k); setPlay((p) => p + 1); };
        const resetAll = () => {
          try { localStorage.removeItem(CFG_KEY); } catch (e) { }
          if (api && api.set) api.set(Object.assign({}, DEFAULTS));
          setTab("near"); setSlow(false);
          force((n) => n + 1); setPlay((p) => p + 1);
        };

        // ── 三个预览场景 ───────────────────────────────────────────────────
        const nearScene = h("div", { className: "dshm-set-near" },
          h("div", { className: "dshm-set-specimen", title: "点击重播", onClick: bump },
            h("i", { className: "dshm-set-spec-tag" }, "点击重播"),
            h("div", { key: play, className: "dshm-pv dshm-set-pop", "data-play": "", style: pvVars },
              h("div", { className: "dshm-set-menu-row" },
                h("span", null, "DeepSeek V4"),
                h("em", null, "1M")),
              h("div", { className: "dshm-set-menu-row" },
                h("span", null, "DeepSeek R1"),
                h(IconCheck, null)))),
          h("div", { className: "dshm-set-composer" },
            h("div", { className: "dshm-set-composer-line" }, "给 DeepSeek 发送消息…"),
            h("div", { className: "dshm-set-composer-row" },
              h("span", { className: "dshm-set-composer-plus" }, "+"),
              h("span", { className: "dshm-set-composer-trigger" }, "DeepSeek V4", h("u", null, "▾")),
              h("span", { className: "dshm-set-composer-send" }, "↑"))));
        const farScene = h("div", { className: "dshm-set-far", title: "点击重播", onClick: bump },
          h("div", { key: play, className: "dshm-set-far-dialog", "data-play": "", style: { "--dshm-set-dur": farDur + "ms" } },
            h("div", { className: "dshm-set-far-title" }, h("span", null, "设置"), h("i", { className: "dshm-set-far-x" }, "✕")),
            h("div", { className: "dshm-set-far-row" }, h("span", null, "通用设置"), h("i", { className: "dshm-set-skel", style: { width: "58px" } })),
            h("div", { className: "dshm-set-far-row" }, h("span", null, "模型"), h("i", { className: "dshm-set-skel", style: { width: "42px" } })),
            h("div", { className: "dshm-set-far-actions" },
              h("i", { className: "dshm-set-skel", style: { width: "44px" } }),
              h("i", { className: "dshm-set-skel dshm-set-skel-pill" }))));
        const tipScene = h("div", { className: "dshm-set-hover" },
          h("div", { key: play, className: "dshm-set-hover-bubble", "data-play": "", title: "点击重播", onClick: bump, style: { "--dshm-set-dur": tipDur + "ms" } },
            h("span", { className: "dshm-set-hover-dot" }),
            h("span", null, "上下文洞察"),
            h("em", null, "剩余 62%")),
          h("div", { className: "dshm-set-hover-target" },
            h("span", { className: "dshm-set-hover-avatar" }),
            h("span", null, "活跃度"),
            h("em", null, "53 天")),
          h("div", { className: "dshm-set-heat", "aria-hidden": "true" },
            Array.from({ length: 52 }, (_, i) => h("i", {
              key: i, style: { opacity: (0.16 + ((i * 37) % 17) / 17 * 0.84).toFixed(2) }
            }))));

        // ── 检查器（按页签切换的上下文参数）────────────────────────────────
        const nearInspector = [
          h("div", { className: "dshm-set-group", key: "sw" },
            h(Switch, { label: "近距弹窗动效", checked: c.glass, onChange: (v) => upd({ glass: v }) }),
            h(Switch, { label: "Q 弹弹簧入场", checked: c.spring, onChange: (v) => upd({ spring: v }) })),
          h(Select, {
            key: "mstyle", label: "动效风格", value: c.motionStyle,
            options: [
              { value: "classic", label: "经典 · 弹簧液态" },
              { value: "ios", label: "iOS 26 · 液滴下落" }
            ],
            onChange: (v) => upd({ motionStyle: v })
          }),
          c.motionStyle === "ios" ? h("div", { className: "dshm-set-note", key: "iosnote" },
            "iOS 档：固定 600/46 弹簧，几何与过冲滑杆不参与。") : null,
          h("div", { className: "dshm-set-divider", key: "d1" }),
          h(Switch, { key: "material", label: "玻璃材质（关 = 只保留动效）", checked: !!c.material, onChange: (v) => upd({ material: v }) }),
          c.material ? h(Select, {
            key: "mat", label: "玻璃材质档", value: c.mat,
            options: [
              { value: "inherit", label: "跟随后台（推荐）" },
              { value: "window", label: "照抄设置窗" },
              { value: "refract", label: "实验：液态折射" },
              { value: "ios26", label: "iOS 26 液态玻璃（弹窗）" }
            ],
            onChange: (v) => upd({ mat: v })
          }) : null,
          h("div", { className: "dshm-set-note", key: "matnote", style: { marginTop: "6px" } },
            !c.material
              ? "材质关：只播动效。"
              : c.mat === "refract"
                ? "实验档：每帧重跑滤镜，真机会掉帧。"
                : c.mat === "ios26"
                  ? "斜面折射 + 镜面边缘光；首帧即生效。"
                : c.mat === "window"
                  ? "照抄设置窗那杯玻璃。"
                  : "交给 wallpaper + glass-patch，与其它浮层同源。"),
          c.material && c.mat === "window" ? h(Range, {
            key: "ag", label: "玻璃不透明度 ×", value: c.alphaGain, min: 0.4, max: 3, step: 0.1, unit: "×",
            onChange: (v) => upd({ alphaGain: v }), tip: "1× = 完全跟随 wallpaper 的玻璃透明度"
          }) : null
        ];
        // 入场几何 / 预设：图标 + 6 个旋钮。满宽卡片（参考的「侧栏布局」卡片语言），
        // 这样左预览/右检查器高度对得上，不必把 6 条滑杆塞进 200px 窄列。
        const nearGeometryBody = h("div", { className: "dshm-set-geometry" },
          h("div", { className: "dshm-set-geometry-head" },
            h("span", { className: "dshm-set-geo-hint" }, "预设一键套用，也可逐项微调")),
          h("div", { className: "dshm-set-presets" },
            PRESETS.map((p) => h("button", {
              key: p.key, type: "button", className: "dshm-set-preset", "data-p": p.key, "aria-pressed": presetHit(c, p),
              onClick: () => { upd(Object.assign({ spring: true }, p.cfg)); }
            },
              h("span", { className: "dshm-set-preset-thumb" }, h("i"), h("i"), h("i")),
              h("span", null, p.label)))),
          h("div", { className: "dshm-set-geo-grid" },
            h(Range, { label: "起始气泡", value: c.bubble, min: 0, max: 80, step: 2, unit: "px", onChange: (v) => upd({ bubble: v }), tip: "从锚点处这个小圆长成整块面板；0 = 关闭 rect morph（退回淡入）" }),
            h(Range, { label: "扭曲强度", value: c.warp, min: 0, max: 0.5, step: 0.02, onChange: (v) => upd({ warp: v }), tip: "各向异性缩放：横向比纵向多压 (1−warp)，长出时是液体形变" }),
            h(Range, { label: "起始位移", value: c.lift, min: 0, max: 40, step: 1, unit: "px", onChange: (v) => upd({ lift: v }), tip: "朝触发按钮方向的位移 —— 「从按钮里出来」的那一段" }),
            h(Range, { label: "附加缩放", value: c.from, min: 0.8, max: 1.05, step: 0.01, onChange: (v) => upd({ from: v }), tip: "缩放会把文字一起压扁；iOS 的文字从不被缩放，别压太低" }),
            h(Range, { label: "响应", value: c.response, min: 150, max: 700, step: 10, unit: "ms", onChange: (v) => upd({ response: v }), tip: "Apple spring(response:)：ω = 2π/response。越小越快，Apple 默认 500ms" }),
            h(Range, { label: "过冲（q 弹）", value: c.overshoot, min: 0, max: 25, step: 0.5, unit: "%", onChange: (v) => upd({ overshoot: v }), tip: "0% = 临界阻尼（物理正确）；10.7% ≈ 默认；25% ≈ 很蹦" })));
        const nearGeometry = h("details", { className: "dshm-set-fold" },
          h("summary", null,
            h("span", null, "入场几何"),
            h("em", null, "ζ " + zeta + " ⇒ " + dur + "ms · 过冲 " + overshootPct + "%")),
          nearGeometryBody);
        // 弹簧关掉 / 总开关关掉时给出诚实提示（真机此时不播几何动画）
        const nearNote = (!c.on || !c.spring)
          ? h("div", { className: "dshm-set-geo-hint", style: { marginTop: "10px" } },
            !c.on ? "总开关已关闭：真机与预览都不再播放动效。" : "弹簧入场已关闭：真机改用 160ms 纯淡入，几何参数此时不生效。")
          : null;
        const specRow = (k, v, key) => h("div", { className: "dshm-set-spec-row", key: key }, h("span", null, k), h("b", null, v));
        const farInspector = [
          h("div", { className: "dshm-set-group", key: "sw" },
            h(Switch, { label: "远距弹窗浮出", checked: c.far, onChange: (v) => upd({ far: v }) })),
          h("div", { className: "dshm-set-spec", key: "spec" },
            specRow("时长", "280ms", 1),
            specRow("缓动", "cubic-bezier(.32,.72,0,1)", 2),
            specRow("位移", "translateY(60px)", 3),
            specRow("缩放", "无", 4)),
          h("div", { className: "dshm-set-note", key: "n" },
            "与官方设置窗同规格：从下方 60px 浮出、不缩放。这一档的价值就是「统一」，所以不提供参数。")
        ];
        const tipInspector = [
          h("div", { className: "dshm-set-group", key: "sw" },
            h(Switch, { label: "悬浮提示动效", checked: c.tips, onChange: (v) => upd({ tips: v }) })),
          h("div", { className: "dshm-set-spec", key: "spec" },
            specRow("时长", "204ms", 1),
            specRow("过冲", "0%", 2),
            specRow("弹簧", "response 150ms / ζ 1.0", 3),
            specRow("材质", "与菜单同一杯玻璃", 4)),
          h("div", { className: "dshm-set-note", key: "n" },
            "手一过就出现、手一移就走，所以用短档不过冲，不共用菜单那条 438ms 弹簧。")
        ];

        // ── 组装 ────────────────────────────────────────────────────────────
        const head = h("div", { className: "dshm-set-head" },
          h("div", { className: "dshm-set-head-main" },
            h("h3", null, "弹窗动效"),
            h("p", null, "远距浮出、近距从触发按钮长出；参数即时生效，预览就地重播。")),
          h("button", { type: "button", className: "dshm-set-btn", onClick: bump }, h(IconReplay, null), "重播预览"));

        const chips = h("div", { className: "dshm-set-chips" },
          h("span", { className: "dshm-set-chip dshm-set-chip-live" }, h("i"), "运行中 · " + version),
          h("span", { className: "dshm-set-chip" }, "玻璃 · " + matLabel),
          h("span", { className: "dshm-set-chip" }, c.motionStyle === "ios" ? "动效 · iOS 26 液滴" : "弹簧 " + dur + "ms · ζ " + zeta),
          st && st.busy && st.busy.now ? h("span", { className: "dshm-set-chip dshm-set-chip-warn" }, "流式降级中") : null,
          !c.on ? h("span", { className: "dshm-set-chip dshm-set-chip-warn" }, "总开关已关闭") : null);

        const banner = reduced ? h("div", { className: "dshm-set-banner" },
          h("div", null,
            h("b", null, "系统开启了「减少动效」"),
            h("p", null, c.forceMotion
              ? "已覆盖：几何动画照常播放（本机系统仍要求减少动效）。"
              : "几何参数此刻不会生效（真机只剩 120ms 淡入）；材质不受影响。")),
          h("label", { className: "dshm-set-switch" },
            h("span", null, "仍然播放"),
            h("input", { type: "checkbox", checked: !!c.forceMotion, onChange: (e) => upd({ forceMotion: e.target.checked }) }))) : null;

        const toolbar = h("div", { className: "dshm-set-toolbar" },
          h("div", { className: "dshm-set-tabs", role: "tablist" },
            TABS.map((t) => h("button", {
              key: t.key, type: "button", role: "tab", "aria-selected": tab === t.key,
              onClick: () => chooseTab(t.key)
            }, t.label))),
          h("label", { className: "dshm-set-check" },
            h("input", { type: "checkbox", checked: slow, onChange: (e) => setSlow(e.target.checked) }),
            "慢放 4×"));

        const hint = !c.on
          ? "总开关已关闭 · 预览暂停"
          : tab === "near"
            ? (c.spring
              ? (slow ? "4× 慢放 · 与真机同尺寸同参数" : "拖滑杆自动重播 · 与真机同尺寸同参数")
              : "弹簧已关闭 · 真机改用 160ms 淡入")
            : tab === "far"
              ? (slow ? "4× 慢放 · 远距档 280ms 浮出" : "远距档 280ms 浮出 · 无缩放")
              : (slow ? "4× 慢放 · 快速档 204ms" : "快速档 204ms · 无过冲");

        const scene = h("div", { className: "dshm-set-scene" },
          h("div", { className: "dshm-set-scene-head" },
            h("b", null, "实时预览"),
            h("span", null, tabMeta.size)),
          h("div", { className: "dshm-set-stage" }, tab === "near" ? nearScene : tab === "far" ? farScene : tipScene),
          h("div", { className: "dshm-set-scene-foot" },
            h("button", { type: "button", className: "dshm-set-btn dshm-set-btn-sm", onClick: bump }, h(IconReplay, null), "重播"),
            h("span", { className: "dshm-set-hint" }, hint)));

        const inspector = h("div", { className: "dshm-set-inspector" },
          h("div", { className: "dshm-set-insp-head" }, h("span", null, "调整组件"), h("em", null, tabMeta.label)),
          h(Switch, { label: "启用弹窗动效", checked: c.on, onChange: (v) => upd({ on: v }) }),
          !c.on ? h("div", { className: "dshm-set-note", style: { marginTop: "2px" } }, "已关闭：真机与预览都不再播放动效。") : null,
          h("div", { className: "dshm-set-divider" }),
          tab === "near" ? nearInspector : tab === "far" ? farInspector : tipInspector);

        const diagLines = dg ? [
          "版本 " + dg.version + " · glass-patch " + dg.glassPatch + " · 视口 " + dg.viewport,
          "页面横向溢出 " + dg.hOverflow + "px（scrollWidth " + dg.scrollWidth + "）· 最右元素 " + (dg.rightmost || "-"),
          "计数：已打标 " + dg.marked + " · 消失动效 " + dg.exits + " · 溢出收窄 " + dg.overflowFixed
        ] : ["插件尚未就绪（若刚装配，刷新一次页面）"];
        if (dg && dg.overflowCandidates && dg.overflowCandidates.length) diagLines.push("越界候选：" + dg.overflowCandidates.join(" ｜ "));
        const statLines = st ? [
          "材质 " + (st.mat === "refract" ? "实验折射/" + st.mode
            : st.mat === "ios26" ? "iOS 26 液态玻璃/" + st.mode
              : "wallpaper 同源") + " · 已打标 " + st.marked + " 个",
          "弹簧 response " + st.spring.response + "ms / ζ " + st.spring.damping + " ⇒ 时长 " + st.spring.dur + "ms · 过冲 " + st.spring.overshoot + "%（设定 " + st.spring.overshootCfg + "%）",
          "气泡 " + st.spring.bubble + "px · 扭曲 " + st.spring.warp + " · 附加缩放 " + st.spring.from + " · 阴影代理 " + st.shades,
          st.reduceMotion ? (st.forceMotion ? "系统要求减少动效：已覆盖" : "系统要求减少动效：几何已让路") : "动效正常",
          st.busy && st.busy.guard ? ("流式降级：" + st.busy.degraded + " 次" + (st.busy.now ? "（当前降级中）" : "")) : "流式降级：已关闭",
          "消失动效 " + st.exits + " 次 · 形变并发峰值 " + st.exitBudget.peak + "/" + st.exitBudget.cap
            + " · 淡出档 " + st.exitBudget.cheap.count + " 次（峰值 " + st.exitBudget.cheap.peak + "/" + st.exitBudget.cheap.cap + "）"
            + " · 复用 " + st.exitBudget.reuse + " / 克隆 " + st.exitBudget.clone
            + (st.exitBudget.overBudget ? (" · 超预算降级 " + st.exitBudget.overBudget + " 次") : "")
            + " · 均耗 " + (st.exitBudget.costN ? (st.exitBudget.costMs / st.exitBudget.costN).toFixed(2) : "0") + "ms"
        ] : [];

        // 运行中会话的玻璃材质（由 dsh-paint-budget 提供；未加载时整组隐藏）
        const ppbApi = window.__dshPaintBudget;
        const ppbCfg = ppbApi && ppbApi.cfg ? ppbApi.cfg() : null;
        const ppbUpd = (patch) => { try { if (ppbApi && ppbApi.set) ppbApi.set(patch); } catch (e) { } force((n) => n + 1); };
        // r62：降级纯色底的不透明度由 motion 自己持有（cfg.degradeAlpha）。
        //   还没在本页调过时显示 paint-budget 的旧值（老配置 44% 不被悄悄改掉）。
        const ppbAlphaLegacy = ppbCfg && isFinite(+ppbCfg.tintAlpha) ? Math.max(0, Math.min(1, +ppbCfg.tintAlpha)) : 0.44;
        const shownDegradeAlpha = degradeAlpha === null ? ppbAlphaLegacy : degradeAlpha;
        const updDegradeAlpha = (v) => {
          const a = Math.max(0, Math.min(1, +v / 100));
          upd({ degradeAlpha: a });      // 落盘到 motion（上面的 effect 会再推给 paint-budget）
          try { if (ppbApi && ppbApi.set) ppbApi.set({ tintAlpha: a }); } catch (e) { }
        };
        const materialGroup = ppbCfg ? h("div", { className: "dshm-set-material", style: { gridColumn: "1 / -1", display: "grid", gap: "10px", marginTop: "6px" } },
          h("div", { className: "dshm-set-group-h" }, h("span", null, "运行中会话的玻璃材质"), h("em", null, "dsh-paint-budget")),
          h(Switch, {
            label: "运行中会话时暂停玻璃质感",
            checked: (ppbCfg.glass || "tint") !== "keep",
            onChange: (v) => ppbUpd({ glass: v ? "tint" : "keep" }),
            title: "当前打开的会话在运行（会话头 spinner / 停止生成按钮）时，瞬时浮层改用壁纸玻璃色的纯色底；结束后 700ms 恢复。设置窗、消息气泡等静止面不在其内"
          }),
          h(Range, {
            label: "纯色底不透明度", value: Math.round(shownDegradeAlpha * 100),
            min: 0, max: 100, step: 1, unit: "%",
            onChange: updDegradeAlpha,
            tip: "独立于壁纸的玻璃透明度，只定义降级后那层纯色底有多浓：0% = 完全透明（只见遮罩与模糊），100% = 实心色块（玻璃感最弱）"
          }),
          h("div", { className: "dshm-set-general-note" }, "只作用于运行中会话里的瞬时浮层（菜单、悬浮卡、列表）。静止面（输入框、侧栏、消息气泡、设置窗这类弹窗）不受影响，tooltip 豁免；颜色仍取自壁纸玻璃色，浓淡只由这条滑杆决定。")) : null;
        const general = h("details", { className: "dshm-set-general" },
          h("summary", null, "通用设置", h("span", null, "· 性能、材质、无障碍与诊断")),
          h("div", { className: "dshm-set-general-grid" },
            h(Switch, { label: "流式/高负载自动降级", checked: c.busyGuard, onChange: (v) => upd({ busyGuard: v }), title: "会话内容流式更新或主线程持续长任务时，新弹窗只做纯淡入、不建代理" }),
            // r69：第三方插件的小提示（composer 用量环 `.dsh-ocg-tip` 之类）既不是 role=tooltip
            //   也不在菜单识别里 —— 这里补它们的进出场，并掐掉与它逐字重复的原生 title 气泡。
            h(Switch, { label: "第三方小提示进出场", checked: c.tipMini !== false, onChange: (v) => upd({ tipMini: v }), title: "给菜单/浮层以外的插件小气泡（如 composer 用量环）补淡入淡出；同时搬走与它重复的浏览器原生 title 气泡（离开时还原）" }),
            // r107：会话行标题跑马灯（默认关；用户 2026-12-08 要求关掉）。关掉后长标题固定省略号。
            h(Switch, { label: "会话标题跑马灯", checked: c.marquee !== false, onChange: (v) => upd({ marquee: v }), title: "悬停会话行时标题横向滚动以展示全文；关闭后长标题固定显示省略号，不再滚动" }),
            // r113f：交互期 :has() 静默（默认关）。窗口内视觉差极小，换来交互期大幅减少全页样式重算。
            h(Switch, { label: "交互期样式静默（实验）", checked: c.quietAll === true, onChange: (v) => upd({ quietAll: v }), title: "滚动/按键期间临时摘下全页 :has() 规则、停手 1.4s 后恢复：减少主线程样式重算；窗口内个别描边/悬停样式可能略有不同" }),
            h(Switch, { label: "补齐缺失的动效 token", checked: c.tokens, onChange: (v) => upd({ tokens: v }) }),
            h(Switch, { label: "调试高亮浮层", checked: c.debug, onChange: (v) => upd({ debug: v }) }),
            c.material ? h(Switch, { label: "不透明底浮层换玻璃", checked: c.unifySolid, onChange: (v) => upd({ unifySolid: v }) }) : null,
            h(Range, { label: "同时入场动画上限", value: c.maxAnim, min: 1, max: 12, step: 1, unit: " 个", onChange: (v) => upd({ maxAnim: v }), tip: "超预算的浮层不排队，当场降级为纯透明度淡入" }),
            // r67：退场预算分成两条通道 —— 只有「气泡收回（裁剪形变）」每帧重绘，才吃这条上限；
            //   超预算改为纯淡出（不再直接消失）。纯淡出/下沉档的并发放到下面那条。
            h(Range, { label: "同时消失动画上限", value: c.maxExit, min: 1, max: 12, step: 1, unit: " 个", onChange: (v) => upd({ maxExit: v }), tip: "只限制「气泡收回形变」这一档；超预算改为纯淡出，不再硬切消失" }),
            h(Range, { label: "纯淡出退场并发", value: (c.exitCheap == null ? 6 : c.exitCheap), min: 2, max: 16, step: 1, unit: " 个", onChange: (v) => upd({ exitCheap: v }), tip: "远距弹窗、遮罩层、大面板、超预算降级——只动透明度/位移，成本低，可给更高并发" }),
            c.material ? h(Range, { label: "镜面白（泛白总量）", value: c.sheen, min: 0, max: 1.5, step: 0.05, onChange: (v) => upd({ sheen: v }), tip: "0 = 去掉；0.5 = 原配方一半（默认）；1 = wallpaper 原配方" }) : null,
            h("div", { className: "dshm-set-general-note" }, c.debug
              ? "红框 = 插件已识别为浮层；绿框 = 位置正在被修正。"
              : "调试高亮打开后用红 / 绿框判断浮层是否被识别。"),
            materialGroup),
          (c.mat === "refract" || c.mat === "ios26") ? h("div", { className: "dshm-set-refract" },
            h("div", { className: "dshm-set-group-h" },
              h("span", null, c.mat === "ios26" ? "iOS 26 液态玻璃参数" : "液态折射参数"),
              h("em", null, c.mat === "ios26" ? "借鉴 glisse · MIT" : "实验档")),
            h("div", { className: "dshm-set-general-grid" },
              h(Range, { label: "折射强度", value: c.disp, min: 0.2, max: 2.2, step: 0.05, unit: "×", onChange: (v) => upd({ disp: v }) }),
              h(Range, { label: "边缘色散", value: c.aberration, min: 0, max: 5, step: 0.5, onChange: (v) => upd({ aberration: v }) }),
              c.mat === "ios26" ? h(Range, { label: "镜面边缘光", value: c.rim, min: 0, max: 0.6, step: 0.02, onChange: (v) => upd({ rim: v }), tip: "iOS 26.1 实测约 0.3（浅色页）；暗色页按同一比例自动减半" }) : null,
              h(Range, { label: "玻璃模糊", value: c.blur, min: 0, max: 8, step: 0.1, unit: "px", onChange: (v) => upd({ blur: v }) }),
              h(Range, { label: "玻璃饱和", value: c.sat, min: 1, max: 2.4, step: 0.1, onChange: (v) => upd({ sat: v }) }),
              h(Range, { label: "底色不透明度", value: c.tint, min: 0.2, max: 0.8, step: 0.02, onChange: (v) => upd({ tint: v }) }),
              h(Select, {
                label: "滤镜档位", value: c.glassMode,
                options: [{ value: "lens", label: "精简（2 原语）" }, { value: "aberration", label: "色散（3 通道）" }],
                onChange: (v) => upd({ glassMode: v })
              }))) : null,
          h("div", { className: "dshm-set-actions" },
            h("button", { type: "button", className: "dshm-set-btn", onClick: () => { if (api && api.rescan) api.rescan(); bump(); force((n) => n + 1); } }, "重新扫描弹窗"),
            h("button", { type: "button", className: "dshm-set-btn", onClick: resetAll }, "恢复默认")),
          h("details", { className: "dshm-set-diag" },
            h("summary", null, "运行诊断"),
            h("div", null,
              diagLines.map((line, i) => h("p", { key: "d" + i }, line)),
              statLines.map((line, i) => h("p", { key: "s" + i }, line)))));

        return h("div", { className: "dshm-set", "data-dshm-section": "motion" },
          head, chips, banner, toolbar,
          h("div", { className: "dshm-set-main" }, scene, inspector),
          tab === "near" ? nearGeometry : null,
          tab === "near" ? nearNote : null,
          general);
      };
    }

    // 设置导航里「弹窗动效」这一栏原本落到宿主兜底齿轮图标；换成一个「玻璃面板 + 高光」图标，
    // 与材质/弹窗主题匹配（宿主 navIcon(id) 对未知 id 一律回退齿轮，只能替换 DOM）。
    var NAV_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-dshm-navicon="1"><rect x="2.2" y="3.4" width="11.6" height="9.2" rx="2.6"/><path d="M5.4 10.8 8.9 6.2"/><path d="M11.6 2.2v3.1"/><path d="M10.05 3.75h3.1"/></svg>';
    function patchSettingsNavIcon() {
      try {
        var dialog = document.querySelector('[data-shortcut-modal="settings"]');
        if (!dialog) return;
        var cells = dialog.querySelectorAll("button");
        for (var i = 0; i < cells.length; i++) {
          var b = cells[i];
          if ((b.textContent || "").trim() !== "弹窗动效") continue;
          var old = b.querySelector("svg");
          if (!old || old.getAttribute("data-dshm-navicon") === "1") return;
          var holder = document.createElement("span");
          holder.innerHTML = NAV_ICON_SVG;
          var svg = holder.firstChild;
          try { svg.setAttribute("class", (old.getAttribute("class") || "")); } catch (e) { }
          old.replaceWith(svg);
          return;
        }
      } catch (e) { }
    }
    function hookSettingsNavIcon() {
      var timer = 0;
      var run = function () { timer = 0; patchSettingsNavIcon(); };
      var mo = new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(run, 120);
      });
      try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { }
      patchSettingsNavIcon();
      return function () { try { mo.disconnect(); } catch (e) { } if (timer) clearTimeout(timer); };
    }

    function registerSettings(ctx) {
      let dispose = null;
      try {
        const slots = ctx.slots || (ctx.get && ctx.get("slots"));
        if (!slots || typeof slots.register !== "function") return () => { };
        // 同 id + 同 priority 重复注册会抛错 ⇒ 页面级去重
        if (window.__dshMotionSection) return () => { };
        window.__dshMotionSection = true;
        const Comp = makeSection();
        dispose = slots.inject("settings.section", () => slots.register({
          name: "settings.section",
          id: "dsh-motion",
          order: 42,
          label: () => "弹窗动效"
        }, Comp));
      } catch (e) { }
      return () => {
        window.__dshMotionSection = false;
        try { if (typeof dispose === "function") dispose(); } catch (e) { }
      };
    }

    // slots 是设置页签的硬依赖：声明后 Cordis 会等服务就绪再调用 apply
    // （实测客户端 apply 可能早于服务层，AGENTS.md §3.3）。
    exports.inject = ["slots"];

    exports.apply = function (ctx) {
      ctx.effect(() => mount(), "dsh-motion: popup motion");
      ctx.effect(() => registerSettings(ctx), "dsh-motion: settings section");
      ctx.effect(() => hookSettingsNavIcon(), "dsh-motion: settings nav icon");
    };

    return module.exports;
  }
});
