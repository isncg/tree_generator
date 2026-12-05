# 植物 3D 随机生成器 开发文档

| 项目 | 内容 |
|---|---|
| 文档版本 | 0.1（草案，待评审） |
| 日期 | 2026-12-04 |
| 目标版本 | v1.0 |
| 范围 | 5 个树种、确定性程序化生成、WebGL 查看器、基于真实照片的特征评估 |
| 配套文档 | `docs/botany-research.md`（物种调研）、`schema/species.schema.json`（物种包 schema）、`species/ginkgo-biloba.json`（示例包） |

---

## 0. 摘要

本项目要实现一个**确定性的植物 3D 模型生成器**，以乔木为代表。生成器对外是一个函数：

```ts
generate(species, seed, age) -> TreeModel
```

- `species`：物种类型，决定形态规则、器官尺寸、物候和整体构型。
- `seed`：个体种子，决定同一物种内的个体差异。
- `age`：年龄（年），决定发育阶段、尺寸、分枝层级和树冠形态。

生成结果是**骨架 + 叶片组 + 花/果器官 + 统计量**的规范化模型，可进一步细分为网格，在 WebGL 中渲染，并通过轮廓、树冠比例、分枝角度、叶密度、花/果等特征与真实照片对比来评估。v1 的视觉目标是**低多边形（low-poly）风格化**：平面着色、色块化、轮廓清晰，不追求照片级真实感。

v1 交付 5 个物种：银杏、水杉、樟、垂柳、白桦。它们覆盖了针叶/阔叶、常绿/落叶、直立/下垂、长枝短枝/羽状小枝、扇形/阔叶/条形叶等不同构型，足以检验生成器是否真正“按物种生成”，而不是只换叶子的通用树。

**本版核心决策：**

1. 生成核心用 TypeScript 实现，生成与渲染共用一套类型；查看器用 three.js / WebGL2。
2. 采用**按年推进的芽-枝模拟**，而不是一次性递归语法。年龄是模拟时间，天然对应发育过程；同一 `(species, seed)` 在不同年龄之间共享同一段生长历史。
3. 物种特征放在**版本化 JSON 物种包**中，代码只实现通用机制，新增物种主要是加数据，不改引擎。
4. 随机数按 `(seed, 枝路径, 年份, 用途)` 派生独立流，保证增删枝条不会改变其他枝条的随机序列。
5. 评估不追求像素级照片一致性，而是比较**可测量的结构特征**：轮廓 IoU（仅参考）、冠幅/树高比、分枝角分布、分形维数、叶密度、异速生长关系，再加特征清单与盲评。

---

## 1. 项目定义

### 1.1 问题

现有的程序化树方案大致有两类：

- 通用算法（L-system、空间殖民、递归分形）能生成“像树的东西”，但不同物种往往只是参数缩放，缺少物种特有的构型特征。
- 手工建模或扫描资产真实，但成本高、不可参数化，无法按年龄连续变化，也难以做个体差异。

本项目要填补中间地带：**用可解释的植物学参数，生成有物种辨识度、个体差异和年龄连续性的树**。

### 1.2 目标

| 编号 | 目标 | 可验证形式 |
|---|---|---|
| G1 | 提供稳定的三输入生成 API | 同输入跨进程、跨平台得到相同 canonical hash |
| G2 | v1 支持 5 个物种 | 5 个物种包通过 schema 校验，盲评可辨识 |
| G3 | 年龄连续可调 | 1–300 年（按物种上限），滑动条预览（缓存 + LOD 降级） |
| G4 | WebGL 渲染与交互 | 浏览器内 60 fps（LOD1），可切换种子/年龄/视角 |
| G5 | 可复现的照片评估 | 固定照片集、固定随机种子、输出指标报告 |
| G6 | 可扩展物种 | 新增物种只需新增 JSON + 叶形参数/色板，不改核心代码 |
| G7 | 花/果物候 | 四季切换能看到花、幼果、成熟果/球果/柔荑花序；同种子结果一致 |

### 1.3 非目标（v1 明确不做）

- 根系（只做基部膨大/板根，不建独立根几何）。
- 树洞、附生植物、藤本。
- 风、雨、雪、季节动画的物理模拟；只做季节色板、叶/花/果的展示态切换。
- 照片级真实感（photoreal）。v1 是低多边形（low-poly）风格化：平面着色、色块化，轮廓和构型优先，不做树皮纹理、叶片透光、景深。
- 森林、群落、竞争、病虫害、修剪/损伤历史。
- 移动端性能优化、多人协作、云端服务。
- 从照片自动重建单株树（image-based modeling）。

### 1.4 成功标准

| 编号 | 标准 | 验收方式 |
|---|---|---|
| S1 | 确定性 | 1000 组 `(species, seed, age)` 在 Node 与 Chromium 中 hash 一致 |
| S2 | 物种辨识度 | ≥10 人盲评，5 物种平均正确识别率 ≥80% |
| S3 | 年龄一致性 | 同种子下，年龄 t 的存活骨架是年龄 t+1 的子图；树高单调不减 |
| S4 | 结构/特征可信 | 冠幅/树高比误差 ≤20%、特征清单通过率 ≥80%（门槛）；分枝角 W1 ≤12°（目标）。轮廓 IoU 仅报告 |
| S5 | 性能 | 100 年生树生成 ≤1 s；LOD1 五棵树 1080p ≥60 fps |
| S6 | 评估可复现 | 固定输入重跑报告，指标差异在浮点误差范围内 |
| S7 | 花/果可信 | 花期/果期季节切换正确；花/果特征清单通过率 ≥80%；雌雄异株按 seed 决定 |

### 1.5 已确认的项目决策

| 问题 | 决策（2026-12-04） |
|---|---|
| 视觉风格 | **低多边形（low-poly）**，平面着色、色块化，不做照片写实 |
| 物种与年龄 | 5 个物种不变；年龄工程上限 300 年（按物种） |
| 照片来源 | **从网络获取**；总数 100 张（80 校准 + 20 hold-out），每物种 20 张 |
| 轮廓 IoU | **只作诊断参考**，不作为验收门槛；主门槛是盲评、特征清单、冠幅比和年龄一致性 |
| 面数预算 | LOD0 ≤60k tris；LOD1 ≤15k；LOD2 可选 ≤3k |
| 描边 | **v1 关闭**，不实现 inverted hull |
| 使用范围 | **内部评估**，不对外发布/商用；NC 照片仅内部使用 |
| 季节 | **四季**（春/夏/秋/冬），色板 + 叶/花/果物候 |
| 运行形态 | **只做浏览器**；Node 仅用于构建、单测、评估脚本 |
| 根系 | **不做独立根系**；只做基部膨大/板根 |
| 花/果 | **做**：花、果、球果、柔荑花序，按物候显示 |

这些决策已经写进后面的需求、渲染和评估章节；不再作为开放问题。

---

## 2. 需求

### 2.1 功能需求

| 编号 | 需求 | 说明 |
|---|---|---|
| FR-01 | 物种选择 | 从注册表按 ID 加载物种包；未知 ID 报错，不静默回退 |
| FR-02 | 个体种子 | uint32；同种子同结果；不同种子产生有界差异 |
| FR-03 | 年龄 | 支持整数年与小数年；小数部分插值下一季新增枝条/叶片 |
| FR-04 | 规范化输出 | 骨架、叶片组、统计量、边界、版本号、hash |
| FR-05 | 确定性 | 不依赖全局随机、时间、对象遍历顺序、平台浮点细节 |
| FR-06 | 年龄连续性 | 同种子跨年龄共享历史；枝条有稳定路径 ID |
| FR-07 | 物种包校验 | 加载时做 schema + 语义校验，错误定位到字段 |
| FR-08 | LOD | 至少 2 级（LOD0/LOD1），LOD2 可选；LOD 只改细分/合并，不改 canonical 拓扑 |
| FR-09 | WebGL 查看器 | 轨道相机、正交/透视、种子/年龄控制、骨架叠加、平面着色（固定）、叶组开关、截图 |
| FR-10 | 导出 | glTF 2.0（顶点色/面片色，无外部贴图）、OBJ（调试） |
| FR-11 | 评估工具 | 批量渲染、轮廓分割、指标计算、CSV/Markdown 报告 |
| FR-12 | 季节展示 | 春/夏/秋/冬只影响色板、叶存在性、花/果可见性和落叶，不影响骨架 |
| FR-13 | 花/果器官 | 按物种物候生成花、果、球果、柔荑花序；季节只改可见性/颜色；雌雄异株由 seed 决定 |

### 2.2 非功能需求

| 类别 | 要求 |
|---|---|
| 可复现 | 同 engine + species 版本，同输入 → 同 canonical hash；跨 Node/Chromium 验证 |
| 性能 | 生成预算见 5.11 节；查看器 LOD1 60 fps；内存 ≤300 MB（单树） |
| 可维护 | 核心引擎与物种数据解耦；新增物种不改 `src/core` |
| 可测试 | 单元、属性、黄金快照、视觉回归四层；CI 全绿才合并 |
| 可观测 | 生成结果带 `stats` 和 `warnings`（如年龄截断、芽预算触发） |
| 可移植 | 浏览器（ES2022）与 Node 20+；不依赖原生扩展 |
| 版权 | 项目定位内部评估，不对外发布/商用；物种数据只使用事实性数值并注明来源；网络照片逐张记录许可，NC 仅内部使用 |

### 2.3 约束与假设

- v1 以**单株、孤立木**为对象，不模拟邻株竞争；照片对比也选孤立木或林缘木。
- 年龄是“生长季数”，不是精确生理年龄；古树年龄误差允许 ±20%。
- 物种参数来自文献与少量实测；M0 阶段完成第一轮标定，之后允许版本化修订。
- 目标运行环境是桌面浏览器（独立/集成显卡）与 Node 20+；**只做浏览器端**，Node 仅用于构建、单测和评估脚本。
- 四季展示：色板、落叶/常绿、花/果物候；不做季节过渡的物理动画。
- 不做独立根系；只做基部膨大/板根。
- 花/果是低多边形器官（花、果、球果、柔荑花序），不做解剖级细节。
- 项目定位**内部评估**，不对外发布/商用；公开仓库/演示页不包含 NC 照片或 PPBC 原图。
- 叶片使用程序化低多边形几何（每叶面 2–4 三角形），不依赖外部贴图；树皮用顶点色/面片色，不用法线贴图。
- 照片来自网络（Wikimedia Commons / iNaturalist / Flickr / PPBC 等），不自行拍摄；许可和署名逐张记录，NC 只用于内部评估。

---

## 3. 总体设计

### 3.1 架构

```text
┌─────────────────┐      ┌──────────────────┐      ┌────────────────────┐
│  Species Pack   │─────▶│  Growth Engine   │─────▶│  Canonical Model   │
│  (JSON, semver) │      │  (year-step)     │      │  skeleton + leaves │
└─────────────────┘      └──────────────────┘      └─────────┬──────────┘
                                                               │
              ┌────────────────────────────────────────────────┼──────────────────┐
              ▼                                                ▼                  ▼
     ┌─────────────────┐                            ┌─────────────────┐  ┌──────────────┐
     │ Tessellator/LOD │                            │ Export (glTF)   │  │ Eval / Render│
     │ tube + faces    │                            └─────────────────┘  └──────────────┘
     └────────┬────────┘
              ▼
     ┌─────────────────┐
     │  WebGL Viewer   │
     │  three.js       │
     └─────────────────┘
```

