# pi-provider-tokenplus

Pi 扩展：[TokenPlus](https://www.tokenplus.cn/) 多模型网关 provider。API Key 登录后自动从 `GET /v1/models` 同步模型目录，对话走 OpenAI Chat Completions（`https://api.tokenplus.cn/v1`）。

## 安装

```bash
pi install npm:pi-provider-tokenplus
```

然后 `/reload`（或重启 pi），`/login tokenplus` 保存 TokenPlus 项目 API Key。

## 登录 / 登出

```bash
/login tokenplus
/logout tokenplus
pi auth login tokenplus --api-key
pi auth check --provider tokenplus
```

也支持环境变量 `TOKENPLUS_API_KEY`（`auth.json` 里已保存的 key 优先）。

## 模型目录

- 按当前 API Key 与项目策略过滤的 chat 模型列表
- 与公开模型广场元数据合并，补全思考能力、图片输入与最大输出声明
- 启动与每次 `session_start` 后台刷新；缓存到 `models-store.json`
- `/tp-models-refresh` 手动强制刷新

## 选模型

在 `/model` 中选择 `tokenplus/<平台模型标识>`，标识来自 TokenPlus 模型广场（例如 `deepseek/deepseek-v4.1-flash`）。

## 发布（维护者）

本目录含 `.npmrc`，发布目标为 **registry.npmjs.org**（与 pi.dev/packages 索引一致；勿用全局 npmmirror 注册表发布此包）。

```bash
gh auth login
cd /Users/licongsheng/CodeSpace/pi-provider-tokenplus
# 仓库：https://github.com/RebornLe/pi-provider-tokenplus
# gh repo create pi-provider-tokenplus --public --source=. --remote=origin --push
# 若已有 origin：git remote set-url origin git@github.com:RebornLe/pi-provider-tokenplus.git && git push -u origin master

npm login --registry=https://registry.npmjs.org
npm publish
```

安装：`pi install npm:pi-provider-tokenplus`

## License

MIT