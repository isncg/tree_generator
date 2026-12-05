# 树种植物学调研（v0.1）

本文档为植物 3D 随机生成器提供**可计算的物种特征**。目标不是写植物志，而是回答三个问题：

1. 这个物种长什么样，哪些特征让它在照片里能被认出来？
2. 哪些特征可以变成生成参数，哪些只是描述性文字？
3. 哪些数值有可靠来源，哪些还需要 M0 实测？

配套文件：`docs/DEVELOPMENT.md`（开发文档）、`schema/species.schema.json`（物种包 schema）、`species/ginkgo-biloba.json`（示例包）。

---

## 0. 方法与原则

### 0.1 来源优先级

1. **Flora of China / 中国植物志**：形态、尺寸、叶序、物候的基准。
2. **地方植物志、林业局/公园资料**：本地生长表现、栽培数据。
3. **同行评议论文**：生长方程、异速生长、生物量、古树调查。
4. **实地测量**：分枝角、节间、叶面积、冠幅/树高——文献通常不给，必须自己测。
5. **照片**：只用于视觉特征和评估，不用于反推精确尺寸。

### 0.2 记录规则

- 每个数值后标来源编号；没有来源的写 `TBD`，不把估计值伪装成事实。
- 长度统一用米（m），叶尺寸可用厘米（cm），但进入物种包前换算成米。
- 角度统一用度（°），定义为**子枝与父枝轴的夹角**。
- 区分“物种记录极值”（如某古树 40 m）和“目标生境渐近值”（用于生长曲线），两者不能混用。
- 区分“生物学寿命”和“工程年龄上限”；v1 的 `maxAgeYears` 是后者。
- 栽培/修剪个体与野生/孤立木分开记录；照片评估优先用未修剪的孤立木。
- “视觉识别特征”各小节是**评估目标和工程描述**，不是植物志原文；颜色、质感、倾斜生长等观察需 M0 用色卡/实测校准。

### 0.3 数据到参数的映射

v1 是**低多边形（low-poly）**风格：叶脉、树皮纹理、叶片透光都不做，调研重点转向**叶形轮廓、冠形、分枝结构、色板**。叶形用 `leaves.shape` ID 表达（如 `fan-notched`、`linear`、`ovate`、`triangular`、`lanceolate`），不是贴图。

```text
文献性状 ──▶ 物种包字段 ──▶ 引擎行为
叶长/叶宽 ──▶ leaves.bladeLengthM/WidthM ──▶ 叶面尺寸
叶序 ──▶ leaves.arrangement/phyllotaxisDeg ──▶ 侧芽角度序列
枝角 ──▶ architecture.branchAngleByOrderDeg ──▶ 子枝方向采样
下垂性 ──▶ architecture.weeping ──▶ 重力项权重
二型枝 ──▶ shoots.dimorphic ──▶ 短枝命运 + fascicle 叶组
常绿性 ──▶ phenology.evergreen ──▶ 季节切换时是否保留叶
花/果 ──▶ reproductive.* ──▶ 器官类型、花期/果期、性别、数量
最大尺寸 ──▶ morphology.maxHeightM/maxDbhM ──▶ 边界与预算
```

### 0.4 来源 ID 与编号

物种包的 `calibration.sourceIds` 用稳定的字符串 ID，不写 URL；ID 与本文 Sources 的编号一一对应：

| sourceId | 编号 | 来源 |
|---|---|---|
| `flora-of-china-ginkgo` | [1] | Ginkgo biloba, Flora of China |
| `flora-of-china-metasequoia` | [2] | Metasequoia glyptostroboides, Flora of China |
| `flora-of-china-cinnamomum` | [3] | Cinnamomum camphora, Flora of China |
| `flora-of-china-salix` | [4] | Salix babylonica, Flora of China |
| `flora-of-china-betula-platyphylla` | [5] | Betula platyphylla, Flora of China |
| `shanghai-dbh-height-2019` | [6] | 上海市主要造林树种的胸径-树高模型研究 |
| `jiangxi-ancient-ginkgo` | [7] | 江西省银杏古树资源及生长特性分析 |
| `uf-ifas-enh734-figure1` | [8] | UF/IFAS ENH-734，图 1（成株整冠） |
| `ncsu-ginkgo-habit` | [9] | NC State Plant Toolbox，银杏全树与叶簇图 |
| `ncsu-dawn-redwood-habit` | [10] | NC State Plant Toolbox，水杉树形与落叶小枝 |
| `uf-ifas-camphor-full-form` | [11] | UF/IFAS ENH326，成熟樟树的开展圆冠 |
| `osu-asian-white-birch-habit` | [12] | Oregon State Landscape Plants，白桦树形与树皮 |

新增来源时先加 ID，再在 Sources 里登记；不要复用 ID 指向不同文献。

---

## 1. 选种矩阵

v1 选 5 个物种，覆盖不同的构型维度，而不是选 5 个“好看的树”。

| 物种 | 科 | 生活型 | 构型原型 | 叶组 | 核心识别特征 | 主要生成难点 |
|---|---|---|---|---|---|---|
| 银杏 *Ginkgo biloba* | 银杏科 | 落叶乔木 | 单轴 + 长/短枝二型 | fascicle | 扇形叶簇生、秋金黄、老树广卵冠 | 短枝、叶簇、粗干 |
| 水杉 *Metasequoia glyptostroboides* | 柏科（原杉科） | 落叶乔木 | 单轴 + 轮生大枝 + 下垂小枝 | spray | 尖塔冠、羽状落叶小枝、秋橙红 | 复合小枝、板根、塔形 |
| 樟 *Cinnamomum camphora* | 樟科 | 常绿乔木 | 广卵冠 + 互生革质叶 | single | 离基三出脉、深绿密冠 | 常绿密冠、叶片朝向 |
| 垂柳 *Salix babylonica* | 杨柳科 | 落叶乔木 | 开展冠 + 强烈下垂枝 | single | 帘状细枝、狭披针叶 | 重力下垂、疏透感 |
| 白桦 *Betula platyphylla* | 桦木科 | 落叶乔木 | 通直细干 + 细枝疏冠 | single | 白色剥落树皮、三角叶 | 树皮、细枝比例 |