数据流是单向的：物种包 + 三输入 → 规范化模型 → 细分/渲染/评估。渲染层不能反向修改模型；评估指标只读模型和渲染图。

### 3.2 模块职责

| 模块 | 路径（建议） | 职责 |
|---|---|---|
| `species` | `src/species/` | schema 校验、注册表、版本解析、语义检查 |
| `core/rng` | `src/core/rng.ts` | PCG32、按路径派生流、量化比较 |
| `core/growth` | `src/core/growth/` | 芽、年循环、顶端优势、向性、自疏、年龄控制 |
| `core/light` | `src/core/light.ts` | 体素光环境、天空可见度采样 |
| `core/allometry` | `src/core/allometry.ts` | Richards 目标曲线、pipe model 加粗、统计 |
| `core/reproductive` | `src/core/reproductive.ts` | 花/果/球果/柔荑花序的着生、性别、数量、物候阶段 |
| `core/model` | `src/core/model.ts` | 骨架/叶片/器官数据结构、路径 ID、hash |
| `geom` | `src/geom/` | 广义圆柱、低多边形叶面、叶组、LOD、法线/UV |
| `render` | `src/render/` | three.js 场景、材质、相机、季节、截图 |
| `app` | `src/app/` | 查看器 UI、URL 状态、Worker 调度 |
| `eval` | `src/eval/` + `eval/` | 批量渲染、轮廓、指标、报告 |
| `scripts` | `scripts/` | 物种包校验、标定、黄金快照更新 |

### 3.3 技术选型

| ADR | 决策 | 理由 | 代价 |
|---|---|---|---|
| ADR-001 | TypeScript + three.js/WebGL2 | 生成与渲染同栈；浏览器内可交互；生态成熟 | 大龄树性能需 Worker + LOD |
| ADR-002 | 按年推进的芽-枝模拟 | 年龄语义自然；可复现历史；便于加光竞争和自疏 | 比纯递归慢，需要预算控制 |
| ADR-003 | 物种包 JSON + schema | 数据与代码分离；可版本化；便于植物学评审 | 需要维护 schema 和标定脚本 |
| ADR-004 | 程序化低多边形叶片几何 | 无贴图、轮廓清晰、性能好、确定性 | 细节弱，依赖叶形轮廓和色板 |
| ADR-005 | 轮廓/结构特征 + 特征清单 + 盲评 | 对光照/背景不敏感；可量化；可复现；适合低多边形 | 不能直接衡量色块/风格质量 |
| ADR-006 | 低多边形风格（flat shading + 顶点色） | 风格统一、渲染便宜、资产轻 | 不能用纹理掩盖结构错误 |

工具链：Vite（构建/开发服务器）、Vitest（单元/属性/黄金测试）、Playwright + Chromium（视觉与端到端）、ESLint + Prettier、ajv（物种包校验）；评估脚本用 Python（numpy/scikit-image/opencv/matplotlib）。

**为什么不用 Rust/WASM（v1）**：单树生成在预算内（≤1 s），TS 足够；WASM 会增加构建与调试成本。若 M4 性能不达标，再把 `core/growth` 的热点迁到 Rust/WASM，接口不变。

**为什么不用纯 L-system**：L-system 适合表达规则，但“年龄”通常是迭代次数，难以对应真实年生长、光竞争和自疏；而且参数一改，整棵树重排。年推进模拟更适合本项目。

### 3.4 关键设计原则

1. **canonical 模型与表现分离**：生成只产出骨架、叶片组和花/果器官；材质、季节、LOD、相机都不进入 canonical hash。
2. **数据决定物种，代码决定机制**：物种包不写代码，只给参数、曲线、叶形/色板 ID；引擎不出现 `if (species === 'ginkgo')`。
3. **先结构，后色块**：评估先过轮廓和分枝关，再谈低多边形的色板和面数；避免用色块掩盖结构错误。
4. **可解释优先**：每个参数能对应一个植物学性状；拒绝“魔法常数”堆叠。

---

## 4. 公共契约

### 4.1 API

```ts
export type SpeciesId =
  | 'ginkgo-biloba'
  | 'metasequoia-glyptostroboides'
  | 'cinnamomum-camphora'
  | 'salix-babylonica'
  | 'betula-platyphylla';

export type Vec3 = readonly [number, number, number];

export interface Bounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface GenerateOptions {
  /** 复现旧结果时固定物种包版本；默认取注册表最新版 */
  speciesVersion?: string;
}

export interface TreeModel {
  readonly species: SpeciesId;
  readonly speciesVersion: string;
  readonly engineVersion: string;
  readonly seed: number;
  readonly age: number;
  readonly sex: 'male' | 'female' | 'monoecious' | 'hermaphroditic';
  readonly segments: readonly Segment[];
  readonly leaves: readonly LeafAssembly[];
  readonly organs: readonly ReproductiveOrgan[];
  readonly stats: TreeStats;
  readonly bounds: Bounds;
  readonly hash: string;
  readonly warnings: readonly string[];
}

export function generate(
  species: SpeciesId,
  seed: number,
  age: number,
  options?: GenerateOptions,
): TreeModel;

export interface TessellateOptions {
  quality?: 'preview' | 'standard' | 'high';
  lod?: 0 | 1 | 2;
}

/** 细分与 LOD 只影响网格，不改变 canonical 模型 */
export function tessellate(model: TreeModel, options?: TessellateOptions): MeshGroup;
```

三个规范输入是 `species`、`seed`、`age`。`options.speciesVersion` 只用于复现历史结果，不改变形态规则。**质量/LOD 属于 `tessellate`，季节属于渲染层**，它们都不进入 canonical hash，也不改变骨架拓扑。

### 4.2 输入语义

| 输入 | 类型 | 规则 | 错误 |
|---|---|---|---|
| `species` | string | 必须是注册表中的 ID，精确匹配 | `UNKNOWN_SPECIES` |
| `seed` | number | 整数，0 ≤ seed < 2^32 | `INVALID_SEED` |
| `age` | number | 有限数，1 ≤ age ≤ species.maxAgeYears；允许小数 | `INVALID_AGE` |
| `options.speciesVersion` | string | 可选；必须是已注册版本 | `UNKNOWN_SPECIES_VERSION` |

不做隐式转换：`"42"`、`42.5`、`-1` 作为 seed 都报错；年龄超出上限时**截断并写 warning**，不报错（便于滑条拖到末端）。

**物种包语义校验**（schema 之外，加载时执行）：

- 所有 `{min,max}` 范围满足 `min ≤ max`。
- `crownShapeByAge` 的 `ageYears` 严格递增。
- `growth.hMaxM ≤ morphology.maxHeightM`，`growth.dMaxM ≤ morphology.maxDbhM`。
- `|growth.wMaxM / growth.hMaxM - 成熟 W/H| ≤ 0.15`。
- `branchAngleByOrderDeg.length ≤ maxOrder`；`internodeByOrderM.length ≤ maxOrder + 1`。
- `floweringMonths` / `fruitingMonths` 升序且落在 1–12；`maturityAgeYears ≤ maxAgeYears`。
- `evergreen = true` 时 `leafFallMonth` 必须为 `null`；反之建议非空。
- `dimorphic = true` 时 `leafAssembly` 必须是 `fascicle`（或显式允许 `single` 的变种）。

**年龄定义**：从萌发开始计算的连续年数。`age = 1` 为一年生苗（第 1 个生长季结束）；`age = 0` 保留给种子/芽状态，v1 渲染时按 0.5 年幼苗处理或拒绝。设 `t = floor(age)`、`f = age - t`：模拟到第 `t+1` 季，然后把**第 t+1 季新增**的枝段长度、叶片尺寸按 `f` 插值；`f = 0` 时退化为年龄 `t` 的状态。这样 `age = 80.3` 表示第 81 季进行到 30%，而不是第 80 季的中段。

### 4.3 输出数据结构

```ts
export interface Segment {
  readonly id: number;
  readonly parentId: number;      // 根为 -1
  readonly path: string;          // 稳定路径，如 "0/3/1/0"
  readonly order: number;         // 0 = 主干
  readonly kind: 'trunk' | 'branch' | 'twig' | 'short-shoot' | 'petiole';
  readonly start: Vec3;
  readonly end: Vec3;
  readonly radiusStart: number;   // m
  readonly radiusEnd: number;     // m
  readonly birthYear: number;
  readonly deathYear: number | null;
  readonly lightAtBirth: number;  // 0..1
}

export interface LeafParams {
  readonly lengthM: number;
  readonly widthM: number;
  readonly petioleM: number;
  readonly color: string;         // 夏季基色；秋季色由渲染层计算
  readonly shapeId: string;       // 低多边形叶形 ID，如 fan-notched / linear / ovate
}

export type LeafAssembly =
  | { kind: 'single'; segmentId: number; t: number; rotation: Vec3; leaf: LeafParams }
  | { kind: 'fascicle'; segmentId: number; t: number; count: number; spreadDeg: number; leaf: LeafParams }
  | { kind: 'spray'; segmentId: number; t: number; lengthM: number; ranks: number; leaf: LeafParams };

export interface ReproductiveOrgan {
  readonly id: number;
  readonly path: string;          // 稳定器官路径，如 "0/3/f1"
  readonly segmentId: number;
  readonly kind: 'flower' | 'fruit';
  readonly geometryId: string;    // ginkgo-seed / camphor-berry / ...
  readonly position: Vec3;
  readonly normal: Vec3;
  readonly sizeM: number;
  readonly birthYear: number;
  readonly count: number;         // 一个器官簇里的个数，如浆果簇
}

export interface TreeStats {
  readonly heightM: number;
  readonly dbhM: number;          // 1.3 m 处直径
  readonly crownWidthM: number;
  readonly crownBaseM: number;
  readonly leafCount: number;     // 折算叶片数：fascicle 按 count，spray 按实际叶数
  readonly segmentCount: number;
  readonly branchCountByOrder: readonly number[];
  readonly totalBranchLengthM: number;
  readonly flowerCount: number;   // 生物花/花序数，含器官簇 count
  readonly fruitCount: number;    // 生物果/种子数，含器官簇 count
  readonly generationMs: number;
}
```

`Segment.path` 是稳定身份，不是数组下标。父路径 + 子序号构成：主干 `"0"`，第 3 个一级枝 `"0/3"`，其第 1 个二级枝 `"0/3/1"`。路径在整棵树的生命周期内不变；这是跨年龄复现和调试的基础。`Segment.id` 只是模型内数组索引，**不保证跨年龄稳定**；跨年龄比较、缓存、评估一律用 `path`。

### 4.4 确定性契约

**保证范围**：相同 `engineVersion` + `speciesVersion` + 三输入，在 Node 20+ 与 Chromium/Firefox 上得到相同 canonical hash。

实现规则：

1. 随机数用 PCG32（32 位整数运算，`Math.imul` + `>>> 0`），不用 `Math.random`。
2. 每个决策从独立流取数：

```ts
stream(seed, path, year, purpose) =
  pcg32(fnv1a32(path) ^ seed ^ Math.imul(year, 0x9E3779B1) ^ fnv1a32(purpose))
```

`fnv1a32` 是固定字符串哈希（FNV-1a 32 位），实现必须固定，不能随语言库变化。

