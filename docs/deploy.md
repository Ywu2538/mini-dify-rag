# Mini-Dify 部署与回滚运维手册

## 1. 环境变量清单
复制 `.env.example` 为 `.env`（严禁将真实密钥提交进 Git）：
- `PORT=3000`
- `DATABASE_URL=postgres://postgres:<secret>@db:5432/minidify`
- `MOCK_LLM=false`（生产接真实模型）或 `true`（离线演练）
- `LLM_API_KEY=<secret>`

## 2. 一键启动与烟雾检查
```bash
docker compose up -d
docker build -t mini-dify-rag:v1.0.0 .
docker run -d --name mini-dify-app -p 3000:3000 --env-file .env mini-dify-rag:v1.0.0
curl -fsS http://127.0.0.1:3000/api/health
```
期望返回 HTTP `200` 且 `{"ok":true,"vectorReady":true}`。

## 3. 一分钟快速回滚
如新版本 `/api/health` 探测失败或指标退化，立即切回上一个已验证镜像 Tag：
```bash
docker stop mini-dify-app && docker rm mini-dify-app
docker run -d --name mini-dify-app -p 3000:3000 --env-file .env mini-dify-rag:v0.9.0
curl -fsS http://127.0.0.1:3000/api/health
```