**为什么不是 5 个针叶树或 5 个阔叶树**：构型维度太单一，引擎只要调参就能过，无法暴露“物种规则”是否真的存在。银杏的二型枝、水杉的落叶小枝、垂柳的下垂枝、樟的常绿密冠、白桦的白皮细枝，分别需要不同的机制。

**为什么选白桦而不是垂枝桦**：Flora of China 明确白桦枝条**不下垂**，而垂枝桦（*B. pendula*）枝条通常下垂 [5]。两者树皮都白，但轮廓不同；本项目选中国常见的白桦，照片不要混用垂枝桦。

---

## 2. 银杏 *Ginkgo biloba* L.

### 2.1 分类与分布

银杏科银杏属，单种属，中生代孑遗植物。Flora of China 记载可能原产浙江天目山，长期广泛栽培于中国及世界各地，海拔 300–1100 m 的酸性黄壤、排水良好地带 [1]。雌雄异株 [1]。

### 2.2 形态数据

| 性状 | 数值 | 来源 |
|---|---|---|
| 生活型 | 落叶乔木 | [1] |
| 树高 | 可达 40 m | [1] |
| 胸径 | 可达 4 m | [1] |
| 树冠 | 幼时圆锥形，老时广卵形 | [1] |
| 枝 | 长枝与短枝二型；长枝节间 (1–)1.5–4 cm；短枝节间极短、密布叶痕 | [1] |
| 叶 | 长枝上螺旋状散生；短枝上 3–8 枚簇生；扇形，宽 5–8 cm（幼树可达 13 × 8–15 cm） | [1] |
| 叶柄 | (3–)5–8(–10) cm | [1] |
| 秋色 | 亮黄色 | [1] |
| 树皮 | 浅灰或灰褐；老树纵裂 | [1] |
| 种子 | 2.5–3.5 × 1.6–2.2 cm；9–10 月成熟 | [1] |
| 古树极值 | 最大树高 40.0 m、最大胸径 3.57 m、最大冠幅 31.0 m、最大树龄 2900 a（江西调查） | [7] |

### 2.3 构型与物候

- **主轴**：功能上按单轴主干建模；长枝持续伸长，短枝几乎不伸长。Flora of China 没有给“单轴/合轴”的分类，这里按功能性状处理，Halle-Oldeman 模型名待核实。
- **二型枝**：长枝负责扩展骨架，短枝负责叶簇和生殖。短枝是银杏最独特的结构，也是照片里最好认的特征之一。
- **树冠**：幼树圆锥形，老树广卵形 [1]；冠幅/树高比随年龄增大，古树冠幅可达 31 m [7]。
- **物候**：花期 3–4 月，种子 9–10 月成熟 [1]；叶展开/落叶月份 Flora of China 未给，按 `TBD` 处理（示例包暂用 4 月/11 月，待实测）。
- **生长**：寿命极长 [7]；生长速度、成熟年龄、年高生长量待 M0 用古树解析木/栽培记录补。

### 2.4 生成参数映射

| 参数 | v0.1 取值/范围 | 依据与说明 |
|---|---|---|
| `maxAgeYears` | 300 | 工程上限；古树记录 2900 a [7]，v1 不需要模拟到千年 |
| `morphology.maxHeightM` | 40 | 物种记录 [1] |
| `growth.hMaxM` | 32 | 目标生境渐近值，TBD；应低于记录极值 |
| `morphology.maxDbhM` | 4.0 | 物种记录 [1] |
| `growth.dMaxM` | 1.8 | 城市/公园成熟树渐近值，TBD |
| `crownShapeByAge` | 10 a: W/H 0.45 圆锥；50 a: 0.75 卵形；150 a: 0.95 广卵 | 由 [1] 的“幼圆锥→老广卵”工程化；数值 TBD |
| `architecture.trunk` | monopodial | 功能推断；分类待核实 |
| `architecture.branchPattern` | spiral | 叶在长枝上螺旋散生 [1]；枝条排列按螺旋近似 |
| `architecture.maxOrder` | 4 | 0 主干、1 骨架枝、2 枝、3 小枝、4 短枝 |
| `architecture.scaffoldAngleDeg` | 45 ± 8 | TBD；银杏大枝斜展 [1]，具体角度需实测 |
| `architecture.apicalDominance` | 0.75 | TBD；银杏顶端优势中等，老树易分叉 |
| `architecture.weeping` | 0.0 | 无下垂 |
| `shoots.dimorphic` | true | [1] |
| `shoots.shortShootInternodeM` | 0.002 | 短枝节间 1–3 mm，取中值 |
| `shoots.internodeByOrderM` | [0.22, 0.04, 0.03, 0.02] | 长枝节间 1.5–4 cm [1]，按枝序递减；主干取较大值以形成年高生长，属工程初值 |
| `shoots.leafAssembly` | fascicle | 短枝 3–8 叶簇生 [1] |
| `shoots.assemblyLeafCount` | 3–8 | [1] |
| `leaves.shape` | fan-notched | 低多边形扇形叶，顶端缺刻/二裂 |
| `leaves.bladeLengthM` | 0.05–0.10 | 叶宽 5–8 cm [1]；扇形叶长宽相近，初值 |
| `leaves.bladeWidthM` | 0.05–0.08 | [1] |
| `leaves.petioleM` | 0.03–0.10 | [1] |
| `leaves.colorAutumn` | 金黄（如 #E3B52B） | [1] |
| `bark.fissure` | vertical | 老树纵裂 [1] |
| `phenology.evergreen` | false | 落叶 [1] |