3. 拓扑决策（是否发芽、发几个侧枝、是否死亡）先把概率量化为 `floor(p * 1e6)`，再与整数随机数比较；避免 `sin/cos/exp` 的末位差异翻转分支。`1e6` 不整除 2^32，模偏差约 0.02%，可接受；若要求更严格，用拒绝采样。
4. 不使用 `Date.now()`、`crypto.randomUUID()`、未排序的对象键遍历。
5. 几何坐标用 f64 计算；canonical hash 时量化到 0.1 mm（位置/半径）和 1e-4（角度）。
6. 物种包参与 hash 的字段按固定顺序序列化；注释、显示名、来源说明不参与。

**版本策略**：`engine` 与每个 `species` 独立 semver。任何改变 canonical 结果的修改都升 major；只改材质/文案升 minor/patch。`TreeModel` 带两个版本号，评估报告必须记录。

`hash` 只覆盖 `species/seed/age`、段几何/拓扑、叶组几何/拓扑、花/果器官几何/拓扑；**不含** `generationMs`、`warnings`、显示名、材质参数、季节颜色。否则同一棵树的 hash 会因运行时间/季节不同而变。

### 4.5 质量、LOD 与季节的边界

`tessellate` 的 `quality/lod` 只控制：

- 广义圆柱的径向分段数（preview 6 / standard 10 / high 16）。
- 叶片多边形的细分/合并（单叶 → 叶簇合并）。
- 是否生成 LOD2  impostor。

渲染层的 `season` 只控制叶色和叶存在性（落叶/常绿），不改变骨架。

它们**都不控制**：芽的数量、分枝概率、节间长度、叶片数量、骨架拓扑。这样同一输入在不同 quality/LOD 下的轮廓统计应一致（允许细分误差），评估不会因为表现参数改变结论。

### 4.6 调用示例

```ts
const tree = generate('ginkgo-biloba', 20261204, 80);
const mesh = tessellate(tree, { quality: 'standard', lod: 0 });

viewer.setSeason('autumn');   // 只改叶色/叶存在性
viewer.add(mesh);

console.log(tree.stats.heightM, tree.stats.dbhM, tree.stats.crownWidthM);
console.log(tree.hash); // 可写入评估报告，复现同一棵树

// 年龄序列共享历史
const young = generate('ginkgo-biloba', 20261204, 20);
const old = generate('ginkgo-biloba', 20261204, 80);
// young 的存活枝条路径应全部出现在 old 中（半径可不同）
```

---

## 5. 生成算法

### 5.1 总览

```text
generate(species, seed, age):
  spec = registry.load(species, options.speciesVersion)
  validate(seed, age, spec)
  tree = initSeedling(spec)
  targetYear = ceil(age)
  for y in 1 .. targetYear:
      light = buildLightGrid(tree, spec, y)
      for bud in tree.activeBuds sorted by path:
          rng = stream(seed, bud.path, y, "growth")
          if not survive(bud, light, y, spec, rng):
              kill(bud); continue
          shoots = elongate(bud, light, y, spec, rng)
          for shoot in shoots:
              addSegmentAndBuds(tree, shoot, y)
      selfPrune(tree, y, spec)
      updateRadii(tree, spec)
      enforceBudgets(tree, spec, y)
      updateOrgans(tree, spec, y)
      snapshot(tree, y)          // 可选，供年龄滑动缓存
  if frac(age) > 0:
      interpolateYear(tree, targetYear, frac(age), spec)
  finalize(tree)
  return tree
```

复杂度和预算见 5.11。下面按模块说明。

### 5.2 初始化

`age = 0` 的树是一个带顶芽的幼苗：

- 主干起点 `(0,0,0)`，方向 `(0,1,0)`，初始半径由物种可选字段 `morphology.seedlingRadiusM` 给出（默认 5 mm）。
- 顶芽 `path="0"`，`order=0`，`birthYear=0`。
- 可选 2–3 个低位置侧芽（模拟子叶/基部萌蘖），由 `architecture.basalShoots` 控制；v1 默认关闭，避免所有树都“丛生”。

第一年由一个顶芽生成 1 段主干 + 若干侧芽；具体节间数由 `shoots.internodeByOrderM` 的首项和当年目标高生长量共同决定。

### 5.3 年循环

每年做六件事：

1. **光环境**：用上一年的叶片占据体素，计算每个体素的天穹可见度（5.6）。
2. **芽决策**：顶芽继续；侧芽按年龄、位置、光、顶端优势决定萌发/休眠/死亡。
3. **伸长与分枝**：每个萌发芽生成 1 个顶生新段 + `k` 个侧芽；方向由向性、重力、噪声合成。
4. **自疏**：连续多年低光的枝条死亡；下部枝条随年龄脱落，树冠基部上升。
5. **次生加粗**：按 pipe model 自叶向根累计截面积，反算半径；主干在 1.3 m 处得到 DBH。
6. **花/果**：达到成熟年龄后，按性别和物候在短枝/叶腋/枝顶着生花、果、球果或柔荑花序；数量受 `cropDensity` 和器官预算控制。

顺序固定，所有集合按 `path` 排序后再遍历，避免哈希表顺序影响结果。

### 5.4 芽与分枝

芽的状态：

```ts
type BudState = 'active' | 'dormant' | 'dead';

interface Bud {
  path: string;
  order: number;
  position: Vec3;
  direction: Vec3;       // 单位向量
  birthYear: number;
  vigor: number;         // 0..1，随年龄和光衰减
  state: BudState;
  parentSegmentId: number;
}
```

**存活**：

```text
survive = (order <= maxOrder)
       && (age <= maxAgeYears)
       && (light >= lightMin(order))
       && (rng() < survivalBase(order) * light^lightExponent)
```

**萌发**：顶芽默认继续（除非达到最大年龄或模拟顶枯）；顶芽不参与 `survive` 的随机死亡，否则主干会随机断头。侧芽萌发数：

```text
k = round(lateralDensity(order)
        * light^0.8
        * vigor
        * (1 + 0.3 * noise))
k = clamp(k, 0, maxLateral(order))
```

这里的 `order` 是**父枝序**；新萌发的侧枝记为 `order+1`。`lateralDensity`、`maxLateral`、`survivalBase`、`lightExponent`、`lightMin`、`K` 是引擎级参数，按枝序有默认表；M0 若发现物种差异显著，再提升为物种包字段（schema minor 升级）。这样 v0.1 的物种包不必为每个机制都填一堆数，但默认值必须在代码里集中定义、可审计。

M1 的初始默认值（**工程起点，不是植物学数据**）：

| 参数 | order 0 | order 1 | order 2 | order 3 | order 4 |
|---|---|---|---|---|---|
| `lateralDensity` | 0.8 | 1.5 | 3.0 | 5.0 | 0 |
| `maxLateral` | 1 | 2 | 3 | 5 | 0 |
| `survivalBase` | 1.0 | 0.95 | 0.90 | 0.85 | 0.75 |
| `lightMin` | 0.05 | 0.10 | 0.15 | 0.20 | 0.25 |

`lightExponent` 默认 0.8；`decayLength` 默认 0.5 m；`K` 默认 2 年。所有默认值集中在 `core/growth/defaults.ts`，标定报告里记录改动。

**顶端优势**：侧芽的萌发概率乘以 `1 - apicalDominance * exp(-distanceFromTip / decayLength)`。距离顶端越远，抑制越弱；这对应生长素抑制的简化模型。

**枝序方位**：侧芽在母枝圆周上的角度由 `branchPattern` + `leaves.phyllotaxisDeg` 决定：

- `spiral`：每个侧芽按 137.5°（或物种给的叶序角）递进。
- `opposite`：每节 2 个侧芽，相隔 180°，相邻节旋转 90°（交互对生）。
- `whorled`：每节 2–4 个侧芽等角分布，节间拉开层片。
- `alternate`：每节 1 个侧芽，按叶序角递进。

**合轴**：若 `trunk: sympodial`，顶芽在每年末停止，选择最强侧芽作为下一年的主轴（路径挂在该侧芽下），形成合轴主干。不能简单把顶芽标记为死亡，否则树会停止长高。

**二型枝（银杏）**：长枝上的侧芽有两种命运：

- 大部分成为短枝：`short-shoot`，节间 1–3 mm，顶端每年簇生 3–8 片叶，几乎不再伸长。
- 少量成为长枝：继续伸长，形成新的骨架。

短枝是银杏视觉识别的关键，不能只当作“节间很短的枝”。引擎用 `shoots.dimorphic` 和 `leafAssembly: 'fascicle'` 表达；短枝的叶片组是 `fascicle`，不是单个 `single`。

**落叶小枝（水杉）**：侧生小枝是“叶+枝”的复合单位，冬季整体脱落。引擎把它建模为 `spray` 叶片组：一根细轴 + 两列对生条形叶；落叶时整个 spray 消失，而不是逐叶掉落。这既符合植物学，也大幅减少叶片实例数。

### 5.5 向性与重力

新段方向由五项加权合成：

```text
d_new = normalize(
    w_parent * d_parent
  + w_light  * lightDirection
  + w_gravity * (0, -1, 0)
  + w_outward * outwardRadial
  + w_noise  * randomUnitVector
)
```

- `w_parent`：惯性/延续，避免枝条乱拐。
- `w_light`：向光性；`lightDirection` 由光环境采样给出（最强天穹方向），不是简单“向上”。
- `w_gravity`：正向为下垂（垂柳、水杉小枝、白桦细枝），负向为向上（顶芽、银杏壮枝）。
- `w_outward`：离心生长，帮助树冠展开；按枝序和冠幅反馈调节。
- `w_noise`：个体差异；幅度由 `architecture.directionNoise` 控制。

**重力下垂**用梁弯曲近似，而不是常数角度：

```text
droopAngle += c_droop * (length^2 / max(radius^2, eps)) * (1 + leafLoad)
```

`c_droop` 由 `architecture.weeping` 映射得到（引擎常数 × weeping），物种包不单独暴露。垂柳在枝条达到一定长度后 `c_droop` 快速增大，形成“先上扬、后下垂”的帘状枝；水杉的小枝下垂但大枝上升，靠 `weeping` 只作用于 order ≥ 2 实现。

**分枝角**从截断正态分布采样：

```text
angle ~ Normal(mean = branchAngleByOrderDeg[order], sd = 8°)
angle = clamp(angle, 10°, 85°)
```

数组索引用**父枝序**：`order=0`（主干）取数组第 0 项，对应一级枝的角度；`branchAngleByOrderDeg` 的长度可以小于 `maxOrder`，末项向后复用。角度是子枝与父枝轴的夹角，不是与竖直方向的夹角；文档和物种包里必须写清楚，避免实现时混淆。

### 5.6 光环境与自疏

v1 用粗体素 + 天空方向采样，不做完整辐射度：

- 体素分辨率 0.5 m（大树可自适应到 1 m），范围是树冠包围盒 + 2 m。
- 每个体素存叶片面积密度（由 `leafAssembly` 的面积近似累加）。
- 天空采样 6–9 个方向（天顶 + 45° 环带 8 个方向），沿方向步进，累计不透明体素；`light = 未遮挡比例`。
- 芽点取最近 8 个体素三线性插值；新芽用父段位置的光照。
- 每年更新一次；老树（age > 2/3 maxAge）可每 2 年更新，减少开销。

光环境是主要开销，预算 ≤30% 总生成时间。超过时按“分辨率 → 方向数 → 更新频率”的顺序降级，并把降级写进 `warnings`，评估报告要记录；不能悄悄换算法导致结果不可复现。

**自疏**：

```text
if light < lightMin(order) for K consecutive years:
    kill branch subtree
```

