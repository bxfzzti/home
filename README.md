# 买房小账本（Home Ledger · `family-freedom-planner`）

**买房小账本**是一个免费开源、纯本地计算、零登录无后端的家庭买房算账工具——帮你在签合同前把「真实月供实掏、买后现金安全感、卖旧买新置换回款、36 个月人生节点现金流、提前还款省息对比、多套房源横向 PK」一次算明白。

- **在线使用（主站）**：[https://home.dayai.vip](https://home.dayai.vip)
- **GitHub Pages 镜像**：[https://bxfzzti.github.io/family-freedom-planner/](https://bxfzzti.github.io/family-freedom-planner/)
- **开源协议**：[Apache License 2.0](./LICENSE)

---

## v2.0 核心能力

1. **公积金双视角（月冲 + 提取时间差）**
   - 区分「银行合同月供」与扣除双边月缴存后的「实际工资卡月均实掏」。
   - 区分「交割瞬间手头现金」与「购房后待提取公积金到账后现金」。
2. **卖旧买新置换压测**
   - 录入旧房挂牌估价、未还清贷款、交易杂费与预期降价幅度，一键自动给出 `0% / -5% / -10%` 三档降价压力测算。
3. **36 个月人生节点现金流推演**
   - 支持叠加阶段性人生波动（生育育儿、休假、换工作窗口期等），交互式 SVG 图表支持鼠标/手指逐月探查「收入正常 / 降薪 / 0 收入」三条现金曲线及安全底线。
4. **提前还款模拟器**
   - 在指定月份对比「**缩短年限**」与「**减少月供**」的省息总额、月供/期数变化，并自动校验还款后是否跌破家庭现金底线。
5. **反推看房最高预算 + 税费速算**
   - 根据手头可用现金、装修预留、安全底线和可承受每月实掏上限，二分反推最高可负担总价与卡点分析（首付/现金受限、月供受限、公积金封顶），并生成保守/稳妥/上限三档参考，一键带入细算。
6. **多套候选房 PK 看板 & 一键分享导出**
   - 本地保存最多 3 套方案横向对比，内置 3 套常见情境一键体验。
   - 支持导出 `1080×1350` PNG 家庭讨论卡片、生成参数化分享链接、导出 `.txt` 对账单，以及一键复制带完整测算数据的 **AI 深度分析提示词**。

---

## 仓库结构与双端同源架构

```text
family-freedom-planner/
├── shared/
│   └── ledger-core.mjs              # 唯一算账与校验真源（ESM）
├── scripts/
│   ├── sync-core.mjs                # 同步到 site/ 与 miniprogram/（生成 CommonJS 兼容版本）
│   └── mp-ci.mjs                    # 微信小程序 CI 上传/预览辅助脚本
├── site/                            # 网页端（纯原生 HTML/CSS/ESM，零构建依赖，托管于 home.dayai.vip）
│   ├── index.html
│   ├── styles.css
│   ├── app.mjs
│   ├── calculator.mjs
│   ├── ledger-core.mjs
│   ├── card-export.mjs              # 纯前端 Canvas 2D PNG 讨论卡片生成
│   ├── _headers                     # Cloudflare Pages 安全响应头
│   └── tests/
│       ├── calculator.test.mjs
│       └── v2.test.mjs
├── miniprogram/                     # 微信小程序端（同源核心 + 原生 WXML/WXSS/Canvas 2D）
└── skills/                          # 配套 Agent Skills（如买房算账顾问 Skill）
```

> **设计原则**：我们只给**条件测算与风险边界**，绝不替家庭武断拍板“能不能买”，也不强行套用生硬的统一收入比。

---

## 本地开发与验证

```bash
# 1. 从 shared/ledger-core.mjs 同步到网页端与小程序端
npm run sync

# 2. 运行同步校验 + 全部单元测试（含 Web 与 MiniProgram 一致性校验）
npm test

# 3. 启动本地网页预览
npm run web:dev
```