### 2.5 视觉识别特征（评估用）

生成图必须能看出：

1. **扇形叶**，不是普通椭圆叶；叶缘有波状缺刻/二裂。
2. **短枝叶簇**：叶片成簇挂在短枝上，不是均匀互生。
3. **老树广卵冠**：冠幅接近或超过树高的一半；幼树明显圆锥形。
4. **粗壮主干**：老树胸径/树高比大，干面有纵裂。
5. **秋色**：整树金黄，颜色相对均匀，不是斑驳的红黄绿。

### 2.6 待核实

- 单轴/合轴与 Halle-Oldeman 构型模型名。
- 大枝分枝角分布、一级枝数量随年龄的变化。
- 短枝的年伸长量、叶簇密度、短枝寿命。
- 叶展开/落叶的具体物候。
- 城市/公园成年树的 H-DBH 曲线；古树数据不能直接当生长曲线。

### 2.7 网络照片筛选建议

- 选公园/寺庙未修剪的孤立木，正、侧两个方向；幼树、中年树、古树各若干。
- 选逆光的叶簇近景，能看清扇形叶和短枝；顺光整树图用来看轮廓。
- 记录是否嫁接（银杏常见嫁接苗，冠形会变）、是否截干。

---

## 3. 水杉 *Metasequoia glyptostroboides* Hu & W. C. Cheng

### 3.1 分类与分布

柏科（传统归杉科）水杉属，单种，白垩纪—新生代孑遗植物。Flora of China 记载原产湖北利川、湖南龙山、重庆石柱一带山谷，海拔 (750–)1000–1300(–1500) m；广泛栽培 [2]。

### 3.2 形态数据

| 性状 | 数值 | 来源 |
|---|---|---|
| 生活型 | 落叶乔木 | [2] |
| 树高 | 可达 50 m | [2] |
| 胸径 | 可达 2.5 m；干基具板根 | [2] |
| 树冠 | 狭圆锥形/尖塔形，老时广圆锥形 | [2] |
| 大枝 | 上升；主枝不规则轮生 | [2] |
| 小枝 | 下垂；侧生小枝对生，冬季连同叶片脱落 | [2] |
| 叶 | 条形，0.8–1.5 cm × 1.2–2 mm；与枝轴成 45–60°；间距 2–5 mm；交互对生、二列 | [2] |
| 秋色 | 橙红 | [2] |
| 树皮 | 幼树橙褐、片状剥落；老树暗红褐至灰色、纵裂 | [2] |
| 球果 | 近球形，1.4–2.5 × 1.6–2.3 cm；10–11 月成熟 | [2] |

### 3.3 构型与物候

- **主轴**：单轴，主干通直；主枝不规则轮生，形成塔形层片 [2]。
- **小枝**：侧生小枝对生、下垂，冬季整体脱落 [2]。这是水杉最独特的“落叶单位”，不能用普通落叶树逐叶脱落来建模。
- **树冠**：幼树狭圆锥/尖塔形，老树广圆锥形 [2]；冠幅/树高比随年龄增大，但始终比银杏窄。
- **物候**：传粉 2–3 月，球果 10–11 月成熟 [2]；叶展开/落叶月份待实测。
- **生长**：Flora of China 未给生长速度；地方林业资料常描述为速生，但需 M0 用栽培记录/解析木确认。

### 3.4 生成参数映射

| 参数 | v0.1 取值/范围 | 依据与说明 |
|---|---|---|
| `maxAgeYears` | 200 | 工程上限；野生母树有数百年个体，TBD |
| `morphology.maxHeightM` | 50 | [2] |
| `growth.hMaxM` | 35 | 目标生境渐近值，TBD |
| `morphology.maxDbhM` | 2.5 | [2] |
| `growth.dMaxM` | 1.2 | TBD |
| `crownShapeByAge` | 10 a: W/H 0.30 圆锥；50 a: 0.45 圆锥；150 a: 0.60 广圆锥 | 由 [2] 工程化；数值 TBD |
| `architecture.trunk` | monopodial | [2] 主干单轴 |
| `architecture.branchPattern` | whorled | 主枝不规则轮生 [2] |
| `architecture.maxOrder` | 3 | 0 主干、1 大枝、2 侧生小枝、3 叶组 |
| `architecture.scaffoldAngleDeg` | 35 ± 6 | 大枝上升 [2]；与竖直方向夹角小 |
| `architecture.apicalDominance` | 0.85 | TBD；塔形需要强顶端优势 |
| `architecture.weeping` | 0.35 | 小枝下垂 [2]；只作用于 order ≥ 2 |
| `shoots.dimorphic` | false | 无长/短枝二型 |
| `shoots.internodeByOrderM` | [0.30, 0.15, 0.04] | 工程初值，TBD |
| `shoots.leafAssembly` | spray | 侧生小枝 + 二列条形叶，整体脱落 [2] |
| `leaves.shape` | linear | 低多边形条形叶/羽状叶带 |
| `leaves.bladeLengthM` | 0.008–0.015 | [2] |
| `leaves.bladeWidthM` | 0.0012–0.002 | [2] |
| `leaves.arrangement` | opposite | 交互对生 [2] |
| `leaves.colorAutumn` | 橙红（如 #C65A2E） | [2] |
| `bark.fissure` | exfoliating → vertical | 幼树片剥、老树纵裂 [2] |
| `phenology.evergreen` | false | 落叶，且侧生小枝整体脱落 [2] |