`K` 默认 2–3 年；`lightMin` 按枝序升高（内部/下部枝条先死）。同时用 `morphology.selfPruning` 控制“枯枝保留”比例：v1 只保留少量枯枝作为视觉细节，默认全部移除，避免画面脏。

**为什么不用空间殖民算法做主生成**：空间殖民擅长生成“抢占空间”的细枝网络，但它没有年龄、没有顶端优势、难以保证同种子跨年龄一致。v1 把它作为可选的“末级枝填充器”（M4 试验），不进入核心。

### 5.7 次生加粗

采用 pipe model 的简化形式：父段截面积 ≥ 子段截面积之和 + 叶片支持的等效面积。

```text
area(segment) = Σ area(child) + pipeAlpha * leafArea(segment)
radius = sqrt(area / π) * pipeSafety
radius = max(radius, minRadius(order))
```

- 自叶向根后序遍历，一次完成。
- `pipeAlpha`（物种包 `allometry.pipeAlpha`）是叶面积折算系数，用成熟树的 DBH 标定；`pipeSafety` 默认 1.1。
- DBH 用主干在 1.3 m 处的插值半径 × 2，不是基部半径；基部半径另存，用于板根/视觉。
- 主干半径按树高做轻微 taper：`r(h) = r0 * (1 - taper * h/H)`；枝条按自身长度 L 做同样收分。`taper` 由物种包 `allometry.taper` 给定；但 1.3 m 处必须与目标 DBH 对上。
- 叶片面积用叶组近似：`single` 用叶片椭圆面积，`fascicle` 用 count × 单叶面积，`spray` 用 length × width × 密度。
- 板根（水杉、樟、老银杏）用基部 0–0.5 m 的半径放大 + 4–6 条径向棱实现，不建独立根几何。

**校验**：`Corner's rule`（基部直径与支持的总枝长相关）和 `Leonardo's rule`（父截面积 ≈ 子截面积之和）作为 sanity check，不作为硬约束。若 pipe model 给出的 DBH 与物种目标差 >20%，优先检查叶面积和 `pipeAlpha`，而不是直接改半径。

### 5.8 叶与叶组

叶片不逐个挂在枝上，而是以**叶组**为单位：

| 叶组 | 适用 | 几何 | 目的 |
|---|---|---|---|
| `single` | 樟、垂柳、白桦 | 1 个低多边形叶面（2–4 三角形） | 普通阔叶 |
| `fascicle` | 银杏 | 2–4 个扇形代表叶面，绕短枝顶端放射 | 还原簇生叶；生物 3–8 片只用于叶面积 |
| `spray` | 水杉 | 细轴 + 一片锯齿状叶带（6–10 三角形），整组可脱落 | 还原羽状小枝；不逐针建模 |

叶组的好处：

- 减少实例数：水杉一个 10 cm 小枝有 40+ 片叶，低多边形用一片叶带表示，三角面从 40+ 降到 6–10。
- 语义正确：银杏的短枝叶簇、水杉的落叶小枝都是植物学单位，不是渲染技巧。
- 评估一致：轮廓按渲染叶面计算，叶面积/LAI 按生物叶片数计算；两者分开报告，不混用。

**渲染叶面数 ≠ 生物叶片数**：`TreeStats.leafCount` 记生物叶片数（用于 pipe model、LAI、统计），三角面预算按“渲染叶面数”算。低多边形允许只画代表性叶面，但不能在报告里把两者混为一谈。

低多边形叶片用 flat shading，不贴 alpha 纹理；叶形由 `leaves.shape`（`shapeId`）选择多边形轮廓：扇形叶 6–8 边、阔叶 5–7 边、针叶细三角形或窄条、披针叶 4–5 边。颜色用顶点色/面片色，叶组内允许 ±8% 明度变化。

叶片朝向：新叶朝光、老叶朝外；每片叶绕法线随机旋转 ±30°，避免所有叶面共面。叶片颜色由 `leaves.colorSpring` / `colorSummer` / `colorAutumn` 和季节插值；秋季落叶前按物种物候降低饱和度/换色。

### 5.8.1 花与果（繁殖器官）

v1 做花/果，但只做低多边形器官，不做解剖细节。器官是 canonical 模型的一部分；季节只控制可见性和颜色，不改变拓扑/hash。

**着生位置与形态**：

- 银杏：短枝叶腋/顶端。雌株种子 2.5–3.5 × 1.6–2.2 cm，黄/橙黄，9–10 月成熟；雄株花粉球花 1.2–2.2 cm，3–4 月 [1]。
- 水杉：小枝/枝顶，雌雄同株。花粉球花 2.5–5.5 × 2–3.8 mm，2–3 月；球果 1.4–2.5 × 1.6–2.3 cm，10–11 月成熟 [2]。
- 樟：叶腋圆锥花序。花绿白/淡黄，约 3 mm，4–5 月；果紫黑，6–8 mm，8–11 月 [3]。
- 垂柳：柔荑花序。雄花序 1.5–2(–3) cm、雌花序 2–3(–6) cm，3–4 月；蒴果 3–4 mm [4]。
- 白桦：下垂雌花序 2–5 × 0.6–1.4 cm，6–7 月；果序 7–9 月，小坚果具翅 [5]。

**性别**：

- `breedingSystem = 'dioecious'`（银杏、垂柳）时，`sex = fnv1a32("sex") % 2`，由 seed 决定；雄株只长花粉球花/雄柔荑，雌株只长种子/雌柔荑。评估果实特征时只用雌株 seed 子集，报告 n。
- 雌雄同株（水杉、白桦）`sex = 'monoecious'`；两性花（樟）`sex = 'hermaphroditic'`，花/果都可出现。
- `TreeModel.sex` 是输出的一部分，但由 seed 派生，不增加输入。

**数量与成熟**：

```text
if age >= maturityAgeYears:
    organDensity = cropDensity * vigor * lightFactor
    count = round(organDensity * shootLength * speciesFactor)
```

- 器官按 `path` 稳定编号（`.../f1`、`.../fr1`），跨年龄一致。
- v1 不做大小年（alternate bearing）；`cropDensity` 固定。
- 数量上限：器官实例 ≤400/树（花+果）；每个实例的 `count` 表示簇内个数，生物总数可到 2000 花/1000 果，用于统计，不进实例/三角面预算。超预算按 `(vigor, path)` 裁剪并写 warning。

**几何与预算**：

- `geometryId` 决定低多边形形状：`ginkgo-seed`（6–8 面椭球）、`ginkgo-pollen-cone`（细长锥）、`metasequoia-cone`（6–8 面球果）、`camphor-berry`（6 面小浆果）、`willow-catkin`（细长条带/毛茸簇）、`birch-catkin`（下垂条带）。
- 每个器官 4–12 三角形；花/果颜色用顶点色，幼果/成熟果由渲染层按月份插值。
- 器官进 LOD0/LOD1；LOD2 可省略或合并为点精灵。
- 三角面预算：花/果 ≤2k tris/树（LOD0）。

**季节**：

- 春：花/花粉球花/柔荑；夏：幼果、绿果；秋：成熟果/球果/秋色；冬：落叶树无器官（常绿樟果可延至初冬）。
- 月份来自物种包 `floweringMonths` / `fruitingMonths`；渲染层按 `season` + 月份决定可见性和颜色，不进入 hash。
- `ReproductiveOrgan` 不存 stage；渲染层用物种物候 + `season` 计算花/幼果/成熟果的可见性和颜色，避免同一棵树在不同季节产生不同 canonical 模型。

### 5.9 年龄控制

单纯靠局部规则，树高和冠幅会随随机种子漂移，年龄语义不可控。v1 用“目标曲线 + 局部反馈”：

**目标曲线**（Richards）：

```text
H*(t) = hMax * (1 - exp(-kH * t))^pH
D*(t) = dMax * (1 - exp(-kD * max(0, t - t0)))^pD
W*(t) = wMax * (1 - exp(-kW * t))^pW
```

- `hMax/dMax/wMax` 是该物种在目标生境下的渐近值，不是历史极值。
- `t0` 是达到胸高（1.3 m）的年龄，通常 3–8 年。
- 参数在 M0 用文献/实测数据拟合；物种包里的初值必须标注“待标定”。
- `morphology.crownShapeByAge` 与 `growth.wMaxM` 必须一致（`wMax ≈ hMax × 成熟 W/H`）；标定脚本要检查，不一致直接报错，避免两套冠形目标打架。

**顶芽伸长**：

```text
vigor(y) = clamp((H*(y) - H*(y-1)) / L_ref, 0.05, 1.5)
apicalLength = internode(order=0) * vigor(y) * lightFactor * (1 + 0.2*noise)
```

`y` 是当前模拟年份；第 y 年的高生长是 `H*(y) - H*(y-1)`，不是 `H*(y+1) - H*(y)`。

**冠幅反馈**：

```text
if currentCrownWidth < 0.85 * W*(t):
    lateralBreak *= 1.2; outwardWeight *= 1.2
if currentCrownWidth > 1.15 * W*(t):
    selfPruning *= 1.2; lateralBreak *= 0.8
```

反馈必须 clamp，且每年最多调整 ±20%，否则会出现“树冠忽大忽小”的振荡。M1 先用开环参数，M2 再加反馈。

**为什么不直接用目标高度反推每段长度**：那会让树的节间长度随年龄剧烈变化，看起来像被拉伸。正确做法是让**顶端优势、芽数量和光竞争**自然产生高度，目标曲线只调节 vigor 和反馈，不直接写死坐标。

### 5.10 随机数与稳定性

这是本项目最容易出错的地方，单独强调。

**错误做法**：全局一个 RNG，按调用顺序取数。加一个侧芽、改一个循环顺序，整棵树全变；年龄 t 和 t+1 的历史对不上。

**正确做法**：每个决策一条独立流，键是 `(seed, path, year, purpose)`。路径稳定，年份稳定，用途稳定；增删其他枝条不影响本枝条的随机序列。

```ts
function stream(seed: number, path: string, year: number, purpose: string) {
  let h = seed >>> 0;
  h = (h ^ hash32(path)) >>> 0;
  h = (h ^ Math.imul(year, 0x9E3779B1)) >>> 0;
  h = (h ^ hash32(purpose)) >>> 0;
  return pcg32(h);
}
```

**量化比较**：

```ts
const p = clamp(probability, 0, 1);
const roll = rng.nextUint32() % 1_000_000;
const pass = roll < Math.floor(p * 1_000_000);
```

不要用 `rng.nextFloat() < p` 直接比较；浮点末位差异在跨平台时可能翻转。量化后，概率边界稳定。

**路径规则**：

- 主干 `"0"`。
- 第 i 个一级枝 `"0/i"`，i 从 0 开始，按生成顺序编号。
- 二级枝 `"0/i/j"`。
- 短枝 `"0/i/j/s"`；叶组不参与路径（叶组位置由段 + t 决定）。
- 子序号按生成顺序**追加**，不复用；新增侧枝不会重排已有路径。
- 死亡枝条的路径保留在历史中，但不再产生新决策；新枝编号不复用。

**种子改变什么、不改变什么**：

| 变异源 | 典型幅度 | 说明 |
|---|---|---|
| 分枝角 | ±8° | 在物种均值附近采样，不改变整体冠形 |
| 节间长度 | ±15% | 影响个体高矮/疏密，不改变枝序规则 |
| 侧芽萌发 | 相对 ±20% | 个体冠幅差异的主因 |
| 叶大小 | ±10% | 不改变叶形和叶序 |
| 树冠不对称 | 低频噪声 | 让树冠不是完美旋转体 |
| 树干倾斜 | ±3° | 少量个体差异，不模拟风倒 |

