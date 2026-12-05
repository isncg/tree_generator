# tree_generator

植物 3D 随机生成器（MVP 可运行；设计文档与代码并行迭代）。

生成器对外是一个确定性函数：

```ts
generate(species, seed, age) -> TreeModel
```

- `species`：物种类型，决定形态规则、器官尺寸和整体构型。
- `seed`：个体种子，决定同一物种内的个体差异。
- `age`：年龄（年），决定发育阶段、尺寸和树冠形态。

v1 目标物种：银杏、水杉、樟、垂柳、白桦。视觉风格是**低多边形（low-poly）**：平面着色、色块化、轮廓清晰，不追求照片写实。支持**四季**（花/叶/果/秋色）和**花/果器官**；只做浏览器端，不做独立根系。测试方式是用 WebGL 渲染，并与网络收集的真实照片做轮廓、冠幅比例、分枝角度、叶密度、花/果等特征对比；轮廓 IoU 只作诊断参考，不设硬门槛。

## 文档

- [开发文档](docs/DEVELOPMENT.md)：目标、架构、API 契约、生成算法、低多边形渲染规范、测试与评估、里程碑、风险。
- [植物学调研](docs/botany-research.md)：5 个物种的形态数据、构型特征、生成参数映射、调研缺口。
- [银杏/水杉枝高与冬季照片分析](docs/branch-height-analysis.md)：照片中的枝下高、层距、枝角，以及当前模型样本的测量值。
- [物种包 schema](schema/species.schema.json)：物种 JSON 的字段定义与校验规则。
- [示例物种包](species/ginkgo-biloba.json)：银杏 v0.3（短枝扇叶；参数待 M0 实测标定）。

## 当前状态

- [x] 开发文档 v0.1（低多边形、60k/15k 面数、网络照片、IoU 参考、内部评估）
- [x] 5 物种调研 v0.1（Flora of China 数据 + 工程初值）
- [x] 物种包 schema v1.0，5 个物种包通过 AJV + 语义校验
- [x] 确定性生长引擎（`src/core/growth.ts`）、低多边形几何（`src/render/geometry.ts`）、浏览器查看器（`src/main.ts`）
- [x] 四季 / 花 / 果 / 球果 / 柔荑器官；银杏/水杉/樟/垂柳/白桦可切换
- [x] 五种独立可辨的枝冠构型；回归测试覆盖多角度冠幅、活枝历史、胸径、叶组着生、四季和裸枝几何
- [x] 默认种子 80 年夏季，五种树的实际网格均低于 60k 三角面（含当季器官；详见开发文档 §11.5）
- [ ] 15k 远景 LOD、glTF 导出、照片 manifest 与自动照片评估
- [ ] M0 实测数据补齐、M4/M5 评估与内部交付

## 快速开始

```bash
npm install
npm run validate   # 物种包校验
npm test           # 单元测试
npm run build      # 生产构建
npm run dev        # 打开 http://127.0.0.1:5173
```

查看器左侧可选择物种、种子、年龄和季节，也可关闭叶片查看枝干。[五种树的夏季总览](docs/shots/contact.png)使用种子 `20261204`，树龄 80 年。

- **垂柳**：[夏季](docs/shots/salix-babylonica-summer.png)可见下垂的叶幕；[同株冬季](docs/shots/salix-babylonica-winter.png)可见低位分叉和细长垂梢。
- **银杏、水杉、樟、白桦**：[裸枝、侧面、秋冬与幼树](docs/shots/species-season-views.jpg)。冬季樟树保叶，其余三种落叶。

参考照片的出处见[植物学调研](docs/botany-research.md#sources)。

实现边界与已知问题见 `docs/DEVELOPMENT.md` 的「11.5 实现状态」。

## 校验示例包

```bash
npx --yes ajv-cli@5 validate \
  -s schema/species.schema.json \
  -d species/ginkgo-biloba.json \
  --spec=draft2020
```

## 关键设计决策

1. TypeScript + three.js/WebGL2；只做浏览器端，低多边形 flat shading。
2. 按年推进的芽-枝模拟，年龄是模拟时间，不是递归层数。
3. 物种特征放在版本化 JSON 包中，新增物种不改核心代码。
4. 随机数按 `(seed, 枝路径, 年份, 用途)` 派生，保证跨年龄历史一致。
5. 四季 + 花/果物候；花/果是低多边形器官，按物种月份显示。
6. 评估用特征清单/盲评/冠幅比作门槛，IoU 等轮廓指标只作诊断参考。

## 非目标（v1）

独立根系（只做基部膨大/板根）、风/雨/雪物理、森林竞争、照片级真实感、移动端优化。v1 是低多边形 + 四季花/果。