### 3.5 视觉识别特征（评估用）

1. **尖塔形/窄圆锥冠**：幼树尤其明显，冠幅/树高比小。
2. **水平/上升的轮生大枝**，层片感。
3. **下垂的羽状小枝**：小枝像羽毛，叶条形二列。
4. **秋色橙红**，不是银杏的金黄。
5. **干基板根/膨大**。

### 3.6 待核实

- 大枝轮生的实际层数、层间距、轮生角度。
- 侧生小枝的长度、叶密度、脱落时间。
- 生长曲线、成熟年龄、最大年龄。
- 板根的几何尺寸（高度、径向扩展）。

### 3.7 网络照片筛选建议

- 选水边/公园列植的水杉，整树塔形；低角度板根图优先。
- 近景选羽状小枝和条形叶；秋季选橙红色。
- 避免修剪成绿篱的个体（城市常见），它们失去塔形。

---

## 4. 樟 *Cinnamomum camphora* (L.) J. Presl

### 4.1 分类与分布

樟科樟属，常绿大乔木。Flora of China 记载分布于长江以南、台湾，日本、韩国、越南也有；广泛栽培 [3]。全株有樟脑气味 [3]。

### 4.2 形态数据

| 性状 | 数值 | 来源 |
|---|---|---|
| 生活型 | 常绿大乔木 | [3] |
| 树高 | 可达 30 m | [3] |
| 胸径 | 可达 3 m | [3] |
| 树冠 | 广卵形 | [3] |
| 树皮 | 黄褐，不规则纵裂 | [3] |
| 叶 | 互生；叶柄 2–3 cm；叶片卵状椭圆形，6–12 × 2.5–5.5 cm | [3] |
| 叶质/脉 | 近革质；离基三出脉（triplinerved），侧脉 1–5(–7) 对；上面亮绿，下面灰绿 | [3] |
| 花 | 绿白/淡黄，长约 3 mm；4–5 月 | [3] |
| 果 | 紫黑，卵形/近球形，6–8 mm；8–11 月 | [3] |

### 4.3 构型与物候

- **常绿**：全年保留叶片，季节切换不落叶；老叶更新是渐进的，不是集中落叶。
- **树冠**：广卵形 [3]，成熟树冠幅大、郁闭度高；枝条多级分叉，内部光照弱，自然整枝明显。
- **叶**：互生、革质、离基三出脉；叶片在枝上排列较密，叶面有光泽 [3]。
- **物候**：花 4–5 月，果 8–11 月 [3]；叶更新物候待实测。
- **主轴/构型**：Flora of China 未给；按功能性状暂定单轴/合轴待核实。城市樟树常见多主干/低分叉，可能是修剪或损伤导致，不能直接当物种特征。

### 4.4 生成参数映射

| 参数 | v0.1 取值/范围 | 依据与说明 |
|---|---|---|
| `maxAgeYears` | 300 | 工程上限；古樟可超千年，TBD |
| `morphology.maxHeightM` | 30 | [3] |
| `growth.hMaxM` | 22 | 目标生境渐近值，TBD |
| `morphology.maxDbhM` | 3.0 | [3] |
| `growth.dMaxM` | 1.5 | TBD |
| `crownShapeByAge` | 10 a: W/H 0.55 卵形；50 a: 0.85 广卵；150 a: 1.0 广卵 | 由 [3] 工程化；数值 TBD |
| `architecture.trunk` | monopodial（待核实） | 城市多主干个体多为修剪/损伤 |
| `architecture.branchPattern` | spiral | 叶互生 [3]；枝条螺旋排列近似 |
| `architecture.maxOrder` | 4 | 0 主干、1 骨架、2 枝、3 小枝、4 末级 |
| `architecture.scaffoldAngleDeg` | 50 ± 10 | TBD；广卵冠需要较大开张角 |
| `architecture.apicalDominance` | 0.55 | TBD；樟树多级分叉、顶端优势中等 |
| `architecture.weeping` | 0.0 | 无下垂 |
| `shoots.leafAssembly` | single | 单叶，非簇生 |
| `leaves.shape` | ovate | 低多边形卵状椭圆形叶 |
| `leaves.bladeLengthM` | 0.06–0.12 | [3] |
| `leaves.bladeWidthM` | 0.025–0.055 | [3] |
| `leaves.petioleM` | 0.02–0.03 | [3] |
| `leaves.colorSummer` | 深绿（如 #2F5D3A） | [3] 亮绿/灰绿，工程取值 |
| `bark.fissure` | vertical | 不规则纵裂 [3] |
| `phenology.evergreen` | true | [3] |

### 4.5 视觉识别特征（评估用）

1. **广卵形、浓密常绿冠**，冬季不落叶。
2. **叶面亮绿、叶背灰绿**，叶片近革质，边缘全缘/微波状。
3. **离基三出脉**：近景可见三条主脉从基部发出；远景看不清，但叶形和密度可辨。
4. **黄褐纵裂树皮**，老树粗壮。
5. **冠层可有新老叶色差**（工程目标，非植物志数据）。

### 4.6 待核实

- 主轴类型、分枝角、一级枝数量。
- 叶面积指数、冠幅/树高随年龄曲线。
- 城市多主干/低分叉是遗传还是修剪导致。
- 老叶更新节奏、春秋叶色变化。

### 4.7 网络照片筛选建议

- 选公园/校园未修剪的孤立樟树，整树广卵冠；冬季常绿效果优先。
- 近景选叶（离基三出脉、叶背灰绿）、树皮纵裂。
- 避免截干、重剪的街道树。

---

## 5. 垂柳 *Salix babylonica* L.