物种级特征——叶形、叶序、最大枝序、常绿性、物候、树皮类型、成熟高/DBH 目标——**不随 seed 改变**。如果盲评能靠“叶子形状”区分个体，说明 seed 越权了。

### 5.11 复杂度与预算

设 `B_y` 为第 y 年活跃芽数，`S` 为总段数，`L` 为渲染叶面数（叶组展开后）。

- 时间：`O(Σ B_y * cost_light + S * cost_radius)`；光环境是大头。
- 空间：`O(S + L)`；叶组用 typed array 存，避免每叶一个对象。

| 预算项 | 目标 | 硬上限 | 说明 |
|---|---|---|---|
| canonical 段数（100 年银杏） | 15k | 50k | 不含 LOD 合并 |
| 渲染叶面数（LOD0） | 8k | 20k | 每面 2–4 三角形 |
| 生物叶片数 | 50k | 200k | 用于 pipe model/LAI/统计，不进三角面预算 |
| 花/果器官实例 | 300 | 400 | 每实例 4–12 三角形；`count` 记簇内个数 |
| 花/果三角面（LOD0） | ≤2k | ≤4k | 低多边形器官 |
| LOD0 三角面 | 40k | 60k | 枝干 + 叶面 + 器官 |
| 生成时间（M1 笔记本） | ≤500 ms | ≤1 s | 与 quality 无关 |
| 查看器帧率（单树 1080p） | 60 fps（LOD1） | 30 fps（LOD0） | 五棵树同场景 |
| 内存（单树） | 150 MB | 300 MB | canonical + LOD1 |

**芽预算**：若某年活跃芽超过 `maxActiveBuds`（默认 20k），按 `(vigor, path)` 排序，保留高 vigor 的，其余标记 dormant。排序键包含 path，保证确定性。预算触发写 `warnings`，评估报告要记录；不能悄悄改变结果。

**年龄滑动缓存**：查看器请求 `age` 时，若缓存没有，从最近的 keyframe（每 10 年）重放；keyframe 存骨架快照的压缩差分。v1 先做“每次从 0 重算 + 内存缓存最近 5 个年龄”，M4 再优化。

### 5.12 标定工作流

物种包不是手填完就完事，要有离线标定：

```text
for species in speciesPacks:
  for iter in 1..N:
    results = run(seeds=0..31, ages=[5,10,20,50,100,200])
    loss = wH * relErr(H, H*) + wD * relErr(DBH, D*)
         + wW * relErr(crownWidth, W*) + wAngle * angleDist
    update pipeAlpha, vigorScale, lateralDensity, branchAngle
  write calibrated params + report
```

- 优化器先用坐标下降/网格搜索，不上 CMA-ES；参数维度低（<15），可解释。
- 每次标定固定随机种子集，避免“调参调出个好种子”。
- 标定报告存 `eval/calibration/<species>-<date>.md`，记录目标值、初值、终值、残差。
- 人工审美调整（如“银杏再疏一点”）必须通过参数完成，不写特例代码。

### 5.13 失败模式与对策

| 现象 | 可能原因 | 对策 |
|---|---|---|
| 树冠像花椰菜 | 侧芽过多、光竞争太弱 | 降 `lateralDensity`，提高 `lightMin`，加自疏 |
| 枝条像铁丝 | 重力/噪声太小、枝序角太整齐 | 加 `directionNoise`，按枝序调角，加下垂 |
| 树干太细/太粗 | `pipeAlpha` 或叶面积估算错 | 用 pipe model 反查，按 DBH 目标标定 |
| 年龄大了但树不长 | vigor 衰减太快/目标曲线不对 | 检查 `H*(t)` 和 `L_ref`，打印年高生长 |
| 同种子不同年龄对不上 | RNG 按调用顺序取数 | 改成路径/年份派生流，加子图测试 |
| 画面像纸片/塑料 | 叶面全共面、没有明度/色相变化 | 叶朝向抖动、颜色方差、面片法线扰动 |

---

## 6. 物种调研摘要

详细调研见 `docs/botany-research.md`。本节只给选种逻辑、关键数据和参数映射。

### 6.1 选种矩阵

| 物种 | 生活型 | 构型原型 | 关键识别特征 | 生成难点 |
|---|---|---|---|---|
| 银杏 *Ginkgo biloba* | 落叶乔木 | 单轴 + 长/短枝二型 | 扇形叶簇生、秋金黄、老树广卵冠 | 短枝与叶簇、粗壮老干 |
| 水杉 *Metasequoia glyptostroboides* | 落叶乔木 | 单轴 + 轮生大枝 + 下垂小枝 | 尖塔冠、羽状落叶小枝、秋橙红 | 复合小枝、板根、塔形 |
| 樟 *Cinnamomum camphora* | 常绿乔木 | 广卵冠 + 互生革质叶 | 离基三出脉、深绿密冠 | 常绿密冠、叶片朝向 |
| 垂柳 *Salix babylonica* | 落叶乔木 | 开展冠 + 强烈下垂枝 | 帘状细枝、狭披针叶 | 重力下垂、疏透感 |
| 白桦 *Betula platyphylla* | 落叶乔木 | 通直细干 + 细枝疏冠 | 白色剥落树皮、三角叶 | 树皮、细枝比例 |

选这 5 个的理由：

1. **构型跨度大**：直立/下垂、常绿/落叶、二型枝/羽状枝、扇形/阔叶/条形叶，能检验引擎的通用性。
2. **中国常见**：城市、公园、山地照片在 Wikimedia/iNaturalist/PPBC 上都容易找到，M0 的网络收集成本低。
3. **识别特征明确**：轮廓、叶形、树皮、秋色都有强特征，便于盲评和特征对比。
4. **难度递进**：白桦/垂柳偏轮廓，银杏/水杉偏器官结构，樟偏常绿密冠；先易后难。

### 6.2 关键形态数据

| 性状 | 银杏 | 水杉 | 樟 | 垂柳 | 白桦 |
|---|---|---|---|---|---|
| 最大树高 | 40 m | 50 m | 30 m | 18 m | 30 m |
| 最大胸径 | 4.0 m | 2.5 m | 3.0 m | — | — |
| 树冠 | 幼圆锥→老广卵 [1] | 狭圆锥→广圆锥 [2] | 广卵形 [3] | 开展疏散* | 幼锥→疏展* |
| 叶 | 扇形，宽 5–8 cm | 条形，0.8–1.5 cm | 卵状椭圆形，6–12 cm | 狭披针形，9–16 cm | 三角状卵形，3–9 cm |
| 叶序 | 长枝螺旋、短枝簇生 | 对生、羽状二列 | 互生 | 互生 | 互生 |
| 秋色 | 金黄 [1] | 橙红 [2] | 常绿 [3] | 黄绿* | 金黄* |
| 花/果 | 种子 2.5–3.5 cm，9–10 月 | 球果 1.4–2.5 cm，10–11 月 | 花 3 mm，4–5 月；果 6–8 mm | 柔荑 1.5–6 cm，3–4 月 | 雌花序 2–5 cm，6–7 月 |
| 树皮 | 灰褐纵裂 | 橙褐片剥→暗褐纵裂 | 黄褐纵裂 | 灰黑纵裂 | 灰白纸状剥落 |

表中各列的数据来源：

- 银杏：[1]
- 水杉：[2]
- 樟：[3]
- 垂柳：[4]
- 白桦：[5]

银杏古树极值取自 [7]。上海城市造林样本的 DBH/H/冠幅均值 [6] 只用于量级校验，不作为生长曲线。表中 `*` 表示工程描述/待实测：Flora of China 对垂柳/白桦的冠形与秋色没有直接描述，M0 用照片和色卡校准。

### 6.3 特征 → 参数映射

| 植物学特征 | 物种包字段 | 引擎行为 |
|---|---|---|
| 单轴/合轴 | `architecture.trunk` | 顶芽是否持续；合轴时顶芽每年更换 |
| 轮生/互生/螺旋 | `architecture.branchPattern` | 侧芽在母枝上的角度序列 |
| 最大枝序 | `architecture.maxOrder` | 末级枝不再分枝，只长叶 |
| 枝角 | `architecture.branchAngleByOrderDeg` | 子枝方向采样均值 |
| 顶端优势 | `architecture.apicalDominance` | 侧芽萌发概率随距顶距离衰减 |
| 下垂 | `architecture.weeping` | 重力项权重，按枝序生效 |
| 二型枝 | `shoots.dimorphic` | 短枝命运与叶簇 |
| 叶组类型 | `shoots.leafAssembly` | single/fascicle/spray |
| 叶大小/形状 | `leaves.*` | 叶面尺寸、叶形、密度 |
| 常绿/落叶 | `phenology.evergreen` | 季节切换时是否保留叶片 |
| 花/果 | `reproductive.*` | 器官类型、着生位置、数量、物候阶段 |
| 树皮 | `bark.*` | 色板/面片参数 |
| 生长速度 | `growth.kH/kD/pH/pD` | 年龄目标曲线 |

### 6.4 待核实

以下不是“已知事实”，M0 必须补：

- 5 个物种的**主轴类型**（单轴/合轴）和**构型模型**（Halle-Oldeman 分类）需要文献/实地确认；目前只按功能性状建模，不强行套模型名。
- 分枝角分布、节间长度按枝序的实测分布；文献通常只给“枝斜展/下垂”，不给角度。
- 叶面积指数（LAI）、冠幅/树高随年龄的曲线；照片评估需要这些做目标。
- 各物种的成熟年龄、寿命上限；v1 的 `maxAgeYears` 是工程上限，不是生物学定论。
- 花/果的 `maturityAgeYears`、`cropDensity`、花/果颜色/大小；Flora of China 给尺寸/月份，不给成熟年龄和产量。
- 白桦与垂枝桦（*B. pendula*）的区分：本项目选白桦 *B. platyphylla*，枝条不下垂；不要拿垂枝桦的照片做参考。

---

## 7. 渲染与交互

### 7.0 低多边形风格规范

目标：一眼能认出物种的低多边形树；轮廓、叶形、冠形优先，材质只做色块。

| 项 | 规范 |
|---|---|
| 着色 | flat shading；每个面一个法线，不插值 |
| 颜色 | 顶点色/面片色；每物种 6–10 色（由基色派生）；无贴图 |
| 树干 | 6–8 边广义圆柱；LOD0 每段 1–2 圈 |
| 叶片 | 每叶面 2–4 三角形；扇形 6–8 边；针叶 1–2 三角形；羽状叶带 6–10 |
| 花/果 | 每器官 4–12 三角形；≤2k tris/树（LOD0） |
| 单树面数 | LOD0 ≤60k tris；LOD1 ≤15k；LOD2 可选 ≤3k |
| 描边 | 关闭；v1 不实现 inverted hull |
| 光照 | 1 平行光 + 环境光；可选接触阴影；无 HDRI/透光 |
| 背景 | 评估白底；展示可用单色/渐变 |

风格底线：不靠纹理细节救结构。树冠轮廓不对、叶形不辨识，再多的面数和颜色也没用。

### 7.1 查看器功能

