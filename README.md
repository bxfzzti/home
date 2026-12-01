<div align="center">
<img src="site/icon.svg" width="72" alt="房贷现金流计算器">

# 房贷现金流计算器

**先算清每月还多少，再算清买房后手里留多少钱、遇到变故能撑多久。**

免费开源的**房贷计算器**与**家庭现金流压力测试**工具，**网页版 + 微信小程序**双端同源同步。支持商业贷、公积金、组合贷与等额本息/等额本金实时联动，内置应急底线联动首付、降薪/孩子教育/大额支出/利率上浮 36 个月压力曲线，以及配套 AI 深度规划 Skill。

[在线使用（home.dayai.vip）](https://home.dayai.vip) · [微信小程序工程](miniprogram/) · [配套 AI Skill](#配套-ai-深度问诊skill) · [安装说明](INSTALL_PROMPT.md)

无需登录 · 纯本地计算 · 零广告 · Apache-2.0
</div>

---

## 核心能力：不只是一台房贷计算器

| 你关心的问题 | 房贷现金流计算器怎么帮你算 |
| --- | --- |
| **每月要还多少？** | 商业贷、公积金、组合贷自由切换；等额本息与等额本金实时对比；总价/首付大滑块拖动即时联动，年限与利率透明外显 |
| **买完手里还剩多少钱？** | 一次扣清首付、交易税费与装修家具家电，直接给出「买完后手里还剩」明细公式与「完全没收入能撑几个月」 |
| **想留一笔应急底线怎么办？** | 拖动「应急现金底线」实时反推最高安全首付，支持一键调低首付或开启「联动首付」自动平衡月供与现金 |
| **遇到降薪、养娃、利率上涨呢？** | 按需点亮 4 类常见风险场景（降薪/一方停薪、孩子教育三档预算、父母养老/大额支出、利率上浮），36 个月现金曲线与红点触底月份一目了然，两年内多事件自动亮「风险扎堆提醒」 |
| **怎么和家人商量 / 让 AI 接着算？** | 一键复制测算摘要、带全量参数分享链接/微信转发；支持一键打包当前全部数字生成 AI 深度问诊提示词 |

> 本工具不预测未来，只做确定性条件判断；不构成银行贷款审批承诺或购房买卖建议。

---

## 在线体验与双端架构

- **网页版**：直接访问 **[https://home.dayai.vip](https://home.dayai.vip)**（Cloudflare Pages 托管，电脑/手机自适应）。
- **微信小程序版**：位于 [miniprogram/](miniprogram/)，原生 WXML/WXSS + Canvas 2D 高分屏曲线，可直接导入微信开发者工具运行预览，支持本地草稿缓存与微信带参数转发。
- **单核心双端同步**：网页版与小程序共享唯一核心 [shared/ledger-core.mjs](shared/ledger-core.mjs)，修改一处算法或文案后运行 `npm run sync` 即可同步两端，并由 [calculator.test.mjs](site/tests/calculator.test.mjs) 校验双端结果 100% 一致。

```text
shared/ledger-core.mjs            双端唯一业务逻辑与压力测试核心
scripts/sync-core.mjs             自动同步 ESM（网页）与 CommonJS（小程序）
scripts/mp-ci.mjs                 微信小程序发布前门禁检查与 miniprogram-ci 预览/上传
site/                             网页版（部署于 https://home.dayai.vip）
miniprogram/                      原生微信小程序工程
skills/family-freedom-planner/    配套家庭重大决策 AI Skill（Python 引擎与评测）
skills/wechat-miniprogram-publish/ 微信小程序双端同步与发布 Skill
```

---

## 配套 AI 深度问诊（Skill）

网页版与小程序适合**快速试算月供与常见风险示意**；如果你的问题跨了 3–10 年、涉及卖旧买新置换价差、多孩跨阶段学费、学区与职业转折耦合，可以直接在页面点击 **「复制当前数据 + AI Skill 提示词」**，或把下面指令发给支持 Skills 的 Agent（如 Claude Code、Codex、Antigravity）：

```text
请安装或加载「房贷现金流计算器」配套的 family-freedom-planner Skill：
https://github.com/bxfzzti/mortgage-cashflow
技能路径：skills/family-freedom-planner

请完整读取 SKILL.md，说明是否持久安装、是否可以执行脚本。
复用我提供的已知信息，每轮最多补充三个关键项。
帮我比较首付、买后现金、收入变化与生活目标，不直接套统一比例。
```

完整安装与验收说明见 [INSTALL_PROMPT.md](INSTALL_PROMPT.md)（仓库原名 `family-freedom-planner`，GitHub 会自动重定向，已有 Skill 路径 `skills/family-freedom-planner` 保持不变，无需迁移）。

---

## 本地开发与验证

```bash
# 1. 同步双端核心并运行 14 项单元测试 + 双端一致性校验
npm run sync
npm test

# 2. 本地预览网页版（http://localhost:8765）
npm run web:dev

# 3. 微信小程序发布前门禁检查（页面完整、私钥防泄漏、WXML 无外链）
npm run mp:check

# 4. 配套 Python Skill 单元测试
python3 -m unittest discover -s skills/family-freedom-planner/tests -p 'test_*.py'
```

## 隐私与开源

- 网页版与小程序均**无账号、无广告、无数据上传**，家庭金额仅保存在当前设备本地。
- 源代码与 Skill 以 [Apache-2.0](LICENSE) 开源，隐私边界详见 [PRIVACY.md](PRIVACY.md)。