### 5.1 分类与分布

杨柳科柳属，落叶乔木。Flora of China 记载分布广泛，中国各地、亚洲、欧洲均有；常用于编织、木材和绿化 [4]。喜水边是常见栽培/野生观察；Flora of China 条目未给生境描述，待 M0 核实。

### 5.2 形态数据

| 性状 | 数值 | 来源 |
|---|---|---|
| 生活型 | 落叶乔木 | [4] |
| 树高 | 可达 18 m | [4] |
| 枝 | 细长下垂，淡褐黄、淡褐或带紫，无毛 | [4] |
| 树皮 | 灰黑，不规则开裂 | [4] |
| 叶 | 狭披针形/线状披针形，9–16 × 0.5–1.5 cm | [4] |
| 叶缘 | 细锯齿 | [4] |
| 叶柄 | (3–)5–10 mm | [4] |
| 花序 | 雄花序 1.5–2(–3) cm；雌花序 2–3(–6) cm；3–4 月 | [4] |
| 果 | 蒴果 3–4 mm；4–5 月 | [4] |

### 5.3 构型与物候

- **下垂枝**：枝条细长、下垂，形成帘状外貌 [4]。这是垂柳的核心特征，也是与白桦（枝不下垂）的关键区别。
- **树冠**：Flora of China 未直接给冠形；按“枝下垂、树冠开展”工程描述为开展而疏散，具体 W/H 待实测。
- **树干**：树皮灰黑、不规则开裂 [4]；城市垂柳常见倾斜干、低分叉，可能与水边生境/修剪有关。
- **物候**：花期 3–4 月，果 4–5 月 [4]；叶展开/落叶待实测。
- **生长**：Flora of China 未给速度；柳属通常生长较快，但需 M0 确认，不写死。

### 5.4 生成参数映射

| 参数 | v0.1 取值/范围 | 依据与说明 |
|---|---|---|
| `maxAgeYears` | 80 | 工程上限；柳树寿命相对短，TBD |
| `morphology.maxHeightM` | 18 | [4] |
| `growth.hMaxM` | 15 | 目标生境渐近值，TBD |
| `morphology.maxDbhM` | 0.8 | TBD；Flora of China 未给 |
| `growth.dMaxM` | 0.6 | TBD |
| `crownShapeByAge` | 10 a: W/H 0.7 开展；30 a: 0.95；60 a: 1.1 | 工程初值，TBD |
| `architecture.trunk` | sympodial（待核实） | 垂柳常见低分叉/斜干，但需文献确认 |
| `architecture.branchPattern` | spiral | 叶互生 [4]；枝条螺旋排列近似 |
| `architecture.maxOrder` | 4 | 0 主干、1 大枝、2 枝、3 小枝、4 末级 |
| `architecture.scaffoldAngleDeg` | 45 ± 12 | TBD；开展冠需要较大角度 |
| `architecture.apicalDominance` | 0.5 | TBD；垂柳分枝多、顶部优势弱 |
| `architecture.weeping` | 0.9 | 枝细长下垂 [4]；只作用于 order ≥ 2，且随枝长增强 |
| `shoots.leafAssembly` | single | 单叶 |
| `leaves.shape` | lanceolate | 低多边形狭披针形叶 |
| `leaves.bladeLengthM` | 0.09–0.16 | [4] |
| `leaves.bladeWidthM` | 0.005–0.015 | [4] |
| `leaves.petioleM` | 0.003–0.010 | [4] |
| `bark.fissure` | vertical | 不规则开裂 [4] |
| `phenology.evergreen` | false | 落叶 |

### 5.5 视觉识别特征（评估用）

1. **帘状下垂枝**：枝条从高处垂下，末端接近地面；这是最强特征。
2. **狭长披针叶**，细锯齿，叶量疏透。
3. **树冠开展而疏散**，不是致密团块；能看到枝条间的空隙。
4. **灰黑纵裂树皮** [4]；水边个体常倾斜生长（观察描述，待核实）。
5. **叶色偏黄绿**（工程目标，非植物志数据），不是鲜艳秋色。

**垂柳的枝冠**：UF/IFAS 的整株照片 [8] 可见几根向外上方展开的大枝托起宽冠，细梢从枝端垂落，叶幕下缘高低不齐。模型分开生成承重枝、外伸侧枝和带狭叶的垂梢。见同株的[夏季叶幕](shots/salix-babylonica-summer.png)和[冬季枝形](shots/salix-babylonica-winter.png)。照片用于定性观察；枝长、密度和颜色未经实测标定。

**垂柳的花果**：实地近照 [13] 可用来区分带明显花药的雄花序和枝上的雌花序；NC State [14] 记录了蒴果由绿转褐。工程查看器的[同枝月度近景](shots/salix-babylonica-phenology.jpg)保留这一顺序和着生点。三至五月是本物种包的演示窗口，不能由参考照片推出某一天的开花率或结果数。

### 5.6 待核实

- 主轴类型（单轴/合轴）、低分叉比例。
- 下垂开始的枝龄/枝长阈值；不同光照下下垂程度。
- 分枝角、枝密度、叶面积指数。
- 生长曲线、寿命上限。

### 5.7 网络照片筛选建议

- 水边/公园整树帘状枝优先；低角度能突出下垂感。
- 近景选狭披针叶和细枝；冬季选枝干结构图。
- 避免刚重剪（“馒头柳”）的个体，它们没有下垂枝。

---

## 6. 白桦 *Betula platyphylla* Sukaczev

### 6.1 分类与分布