- URL 状态：`?species=ginkgo-biloba&seed=20261204&age=80&season=autumn`，可分享同一棵树。
- 控件：物种下拉、种子输入/随机、年龄滑条/播放、季节切换、花/果开关、LOD、骨架叠加、叶组开关。
- 相机：轨道、正交/透视、预设（正视/侧视/45°/仰视）、自动构图（按包围盒）。
- 调试面板：`stats`、生成耗时、段数/叶组数/三角面数、warning、当前 hash。
- 年龄滑条用 Worker 生成 + 缓存：拖动时先显示最近年龄的 LOD2，松手后再生成精确年龄；避免主线程卡死。
- 截图：固定 1024×1024 / 2048×2048，透明/白底可选；用于评估和文档。
- 对比模式：左侧参考照片、右侧生成图；可调透明度、缩放、水平翻转；照片从 manifest 加载，原图不入库。

### 7.2 材质与光照

为了评估公平，查看器提供两套光照：

- **评估光照**：1 个平行光（45°）+ 环境光、白底、无阴影/景深、正交相机；所有物种一致。
- **展示光照**：2–3 个平行光/轮廓光，可选接触阴影，不用 HDRI，允许轻微色调映射。

材质（全部低多边形、无贴图）：

- 树皮：用 2–3 个色阶的纵向面片/顶点色表达裂纹。白桦用浅色干 + 深色横向短面片（观察特征）；水杉用橙褐基色 + 深色条片面；银杏/樟用灰褐/黄褐面片。不做 triplanar、法线贴图或剥落纹理。
- 叶片：flat shading 低多边形面片，双面；颜色带 ±8% 明度/色相方差；无 alpha test、无透光。
- 花/果：低多边形椭球/球果/柔荑条带，顶点色；春花用花基色，幼果绿，成熟果按季节/月份变到成熟色；不做花瓣/果皮细节。
- 描边：v1 关闭，不做 inverted hull；评估和展示都不启用，避免改变轮廓。

### 7.3 LOD

| LOD | 段几何 | 叶片 | 面数预算 | 用途 |
|---|---|---|---|---|
| LOD0 | order ≤3 画管、6–8 边；末级枝不画管 | 全部叶面 | ≤60k tris | 近景、截图评估 |
| LOD1 | order ≤2 画管、4–6 边；末级枝合并 | 叶簇合并为低多边形叶团 | ≤15k tris | 交互默认 |
| LOD2 | 仅骨架 + 冠层 impostor | 交叉四边形/公告板 | ≤3k tris | 远景、多树（可选） |

**段数不是三角面数**：canonical 段数是结构与模拟预算；渲染层只对达到枝序/半径阈值的段画管，末级枝直接挂叶面或并入叶团。不要把 15k 段都当成 12 三角面的圆柱来估算。

花/果器官在 LOD0/LOD1 保留；LOD2 省略，或把整树器官合并为点精灵/公告板。器官不参与 LOD 的轮廓统计门槛（它们是小尺度细节）。

LOD 切换按屏幕空间误差（段半径投影 < 1 px 时降级）。LOD 不能改变轮廓统计超过 5%，否则评估只用 LOD0。

### 7.4 导出

- glTF 2.0 / GLB：骨架用节点层级或合并 mesh；颜色用顶点色/面片色，不依赖外部贴图。
- 叶片可合并为单 mesh（兼容性优先）或用 `EXT_mesh_gpu_instancing`（体积优先）。
- OBJ：仅调试，不含实例化。
- JSON：canonical 模型，供评估和回归。
- 导出必须带 `hash`、`speciesVersion`、`engineVersion`，否则无法复现。

---

## 8. 测试与评估

### 8.1 测试金字塔

| 层级 | 内容 | 工具 | 频率 |
|---|---|---|---|
| 单元 | RNG、pipe model、角度、schema、路径 | Vitest | 每次提交 |
| 属性 | 1000 组种子的边界/单调性/子图关系 | Vitest + fast-check | 每次提交 |
| 黄金 | 固定 `(species, seed, age)` 的 stats/hash/2D 投影 | Vitest snapshot | 每次提交 |
| 视觉 | 固定相机截图，像素/轮廓 diff | Playwright + Chromium | 每日/内部交付前 |
| 评估 | 照片集指标、盲评 | 自定义脚本 | 里程碑 |

### 8.2 必须成立的不变量

| 编号 | 不变量 | 检查 |
|---|---|---|
| I1 | 同输入同 hash | Node + Chromium 各跑 100 组 |
| I2 | 年龄子图 | `t1 < t2` 时，t1 的存活段路径集合 ⊆ t2；树高非减 |
| I3 | 边界 | 树高 ≤ 1.2×hMax；DBH ≤ 1.2×dMax；冠幅 ≤ 1.5×树高 |
| I4 | 拓扑合法 | 无孤儿段；子段半径 ≤ 父段；长度 > 0 |
| I5 | 叶片合法 | 无叶组挂在死亡段；叶组数 ≤ 预算 |
| I6 | 个体差异有界 | 同物种同年龄，不同种子的树高 CV 5–20%，冠幅 CV 10–25% |
| I7 | 无 NaN/Inf | 全部坐标、半径、角度有限 |
| I8 | 器官合法 | 花/果不挂在死亡段；器官实例 ≤400；雌雄异株的器官类型与 `sex` 一致 |

I2 是核心：它证明“年龄不是重新生成一棵小树”，而是同一棵树的历史状态。实现上，canonical 模型在年龄 t 停止模拟；由于 RNG 按路径/年份派生，t 之前的历史与跑到 T 再截断一致。

### 8.3 照片数据集协议

**规模**：5 物种 × 20 张 = **100 张**；其中 **80 张校准 + 20 张 hold-out**（每物种 16 校准 + 4 hold-out）。每物种的 20 张按季节分配：5 春（花/新叶）、6 夏、5 秋（果/秋色）、4 冬（常绿或落叶结构）；同时覆盖 6 青年 / 10 成熟 / 4 老树。hold-out 每物种 4 张：1 春 + 1 夏 + 1 秋 + 1 冬，年龄 1 青年 + 2 成熟 + 1 老树。

**来源与许可**（网络获取，内部评估）：

| 来源 | 许可 | 使用方式 |
|---|---|---|
| Wikimedia Commons | CC0 / CC BY / CC BY-SA | 主来源；内部可用 |
| iNaturalist | CC0 / CC BY / CC BY-NC | 校准；NC 照片标 `internalOnly` |
| Flickr | CC0 / CC BY / CC BY-SA / NC | 逐张核对许可 |
| 中国植物图像库 PPBC | 站点条款 | 仅内部特征参考；未经许可不随演示/代码发布 |
| USDA PLANTS | Public Domain | 美国物种补充（本 5 种较少） |
| 植物园/大学图库 | 逐条核对 | 补充来源 |

本项目定位内部评估，不对外发布/商用；NC 照片可用于校准和内部报告，但仍需署名，且不得进入公开仓库/演示页。优先 CC0 / CC BY / CC BY-SA；**不使用**“All rights reserved”、Pinterest、Google 图片直链或无法确认作者的图。所有照片在 `eval/photos/ATTRIBUTION.md` 里署名。

**选取要求**：

- 孤立木或林缘木，树冠完整；排除重剪、截干、绿篱、盆栽/盆景、严重病虫害。
- 阴天或顺光，天空背景干净；避免强逆光。
- 优先长焦（等效 ≥100 mm）、距离 ≥15 倍冠幅；网络图没有 EXIF 时 `focalLengthMm` 写 `null`，只比较比例。
- 有比例参照（人、栏杆、标牌）更好；没有时只比较 W/H、分枝角等比例，不比较绝对尺寸。
- 同一棵树/同一来源的重复图只保留一张；用 SHA-256 去重，按来源/个体/地点划分校准与 hold-out，不按随机帧划分。

**年龄/季节类别**：照片很难精确到年，按 `young`（5–15% maxAge）、`mature`（40–70%）、`old`（>80%）三类评估；季节按春/夏/秋/冬标注。生成侧取对应年龄段和季节的多个组合，不强行一一对应。

**分割**：用 SAM/rembg 自动分割 + 人工校正，输出二值 mask；树干与树冠分开标注（可选）。天空、背景、人物全部归为背景。垂柳/白桦的细枝在自动分割中容易丢失，必须人工补枝；只使用 QC 通过的图片。

**存放**：`eval/photos/<species>/<id>.jpg` + `manifest.json`；原图不入 Git（LFS 或外部存储），仓库只存 manifest 和缩略图。许可不明的照片不用。

**manifest 示例**：

```json
{
  "id": "ginkgo-0001",
  "species": "ginkgo-biloba",
  "sourceUrl": "https://commons.wikimedia.org/wiki/File:...",
  "originalUrl": "https://upload.wikimedia.org/...",
  "author": "Example Author",
  "license": "CC BY-SA 4.0",
  "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0/",
  "retrievedAt": "2026-12-04",
  "sha256": "...",
  "ageClass": "mature",
  "season": "autumn",
  "phenophase": "fruiting",
  "view": "front",
  "background": "sky",
  "pruned": false,
  "dbhCm": null,
  "heightM": null,
  "focalLengthMm": 135,
  "cameraHeightM": null,
  "notes": "",
  "internalOnly": false,
  "holdout": false
}
```

### 8.4 指标

所有指标在**高度归一化 + 基部对齐**后计算；不比较绝对像素尺寸。

低多边形风格下，**IoU、分形维数、gap fraction、颜色只作诊断参考**；硬门槛是盲评物种识别、特征清单、冠幅/树高比、年龄一致性和性能。IoU 用来发现“冠形偏胖/偏瘦”，不是优化目标。

**1. 轮廓 IoU（参考）**

```text
IoU = |M_gen ∩ M_photo| / |M_gen ∪ M_photo|
```

- 生成图用正交相机、白底、同一季节渲染；照片用长焦（等效 ≥100 mm）近似正交，残余透视误差在报告中说明。
- 允许水平平移和 ±5° 旋转搜索最优对齐；不允许非均匀缩放。
- 每个 `(species, ageClass)` 渲染 10 个种子，报告 median、IQR、best-of-10。
- **不设通过线**。低多边形与照片的轮廓本来就有风格差；低于 0.45 时要在报告里解释是冠形问题还是风格差，不能靠调大冠幅去刷分。

**2. 冠幅/树高比误差（门槛）**

```text
err = |(W/H)_gen - (W/H)_photo| / (W/H)_photo
```

目标：median ≤20%。这个指标比 IoU 稳定，适合先调；它直接对应“树看起来是不是太胖/太瘦”。

**3. 分枝角分布（目标，不阻塞交付）**

- 对照片 mask 和生成 mask 分别做 skeletonize，提取分叉点到末端的分枝，计算与父枝的夹角。
- 用 Wasserstein-1 距离比较两个角度分布；目标 ≤12°。
- 照片侧只能提取可见的 2D 投影角，生成侧用同一相机投影后计算，保证可比。
- 密冠（樟）内部枝条不可见，skeletonize 只能给出外轮廓和上部主枝；这类物种的角度指标样本少，报告里必须标注有效样本量，不能用一个数掩盖。

**4. 分形维数（参考）**

```text
D = lim_{ε→0} log N(ε) / log(1/ε)
```

用 box-counting，ε 取 2–64 px；报告 `|D_gen - D_photo|`，不设门槛。低多边形会系统性降低分形维数，绝对值不可直接比较，只看同物种随年龄的趋势是否合理。

**5. 叶密度/空隙率（参考）**

在树冠高度的 25%、50%、75% 三个水平带，计算冠幅包围盒内的天空像素比例（gap fraction）。报告三个带的误差；低多边形叶片是面片，空隙率天然偏高，不设硬门槛。常绿树和落叶树的季节要匹配。

