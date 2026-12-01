---
name: wechat-miniprogram-publish
description: 买房小账本双端同步开发与微信小程序发布（ICP备案、个人主体合规自检、miniprogram-ci 预览与上传提审）指引。当用户需要同步网页版与小程序、生成预览二维码、上传代码或准备小程序审核上线时使用。
---

# 微信小程序双端同步与发布 Skill

本 Skill 用于维护 `family-freedom-planner`（买房小账本）的**网页版 + 微信小程序双端同步架构**，并安全完成小程序预览、上传、备案与提审发布。

## 1. 双端同步开发规范（Single Source of Truth）

- **唯一业务逻辑真源**：`shared/ledger-core.mjs`
  - 包含默认参数、字段定义、数值校验、等额本息/等额本金算法、36 个月现金流推演、±10 万首付对比、视图模型 `buildViewModel`、测算摘要 `buildSummaryText`、分享参数序列化 `encodeShareQuery` / `decodeShareQuery`。
- **禁止直接手改生成文件**：
  - `site/ledger-core.mjs`（网页版 ESM）
  - `miniprogram/utils/ledger-core.js`（小程序 CommonJS）
- **变更任意计算/文案/方案规则后的标准步骤**：
  1. 修改 `shared/ledger-core.mjs`（如涉及新 UI 展示项，同步调整 `site/app.mjs` 与 `miniprogram/pages/index/`）。
  2. 执行同步：`npm run sync`（或 `node scripts/sync-core.mjs`）。
  3. 执行双端一致性与单测：`npm test`。

## 2. 上线前硬性合规清单（个人主体 · 记账/计算工具）

1. **账号与主体**：
   - 在 [微信公众平台](https://mp.weixin.qq.com/) 注册个人主体小程序（免 300 元微信认证费，不接微信支付）。
2. **服务类目**：
   - 推荐：`工具` → `记账`（或 `工具` → `计算类`），个人主体无需额外前置审批资质。
3. **ICP 备案（强制前置）**：
   - 在公众平台 `设置 → 小程序备案` 提交个人身份证信息、人脸核身与业务备注（如“个人日常买房房贷与现金流测算工具，纯本地计算，不涉及在线交易与信息发布”）。
   - 收到工信部核验短信后须在规定时间内完成短信核验；管局审核通常需 5–20 个工作日，**建议与开发同步进行**。
4. **隐私保护指引**：
   - 本小程序无需登录、不采集手机号/定位/相册等用户隐私，在后台 `设置 → 服务内容声明 → 用户隐私保护指引` 中按不收集声明即可。
5. **代码与内容安全红线**：
   - 小程序内**不得出现外部网页链接**（如 GitHub URL）或向外部 AI 平台导流的文案。
   - 不得出现“推荐买房”“承诺利率”“投资收益保证”等金融建议表述，须保留免责声明。
   - 上传私钥 `private.<AppID>.key` 和 `.env` **严禁提交到 Git**。

## 3. 使用 `miniprogram-ci` 预览与上传

### 前置配置（仅首次）
1. 登录微信公众平台 → `开发管理 → 开发设置 → 小程序代码上传`：
   - 下载代码上传私钥保存为 `private.<AppID>.key`（放项目根目录，已被 `.gitignore` 忽略）。
   - 将当前开发机/CI 出口公网 IP 加入**IP 白名单**。
2. 复制 `.env.example` 为 `.env`，填入真实 `WECHAT_APPID` 和 `WECHAT_PRIVATE_KEY_PATH`。
3. 安装 CI 工具：`npm install -D miniprogram-ci`

### 常用命令
- **发布前全套自检**（同步检查 + 双端单测 + 页面完整性 + 私钥防泄漏 + 外链扫描）：
  ```bash
  npm run mp:check
  ```
- **生成真机体验预览二维码**（输出 `.mp-preview-qrcode.jpg`）：
  ```bash
  npm run mp:preview
  ```
- **上传代码到微信公众平台开发版本**：
  ```bash
  npm run mp:upload
  ```

## 4. 提审与发布
1. `npm run mp:upload` 成功后，登录微信公众平台 → `管理 → 版本管理`。
2. 先将刚上传的开发版本**选为体验版**，用真机扫码核验：
   - 数字键盘输入小数（`3.1`、`2.5`）正常；
   - 组合贷 / 商贷 / 公积金贷切换与等额本息 / 等额本金切换正常；
   - 36 个月 Canvas 折线图在高分屏下清晰、切换参数实时重绘；
   - “复制测算摘要”与“转发给家人”（点开卡片能还原同一组数字）正常。
3. 确认 ICP 备案已完成，点击**提交审核** → 审核通过后点击**发布**。