桦木科桦木属，落叶乔木。Flora of China 记载分布于中国东北、华北、西北、西南高山，以及俄罗斯远东、蒙古东部、朝鲜北部、日本；海拔 700–4200 m 的温带阔叶林、山坡、沟谷 [5]。地方林业资料常称其为次生林先锋树种/观赏树；Flora of China 未给这一生态位描述，待核实。

### 6.2 形态数据

| 性状 | 数值 | 来源 |
|---|---|---|
| 生活型 | 落叶乔木 | [5] |
| 树高 | 可达 30 m | [5] |
| 树皮 | 灰白，纸状分层剥落 | [5] |
| 枝 | 暗灰/暗褐，**不下垂**；小枝褐色，疏生树脂腺体 | [5] |
| 叶 | 三角状卵形/菱状卵形/宽卵形，3–9 × 2–7.5 cm | [5] |
| 叶缘 | 重锯齿或单锯齿、缺刻状重锯齿 | [5] |
| 侧脉 | 5–7(–9) 对 | [5] |
| 叶柄 | 1–2.5 cm | [5] |
| 花序 | 雌花序下垂，2–5 × 0.6–1.4 cm；6–7 月 | [5] |
| 果 | 7–9 月 | [5] |

### 6.3 构型与物候

- **树干**：通直、细长，树皮灰白、纸状剥落 [5]；这是白桦最强的识别特征。
- **枝**：枝条不下垂 [5]；小枝细、褐色 [5]，形成细密的枝网（冬季颜色为观察描述，待核实）。
- **树冠**：Flora of China 未直接给冠形；按“通直干 + 细枝”工程描述为幼树圆锥/卵形、成熟后疏展，W/H 待实测。
- **物候**：花期 6–7 月，果 7–9 月 [5]；叶展开/落叶待实测。
- **分类注**：Flora of China 提到 Skvortsov 认为 *B. platyphylla* 可能是 *B. pendula* 的同义词，但该志仍按独立种处理 [5]。本项目按 *B. platyphylla* 的“枝不下垂、叶三角状”建模。

### 6.4 生成参数映射

| 参数 | v0.1 取值/范围 | 依据与说明 |
|---|---|---|
| `maxAgeYears` | 120 | 工程上限；桦树寿命相对短，TBD |
| `morphology.maxHeightM` | 30 | [5] |
| `growth.hMaxM` | 24 | 目标生境渐近值，TBD |
| `morphology.maxDbhM` | 0.8 | TBD；地方资料有 80 cm 记载，需核实 |
| `growth.dMaxM` | 0.5 | TBD |
| `crownShapeByAge` | 10 a: W/H 0.5 圆锥；30 a: 0.65 卵形；80 a: 0.75 疏展 | 工程初值，TBD |
| `architecture.trunk` | monopodial | 通直主干 [5]；待核实 |
| `architecture.branchPattern` | spiral | 叶互生 [5]；枝条螺旋排列近似 |
| `architecture.maxOrder` | 4 | 0 主干、1 骨架、2 枝、3 小枝、4 末级 |
| `architecture.scaffoldAngleDeg` | 50 ± 10 | TBD；细枝疏冠需要中等开张 |
| `architecture.apicalDominance` | 0.7 | TBD；通直干需要较强顶端优势 |
| `architecture.weeping` | 0.15 | 枝不下垂 [5]；仅末级细枝允许轻微下垂，不能做成垂枝桦 |
| `shoots.leafAssembly` | single | 单叶 |
| `leaves.shape` | triangular | 低多边形三角状卵形叶 |
| `leaves.bladeLengthM` | 0.03–0.09 | [5] |
| `leaves.bladeWidthM` | 0.02–0.075 | [5] |
| `leaves.petioleM` | 0.01–0.025 | [5] |
| `bark.fissure` | exfoliating | 纸状分层剥落 [5]；老树基部可纵裂/变黑 |
| `phenology.evergreen` | false | 落叶 |

### 6.5 视觉识别特征（评估用）

1. **白色/灰白树皮**，纸状剥落 [5]；老树基部变黑、纵裂是常见观察，待核实。
2. **通直细干**，胸径/树高比小；树冠不厚重。
3. **三角状/菱状叶**，重锯齿，侧脉 5–7 对。
4. **细枝网**：小枝细、褐色 [5]，枝条不下垂。
5. **疏展冠**，能看到枝间空隙，不是致密团块。

### 6.6 待核实

- 树皮剥落的几何尺度（横向条带宽度、颜色分层）。
- 小枝密度、分枝角、叶面积指数。
- 生长曲线、成熟年龄、最大胸径。
- 与垂枝桦的野外区分（枝条是否下垂、叶基形状）。

### 6.7 网络照片筛选建议

- 选通直树干 + 白皮近景（横向皮孔、剥落片）；冬季选枝网图。
- 选未修剪的林地/公园个体，避免“截干丛生”的绿化苗。
- 确认不是 *B. pendula*（垂枝桦）误标；两者不要混用照片。

---

## 7. 跨物种参数对照

| 参数 | 银杏 | 水杉 | 樟 | 垂柳 | 白桦 |
|---|---|---|---|---|---|
| `maxAgeYears`（工程） | 300 | 200 | 300 | 80 | 120 |
| `hMaxM`（渐近） | 32 | 35 | 22 | 15 | 24 |
| `dMaxM`（渐近） | 1.8 | 1.2 | 1.5 | 0.6 | 0.5 |
| `trunk` | monopodial | monopodial | monopodial? | sympodial? | monopodial |
| `branchPattern` | spiral | whorled | spiral | spiral | spiral |
| `maxOrder` | 4 | 3 | 4 | 4 | 4 |
| `leafAssembly` | fascicle | spray | single | single | single |
| `dimorphic` | true | false | false | false | false |
| `weeping` | 0.0 | 0.35 | 0.0 | 0.9 | 0.15 |
| `evergreen` | false | false | true | false | false |
| 成熟 W/H（初值） | 0.75–0.95 | 0.45–0.60 | 0.85–1.0 | 0.95–1.1 | 0.65–0.75 |