**6. 异速生长（门槛）**

```text
relErr_H = |H_gen - H*(age)| / H*(age)
relErr_D = |DBH_gen - D*(age)| / D*(age)
```

目标 ≤20%。这里比的是物种目标曲线，不是单张照片（照片年龄不可靠）。

**7. 颜色（参考）**

四季色板（春叶/花、夏绿、秋果/秋色）：在树冠 mask 内做 HSV 直方图，计算 Earth Mover's Distance；只报告，不设门槛。低多边形是色块，颜色分布本来就和照片不同。

**8. 盲评（门槛）**

- 参与者 ≥10：3 名植物学背景、3 名 3D/视觉、4 名普通用户。
- 任务 A：给 5 张生成图（随机物种），选物种；正确率 ≥80%。
- 任务 B：**特征清单**。每张图按该物种的 5–6 条识别特征逐条打“有/无”（清单来自 `docs/botany-research.md` 各物种的“视觉识别特征”小节，如银杏的扇形叶、短枝叶簇、老树广卵冠、粗壮主干、秋色，再加花/果）；每条特征在 10 人中的共识 ≥80% 记为通过。花/果项按季节检查：春看花/柔荑，夏看幼果，秋看成熟果/球果，冬看常绿果或落叶结构。
- 任务 C：低多边形风格可用性 1–5 分（5 = 可直接用于游戏/演示资产）；目标 M3 ≥3.5，M5 ≥4.0。**不做“真假照片”2AFC**：低多边形和照片本来就能区分，这个测试没有意义。
- 随机化顺序、匿名、无反馈；记录参与者背景和耗时。

### 8.5 统计与报告

- 每个指标报告：median、IQR、n、按物种/年龄类别分组。
- 生成侧 10 个种子；照片侧每物种 ≥16 张校准；用 bootstrap 给 95% CI。
- 报告模板：`eval/reports/<date>/report.md` + `metrics.csv` + 缩略图 contact sheet。
- 报告必须分两栏：**门槛指标**（确定性、盲评、特征清单、冠幅比、异速、性能）和**参考/目标指标**（IoU、分形、gap、颜色、分枝角）。不能用一个总分掩盖“结构通过、色块/风格未通过”。

### 8.6 验收阈值（初始）

| 指标 | M3 基线 | M5 目标 | 性质 |
|---|---|---|---|
| 确定性 | 100% | 100% | 门槛 |
| 盲评物种识别率 | ≥70% | ≥80% | 门槛 |
| 特征清单通过率（含花/果） | ≥60% | ≥80% | 门槛 |
| 冠幅/树高误差 | ≤30% | ≤20% | 门槛 |
| 异速生长误差 | ≤30% | ≤20% | 门槛 |
| 年龄子图/树高单调 | 100% | 100% | 门槛 |
| 100 年生生成时间 | ≤2 s | ≤1 s | 门槛 |
| 场景帧率（LOD1，5 树 1080p） | ≥45 fps | ≥60 fps | 门槛 |
| 分枝角 W1 | ≤15° | ≤12° | 目标，不阻塞 |
| 低多边形风格可用性 Likert | ≥3.5 | ≥4.0 | 参考/体验 |
| 轮廓 IoU median（成熟） | 报告 | 报告 | 参考 |
| 分形维数差 | 报告 | 报告 | 参考 |
| gap fraction 误差 | 报告 | 报告 | 参考 |
| 颜色 EMD | 报告 | 报告 | 参考 |

这些是**工程验收线**，不是论文指标；M3 根据实际基线调整一次，之后冻结并写入报告。参考指标不参与交付阻塞，但必须在报告里解释异常。

### 8.7 消融实验

至少做四组，回答“哪个机制真的有用”：

1. 去掉光竞争/自疏 → 看冠形和枯枝比例变化。
2. 去掉年龄目标曲线 → 看 H/DBH 漂移。
3. 用全局 RNG 替代路径派生流 → 看跨年龄一致性（应失败）。
4. 用单一叶面片替代叶组 → 看水杉/银杏的轮廓和实例数。
5. 关闭 flat shading → 看物种辨识度是否下降（验证低多边形风格规范）。

每组固定 10 个种子、3 个年龄、5 个物种；报告指标变化和视觉对比图。

### 8.8 CI

```text
lint + typecheck
schema validate (all species packs)
unit + property + golden (Node)
build viewer
visual smoke (Playwright, 1 species × 3 ages, 不比较像素，仅确保无报错/空白)
```

视觉像素 diff 作为 nightly/内部交付前检查，只在有 GPU 的 runner 上跑；没有 GPU 时用 SwiftShader，允许阈值放宽。每次提交的 CI 只做 smoke（无报错/空白）。评估脚本不进 CI（太慢），按里程碑手动跑。

---

## 9. 里程碑

按 1–2 名工程师 + 0.5 名植物学顾问估算；周期为自然周，可并行压缩。

| 阶段 | 周期 | 交付物 | 退出条件 |
|---|---|---|---|
| M0 研究与规格冻结 | 2 周 | 5 物种调研 v0.1（含花/果物候）、网络照片 manifest（≥50 张）、schema v1、技术 spike（银杏骨架 + three.js） | 文档评审通过；物种参数有来源；spike 能在浏览器画出骨架 |
| M1 引擎内核 | 2 周 | 年循环、RNG、pipe model、光环境 v0、2D 调试渲染；银杏 + 水杉 | 确定性/子图测试通过；100 年生 ≤1 s；两物种轮廓可辨 |
| M2 物种包与查看器 | 2 周 | 5 个物种包 v0.5、WebGL 查看器、低多边形叶组 + 花/果器官、LOD0/1、年龄滑条 | 5 包 schema 通过；LOD0 ≤60k tris；查看器 60 fps；可截图/导 glTF |
| M3 评估基线 | 1.5 周 | 100 张网络照片（80 校准 + 20 hold-out，含四季）、评估脚本、首份报告、标定 v1 | 指标可复现；基线数字；差距清单 |
| M4 风格与性能 | 2 周 | 低多边形叶形/色板、花/果几何、树皮色阶、平直着色、自疏调优、LOD2 可选、性能优化 | 门槛指标达标；参考指标有解释 |
| M5 内部交付 | 1 周 | 文档、内部演示页、复现包、最终报告 | 门槛验收清单全绿；参考指标有解释；他人可按文档复现 |

**关键路径**：M0 的物种参数 → M1 的年龄/光模型 → M3 的评估反馈 → M4 的调参。网络照片收集要尽早开始，不能等引擎做完。

若只有 1 名工程师，M2/M4 各加 1 周；优先保证 M0–M3 的“结构 + 评估”闭环，LOD2 可以延后。

**每阶段 Definition of Done**：

- 代码通过 CI；新增/修改的物种包通过 schema。
- 关键决策写入本文档的 ADR 或“已决策/剩余问题”。
- 评估相关改动附带前后对比图/指标。
- 不引入来源不明的资产。

---

## 10. 风险与对策

| 风险 | 概率/影响 | 对策 |
|---|---|---|
| 低多边形简化后不像该物种 | 高/高 | 物种包先过“识别特征”清单；叶形轮廓优先；盲评前置到 M1 |
| 年龄与尺寸对不上 | 高/高 | 目标曲线 + 标定脚本；年高生长日志；M1 就验证 |
| 花/果季节/性别错误 | 中/高 | 物候月份表；雌雄由 seed 派生；四季截图测试；花/果特征清单 |
| 花/果实例/面数爆炸 | 中/中 | 器官实例 ≤400；`count` 记簇内个数；LOD2 省略 |
| 随机不稳定/跨年龄断裂 | 中/高 | 路径派生 RNG；量化比较；子图测试；Code review 重点 |
| 性能随年龄爆炸 | 中/高 | 芽预算、自疏、LOD、Worker；M1 建立基准 |
| 照片评估过拟合 | 中/高 | hold-out 集；多种子；按来源/个体划分；不按单张调参 |
| 评估主观、争议 | 中/中 | 结构指标 + 盲评 + 置信区间；报告区分门槛/参考 |
| 风格不统一（面数/色板） | 中/中 | 7.0 风格规范；固定色板与面数预算；视觉 QA |
| 网络照片许可/署名复杂 | 高/中 | 优先 CC0/CC BY；manifest 记录许可；NC 标 `internalOnly`；PPBC 未经许可不发布 |
| 范围膨胀（根/花/风） | 高/中 | 非目标写死；新需求进 v2 backlog |
| 物种参数不可靠 | 高/中 | 每个数值带来源；不确定标 `TBD`；敏感性分析 |

---

## 11. 已决策与剩余问题

### 11.1 已决策（2026-12-04）

| 问题 | 决策 |
|---|---|
| 视觉风格 | 低多边形（low-poly），平面着色、色块化 |
| 物种与年龄 | 5 物种；工程年龄上限 300 年（按物种） |
| 照片来源 | 网络获取；100 张（80 校准 + 20 hold-out） |
| 轮廓 IoU | 只作诊断参考，不作验收门槛 |
| 面数预算 | LOD0 ≤60k tris；LOD1 ≤15k；LOD2 可选 ≤3k |
| 描边 | v1 关闭，不实现 inverted hull |
| 使用范围 | 内部评估，不对外发布/商用；NC 照片仅内部使用 |
| 季节 | 四季（春/夏/秋/冬），色板 + 叶/花/果物候 |
| 运行形态 | 只做浏览器；Node 仅构建、单测、评估 |
| 根系 | 不做独立根系；只做基部膨大/板根 |
| 花/果 | 做花、果、球果、柔荑花序，按物候显示 |

### 11.2 剩余细节（不阻塞 M0）

1. **花/果密度**：`cropDensity` 初值是否合适？M3 用照片校准，可能按物种调整。
2. **季节切换**：默认 0.5–1 s 的色板/可见性渐变，还是瞬切？当前建议渐变。
3. **LOD2**：是否必须交付？当前定位可选，优先级低于 LOD0/LOD1。

---

## 11.5 实现状态（MVP，2026-12-04）

本节记录代码实际做到什么，避免把设计目标误当成已完成能力。

### A. 已实现

- `src/core/growth.ts`：按年推进的确定性引擎。入口为 `generate(spec: SpeciesPack, seed: number, ageInput: number): TreeModel`。
  - 每个活跃芽每年产生一段枝条；顶端芽继续，侧芽按物种的分枝模式、光近似、顶端优势和芽寿命产生。主干侧枝不再每年出现：只有 `end.y` 达到 `firstBranchHeightM + k × branchTierGapM` 时才产生一层一级枝。
  - 树高由 `growth.hMaxM/kH/pH` 的饱和曲线控制；胸径由 `kD/pD` 控制；主枝扩展用“向 `wMax/2` 饱和”的曲线，速率与 `kH` 关联。
  - 低枝自疏：按 `crownBaseRatioByAge` 计算枝下高，低于该高度的整条一级枝标记 `deathYear`，叶片/器官同步移除；已有枝的插入高度不变。
  - 枝角优先按 `branchAngleByCrownThirdDeg` 的冠层下/中/上三分段取均值，再叠加噪声和向性；没有该字段时回退到 `branchAngleByOrderDeg`。
  - 半径使用 **pipe model + DBH 标定**：先按支撑叶面积自下而上累积，再整体缩放到 `dbhTarget`；一级/二级枝有基于枝链长度的最小细长比，分叉处强制子枝不大于父枝。基部另做小范围根颈膨大，不影响 1.3 m 处 DBH。分枝基座保持在父枝轴线上，由枝领几何遮盖接缝；不再把基座外移到父枝表面，避免弯曲/倾斜父枝上出现可见断口。
  - 叶组、花/果/球果/柔荑器官按物种物候和性别生成；器官实例上限 400。
  - 预算：活跃芽 600、段 50000、叶组 30000；截断时写入 `warnings`，不静默丢数据。
  - `canonicalHash` 对段、叶组、器官、统计量做非加密哈希，用于确定性回归。