“?”表示需要 M0 核实；这些值不是物种定论，是生成器的工程初值。

**量级校验（城市造林样本）**：上海 8 个主要造林树种的实测样本中，水杉平均胸径 13.7 cm、树高 9.3 m、冠幅 3.9 m（n=469），樟平均胸径 17.2 cm、树高 7.1 m、冠幅 4.3 m（n=1129）[6]。这些数据来自城市人工林，年龄、修剪和立地不明，只能用来检查生成器的成熟树量级，不能直接当生长曲线。

### 7.1 花/果物候与器官

v1 做四季花/果，每个物种包需要 `reproductive` 块。下表的月份/尺寸来自 Flora of China；`maturityAgeYears`、`cropDensity` 是工程初值，M0 标定。

| 物种 | 性别 | 花 | 花期 | 果/种子 | 果期 | geometryId（花/果） |
|---|---|---|---|---|---|---|
| 银杏 | 雌雄异株 | 花粉球花 1.2–2.2 cm | 3–4 月 | 种子 2.5–3.5 × 1.6–2.2 cm，黄/橙黄 | 9–10 月 | `ginkgo-pollen-cone` / `ginkgo-seed` |
| 水杉 | 雌雄同株 | 花粉球花 2.5–5.5 × 2–3.8 mm | 2–3 月 | 球果 1.4–2.5 × 1.6–2.3 cm | 10–11 月 | `metasequoia-pollen-cone` / `metasequoia-cone` |
| 樟 | 两性 | 花绿白/淡黄，约 3 mm | 4–5 月 | 果紫黑，6–8 mm | 8–11 月 | `camphor-flower` / `camphor-berry` |
| 垂柳 | 雌雄异株 | 雄柔荑 1.5–2(–3) cm；雌柔荑 2–3(–6) cm | 3–4 月 | 蒴果 3–4 mm | 4–5 月 | `willow-catkin` / `willow-capsule` |
| 白桦 | 雌雄同株 | 下垂雌花序 2–5 × 0.6–1.4 cm | 6–7 月 | 小坚果具翅，1.5–2 mm | 7–9 月 | `birch-catkin` / `birch-samara` |

数据来源：[1]–[5]。花期/果期是 Flora of China 的一般时期，地域和年份差异待实测。银杏雌株才有种子；评估果实特征时只用 female seed 子集并报告 n。

---

## 8. 调研缺口与 M0 任务

### 8.1 必须补的定量数据

| 数据 | 方法 | 样本量 | 用途 |
|---|---|---|---|
| 树高、DBH、冠幅、枝下高 | 测高仪/皮尺/激光测距 | 每物种 ≥20 株，覆盖幼/中/老 | 生长曲线、异速生长 |
| 分枝角（子枝 vs 父枝） | 照片量角/现场量角器 | 每株 3 个一级枝，每物种 ≥5 株 | `branchAngleByOrderDeg` |
| 节间长度（按枝序） | 现场测 3 个枝序各 5 段 | 每物种 ≥5 株 | `internodeByOrderM` |
| 叶长/叶宽/叶柄 | 每株 30 片，随机取 | 每物种 ≥5 株 | 叶片尺寸分布 |
| 叶面积指数/冠层空隙率 | 半球摄影/LAI-2200 | 每物种 ≥5 株 | 叶密度、gap fraction |
| 短枝叶簇数（银杏） | 现场计数 | ≥30 个短枝 | `assemblyLeafCount` |
| 侧生小枝长度/叶数（水杉） | 现场测 30 个小枝 | ≥5 株 | spray 参数 |
| 树皮颜色/裂纹/剥落 | 色卡 + 近景照片 | 每物种 ≥10 株 | 色板/面片参数 |
| 花/果形态与物候 | 花期/果期照片 + 现场计数/量尺 | 每物种 ≥10 株，至少 2 个地点 | `reproductive.*` |
| 年龄 | 栽植记录/年轮/古树档案 | 尽可能 | 生长曲线 |

### 8.2 必须核实的分类/构型问题

1. 5 个物种的主轴类型（单轴/合轴）和 Halle-Oldeman 构型模型，查文献 + 实地确认。
2. 银杏长枝/短枝的转换比例、短枝寿命。
3. 水杉大枝轮生的层数、层间距；侧生小枝的脱落机制。
4. 樟树多主干/低分叉是遗传、修剪还是损伤。
5. 垂柳下垂枝的起始枝龄/枝长阈值。
6. 白桦与垂枝桦的野外区分，确保照片不混。

### 8.3 数据管理

- 每个物种一个 `species/<id>.json`；每个数值的 `sourceIds` 指向调研文档的 Sources。
- 未测值写 `TBD`，不要用“看起来差不多”的数。
- 实测数据存 `eval/measurements/<species>.csv`，包含个体 ID、地点、日期、测量人、方法。
- 照片存 `eval/photos/<species>/`，`manifest.json` 记录来源 URL、作者、许可、年龄类别、视角、是否修剪、`internalOnly`；原图不入 Git，仓库只存 manifest/缩略图。

### 8.4 网络照片筛选清单

| 项 | 要求 |
|---|---|
| 数量 | 每物种 20 张：16 校准 + 4 hold-out；幼/中/老 6/10/4；季节 5 春/6 夏/5 秋/4 冬 |
| 视角 | 正、侧优先；整树为主，近景补叶/树皮/花/果 |
| 镜头 | 优先等效 ≥100 mm、距离 ≥15×冠幅；无 EXIF 记 `null` |
| 背景 | 天空/纯色优先；避免建筑、电线、人物遮挡 |
| 光照 | 阴天/顺光；避免强逆光 |
| 参照 | 有比例参照更好；没有只比较比例 |
| 来源/许可 | CC0 / CC BY / CC BY-SA 优先；NC 标 `internalOnly`；不用“All rights reserved”/Pinterest/Google 直链 |
| 元数据 | 物种、sourceUrl、author、license、retrievedAt、sha256、年龄类别、季节、物候阶段、DBH/H（可测）、修剪情况 |
| 排除 | 重剪、截干、绿篱、严重病虫害、盆栽/盆景、重复图 |

---

## 常见园林树种扩展

首轮扩展以四种树的自然株形、叶序、叶形和季节差异为目标。下列链接是植物园或大学的原始物种资料及照片入口，不转载照片。叶长、花果和月份有文献依据；分枝层距、冠幅随龄曲线、叶量、成熟年龄和样本年龄上限仍是工程初值，不是实测生长模型。

| 树种 | 建模与观察重点 | 参考 |
|---|---|---|
| 鸡爪槭 *Acer palmatum* | 低处分枝、树冠开展；单叶对生并掌状深裂，采用夏绿、秋红的代表性色型，不代表所有栽培品种。 | [Oregon State University：株形、枝和叶](https://landscapeplants.oregonstate.edu/plants/acer-palmatum) |
| 桂花 *Osmanthus fragrans* | 紧凑的常绿阔叶冠；对生革质叶、叶腋小花。按秋花类型表现，春季果实与当年秋花不是同一年成熟的一批。 | [Flora of China：木犀属](https://www.iplant.cn/foc/pdf/Osmanthus.pdf)；[NC State：株形与花](https://plants.ces.ncsu.edu/plants/osmanthus-fragrans/) |
| 桃树 *Prunus persica* | 小乔木、低位开展枝，春视图取先花后叶的花期；夏视图有狭披针叶和核果。 | [NC State：树姿、花与果](https://plants.ces.ncsu.edu/plants/prunus-persica/) |
| 雪松 *Cedrus deodara* | 单干、分层侧枝与下垂小枝；针叶成簇而非水杉的两列羽状叶组。花粉球花与上一年发育的种子球果可同季出现在不同枝位。 | [Oregon State University：株形、短枝和球果](https://landscapeplants.oregonstate.edu/plants/cedrus-deodara)；[《中国植物志》雪松](https://www.iplant.cn/info/Cedrus%20deodara?t=z) |

扩展包的性系统与花期还参考了 [Zhou 等对五个桂花野生种群的观测](https://doi.org/10.48130/OPR-2022-0022) 和 [Flora of China 的桃属条目（桃以 *Amygdalus persica* 收录）](https://www.iplant.cn/foc/pdf/Amygdalus.pdf)。这里的花位采样和花后保留比例用于显示，不用作实测花量或授粉、产量的预测。

## Sources

[1] http://www.efloras.org/florataxon.aspx?flora_id=2&taxon_id=200005235 — Ginkgo biloba, Flora of China
[2] http://efloras.org/florataxon.aspx?flora_id=3&taxon_id=200005396 — Metasequoia glyptostroboides, Flora of China
[3] http://www.efloras.org/florataxon.aspx?flora_id=2&taxon_id=200008697 — Cinnamomum camphora, Flora of China
[4] http://www.efloras.org/florataxon.aspx?flora_id=3&taxon_id=200005760 — Salix babylonica, Flora of China
[5] http://efloras.org/florataxon.aspx?flora_id=3&taxon_id=200006161 — Betula platyphylla, Flora of China
[6] https://cdn.sciengine.com/doi/pdf/966CA3EA79F54D4E8FE5467244F6FF87 — 上海市主要造林树种的胸径-树高模型研究
[7] http://xnldxb.ns.swfu.edu.cn/article/doi/10.11929/j.issn.2095-1914.2015.01.012 — 江西省银杏古树资源及生长特性分析
[8] https://edis.ifas.ufl.edu/publication/ST576/pdf — *Salix babylonica: Weeping Willow*, UF/IFAS Extension，图 1（仅链接原出处，未转载照片）。

[9] https://plants.ces.ncsu.edu/plants/ginkgo-biloba/ — *Ginkgo biloba*，NC State Extension Plant Toolbox；整树、短枝和扇形叶。普通种，不以柱形栽培品种为成年冠形目标。

[10] https://plants.ces.ncsu.edu/plants/metasequoia-glyptostroboides/ — *Metasequoia glyptostroboides*，NC State Extension Plant Toolbox；主轴、圆锥冠和对生羽状小枝。枝下高仍采用本项目半开放生境，不套用每张照片。

[11] https://ask.ifas.ufl.edu/publication/st167 — *Cinnamomum camphora: Camphor-Tree*，UF/IFAS Extension；观察成熟树宽圆的外轮廓和负重侧枝，不按单张照片推算绝对枝长。

[12] https://landscapeplants.oregonstate.edu/plants/betula-platyphylla — *Betula platyphylla*，Oregon State University Landscape Plants；对照 habit / bark 图。只引用出处，不转载照片。

[13] https://www.virboga.de/Salix_babylonica.htm — Jörn Germer 的垂柳实地照片；用标注性别的雄花序近照、带雌花序的枝条对照着生方式与轮廓，不从这些照片推算全株花序数量。本项目不转载原图。

[14] https://plants.ces.ncsu.edu/plants/salix-babylonica/ — NC State Extension Plant Toolbox，*Salix babylonica*；对照异株花序及蒴果由绿到褐的变化。当地物候描述不直接代替本项目物种包的月份。