- `src/species/index.ts`：5 个物种包的注册表、冠幅曲线插值、季节叶色、叶可见性、花/果物候阶段。
- `src/render/geometry.ts`：three.js 几何构建。
  - 枝干为分段低边圆柱；视觉半径有 3.4× 夸张（低多边形风格，不改变 stats 中的真实 DBH）。
  - 叶片为程序化多边形（扇形/条形/卵形等），双面平面着色，无贴图；夏季渲染叶面约 0.3–1.0 m，银杏扇形略大，水杉用羽状枝片而不是单叶。每个可见枝段至少保留 1 个叶组，并在枝段上取两个点、向枝侧偏移放置叶簇，保证叶量覆盖枝条，而不是只在枝端形成孤岛。
  - 冠内填充叶簇只取渲染可见的 2–3 级枝，不再用随机冠体积点；叶簇的叶面法线随机朝外/朝前，避免全部水平叶面在正视时变成一条线。
  - 花/果为 octahedron / cone / cylinder 低模，按季节阶段显示。
  - 当前 LOD0 实际约 15–28 万三角面（见下表），**明显超过设计文档 60k 的预算**；LOD1/LOD2 尚未实现。这是为“夏季叶片覆盖枝条”暂时付出的预算代价，下一步优先做 LOD。
- 查看器：`index.html + src/main.ts + src/style.css`，支持物种、种子、年龄、四季切换和叶片开关（便于检查裸枝骨架）；OrbitControls；显示树高、DBH、冠幅、段数、叶面数、器官数、三角面数和 canonical hash。
- 工具：`scripts/validate-species.ts`（AJV + 语义校验）、`scripts/debug.ts`（5 物种多年龄基准）、`scripts/stats.ts`、`scripts/leafdist.ts` 等调试脚本。

### B. 实测预算（seed = 20261204）

| 物种 | 年龄 | 树高 | 冠幅 | 冠基 | 段数 | 渲染三角面 | 生成耗时 |
|---|---:|---:|---:|---:|---:|---:|---:|
| 银杏 | 80 | 25.4 m | 16.9 m | 4.2 m | 38,767 | ~221k | ~0.55 s |
| 水杉 | 80 | 34.6 m | 11.0 m | 12.0 m | 39,036 | ~277k | ~0.62 s |
| 樟 | 80 | 19.9 m | 13.1 m | 1.3 m | 39,934 | ~202k | ~0.65 s |
| 垂柳 | 80 | 15.0 m | 13.7 m | 1.2 m | 40,205 | ~145k | ~0.60 s |
| 白桦 | 80 | 23.7 m | 14.2 m | 1.4 m | 40,115 | ~213k | ~0.62 s |

数字来自本机 Node 基准；浏览器内会因 CPU 和几何合并略有差异。当前没有做 LOD 降级，低端设备可能低于目标帧率。

### C. 尚未完成 / 已知问题

1. **物种轮廓区分不足**：银杏/樟/白桦仍偏“通用阔叶树”；水杉现在有裸干和可读的枝层，但上冠仍偏稀、枝层不够规则；垂柳的垂枝帘幕、白桦的白皮和细枝仍需美术与参数迭代。
2. **叶片是低模色块，不是植物学叶片**：银杏扇形、水杉羽状枝片、垂柳长叶已经有形状区分，但近距离仍是放大的多边形；叶脉、锯齿、叶背细节没有做。
3. **没有 LOD**：设计文档要求 LOD0/LOD1（LOD2 可选），代码目前只有单一 LOD0。
4. **没有 glTF 导出、评估脚本、照片 manifest 流程**；当前验证以确定性测试和浏览器截图为主。
5. **树干/枝条接缝**：开口圆柱在分叉处有可见接缝；基部膨大/板根仅做了半径夸张，没有独立几何。
6. **年龄一致性**：低枝自疏已接入，但 50 年与 80 年个体在部分物种上差异仍不够明显；需要按 `crownShapeByAge` 做更严格的目标约束。
7. **“叶面数”与“生物叶片数”不是同一量**：`TreeStats.leafCount`/`renderedLeafCount` 与渲染叶面数要分开读。

### D. 复现命令

```bash
npm install
npm run validate   # 5 个物种包 schema + 语义校验
npm test           # 确定性、年龄子图、季节、几何冒烟测试
npm run build      # tsc + vite 生产构建
npm run dev        # http://127.0.0.1:5173
npm run debug      # 5 物种 × 10/50/100 年基准
```

截图见 `docs/shots/`（银杏、水杉、樟、垂柳、白桦的夏季截图；`contact.png` 为拼图；`ginkgo-biloba-skeleton.png` 为关闭叶片后的裸枝骨架）。

## 12. 附录

### A. 术语

| 术语 | 含义 |
|---|---|
| 芽（bud） | 潜在枝条/叶的生长点；引擎中的模拟单位 |
| 枝序（order） | 主干为 0，一级枝为 1，依此类推 |
| 节间（internode） | 两个节之间的枝段长度 |
| 长枝/短枝 | 银杏的二型枝；短枝节间极短、叶簇生 |
| 叶组 | 渲染和模拟的叶片单位：single/fascicle/spray |
| 器官（organ） | 花、果、球果、柔荑花序等繁殖器官；canonical 模型的一部分 |
| 雌雄异株/同株 | 同种不同株分雌雄 / 同一株有雌雄花；异株的 `sex` 由 seed 决定 |
| 单轴/合轴 | 顶芽持续生长 / 顶芽定期被侧芽替代 |
| pipe model | 父段截面积支持子段和叶面积的加粗规则 |
| canonical model | 与材质/LOD/季节无关的规范化骨架 + 叶组 + 器官 |
| 子图不变量 | 年龄 t 的存活骨架是 t+1 的子图 |

### B. 目录结构（建议）

```text
tree_generator/
├── docs/
│   ├── DEVELOPMENT.md
│   └── botany-research.md
├── schema/
│   └── species.schema.json
├── species/
│   ├── ginkgo-biloba.json
│   ├── metasequoia-glyptostroboides.json
│   ├── cinnamomum-camphora.json
│   ├── salix-babylonica.json
│   └── betula-platyphylla.json
├── src/
│   ├── core/
│   │   ├── rng.ts
│   │   ├── model.ts
│   │   ├── light.ts
│   │   ├── allometry.ts
│   │   └── growth/
│   ├── species/
│   ├── geom/
│   ├── render/
│   ├── eval/
│   └── app/
├── test/
│   ├── unit/
│   ├── property/
│   ├── golden/
│   └── visual/
├── eval/
│   ├── photos/          # 不入库；按 manifest 管理
│   ├── manifests/
│   ├── calibration/
│   └── reports/
├── scripts/
│   ├── validate-species.ts
│   └── calibrate.ts
├── package.json
└── README.md
```

### C. 物种包示例

`species/ginkgo-biloba.json` 是 v0.1 示例，字段与 `schema/species.schema.json` 对应。其余 4 个物种在 M0 按同一模板补齐。注意：

- 所有长度单位是米，角度是度。
- `morphology.maxHeightM` 是物种记录极值；`growth.hMaxM` 是目标生境的渐近值，二者不同。
- `leaves.shape` 是低多边形叶形 ID，不是贴图；`leaves.colorSpring/colorSummer/colorAutumn` 是四季色板基色，季节色由渲染层插值。
- `reproductive` 是必填块：花/果类型、花期/果期、性别、`maturityAgeYears`、`cropDensity`；缺失会被 schema 拒绝。
- `calibration.sourceIds` 只写来源 ID，不写 URL；ID 表见调研文档 0.4，URL 见其 Sources。
- 标定后的参数必须带 `calibratedAt`，未标定的值在 `notes` 里标 `TBD`。

### D. 方法与文献

以下文献支撑算法选择；不逐条对应正文引用，按作者-年份列出。

- Halle, F., Oldeman, R. A. A., & Tomlinson, P. B. (1978). *Tropical Trees and Forests: An Architectural Analysis*. Springer.
- Honda, H. (1971). Description of the form of trees by the parameters of the tree-like body. *Journal of Theoretical Biology*, 31(2), 331–338.
- Prusinkiewicz, P., & Lindenmayer, A. (1990). *The Algorithmic Beauty of Plants*. Springer.
- Weber, J., & Penn, J. (1995). Creation and rendering of realistic trees. *SIGGRAPH '95*, 119–128.
- Shinozaki, K., Yoda, K., Hozumi, K., & Kira, T. (1964). A quantitative analysis of plant form—the pipe model theory. *Japanese Journal of Ecology*, 14, 97–105.
- Niklas, K. J. (1994). *Plant Allometry: The Scaling of Form and Process*. University of Chicago Press.
- Corner, E. J. H. (1949). The durian theory or the origin of the modern tree. *Annals of Botany*, 13(4), 367–414.
- Barthélémy, D., & Caraglio, Y. (2007). Plant architecture: a dynamic, multilevel and comprehensive approach to plant form, structure and ontogeny. *Annals of Botany*, 99(3), 375–407.
- Godin, C., & Caraglio, Y. (1998). A multiscale model of plant topological structures. *Journal of Theoretical Biology*, 191(1), 1–46.
- Runions, A., Lane, B., & Prusinkiewicz, P. (2007). Modeling trees with a space colonization algorithm. *Eurographics Workshop on Natural Phenomena*.
- Palubicki, W., Horel, K., Longay, S., et al. (2009). Self-organizing tree models for image synthesis. *ACM Transactions on Graphics*, 28(3), 58.
- Pirk, S., Stava, O., Kratt, J., et al. (2012). Plastic trees: interactive self-adapting botanical tree models. *ACM Transactions on Graphics*, 31(4), 50.

### E. 数据来源

物种形态数据引用编号 [1]–[7] 与 `docs/botany-research.md` 的 Sources 一致；完整 URL 见本文末尾的 Sources。编号由引用账本统一生成，不手工维护。

## Sources

[1] http://www.efloras.org/florataxon.aspx?flora_id=2&taxon_id=200005235 — Ginkgo biloba, Flora of China
[2] http://efloras.org/florataxon.aspx?flora_id=3&taxon_id=200005396 — Metasequoia glyptostroboides, Flora of China
[3] http://www.efloras.org/florataxon.aspx?flora_id=2&taxon_id=200008697 — Cinnamomum camphora, Flora of China
[4] http://www.efloras.org/florataxon.aspx?flora_id=3&taxon_id=200005760 — Salix babylonica, Flora of China
[5] http://efloras.org/florataxon.aspx?flora_id=3&taxon_id=200006161 — Betula platyphylla, Flora of China
[6] https://cdn.sciengine.com/doi/pdf/966CA3EA79F54D4E8FE5467244F6FF87 — 上海市主要造林树种的胸径-树高模型研究
[7] http://xnldxb.ns.swfu.edu.cn/article/doi/10.11929/j.issn.2095-1914.2015.01.012 — 江西省银杏古树资源及生长特性分析
