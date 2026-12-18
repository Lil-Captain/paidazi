# 牌搭子 · 多人打牌记分

房主打开网页即可开桌，牌友扫码入座。每个人都能看到全桌总分，也能查到每一笔是谁给了谁、给了多少。支持手机和电脑浏览器，房主和牌友都无需注册。

[快速启动](#快速启动) · [Docker 部署](#docker-部署) · [域名与反向代理](#域名与反向代理) · [使用上限](#使用上限) · [压测结果](#压测结果) · [备份与恢复](#备份与恢复)

| 开房与加入 | 总分榜与积分明细 | 批量给分 |
| :---: | :---: | :---: |
| ![可随机生成昵称的大厅](docs/lobby.png) | ![每个人的分数和逐笔记录](docs/score.png) | ![批量给分前预览总分变化](docs/batch.png) |

## 开一桌

1. **创建房间**。用随机身份直接开房，或点头像修改昵称和头像。朋友可以扫描房间二维码、打开邀请链接，或在同一服务的大厅输入 6 位房间号。
2. **给分**。每人从 0 分开始，允许负分。给两位牌友分别记 7 分、5 分，自己就扣 12 分，全桌总分之和保持为 0。批量给分可先填统一分数，再单独调整。留空或填 0 会跳过该玩家。
3. **查账和撤销**。按玩家筛选明细，可查看时间、给分人、收分人、分数和备注。发起人能整笔撤销自己给出的分数，批量给分也会一起撤销。原记录保留。
4. **互动和结束**。点牌友头像或笑脸可送花、扔鸡蛋、点赞或干杯。互动只实时播放，不影响积分。房主通过右上角的「···」结束牌局，之后全员只读。

**回到原座位**需要同一浏览器、同一站点和原有 Cookie。昵称只用于显示。清除网站数据、退出隐私模式、切换设备或从微信切到系统浏览器，都可能失去原来的座位和房主权限。

## 快速启动

需要 Git、Node.js 22.13 或更高版本，推荐 Node.js 24。前端无需构建，SQLite 随 Node.js 提供。

```sh
git clone https://github.com/Lil-Captain/paidazi.git
cd paidazi
npm install
npm start
```

使用 pnpm 时，可将最后两行替换为 `pnpm install --frozen-lockfile` 和 `pnpm start`。仅运行服务可安装生产依赖 `npm install --omit=dev`。Windows 首次安装依赖后可双击 [启动牌搭子.cmd](启动牌搭子.cmd)。

打开 [本机大厅](http://localhost:3210/)。手机和电脑接入同一局域网后，用手机扫描房间二维码。打牌时保持电脑唤醒、服务运行。终端运行时按 `Ctrl+C` 停止服务。

### 地址和端口

| 环境变量 | 直接运行 Node.js 的默认值 | 作用 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听所有 IPv4 接口。只在本机使用时设为 `127.0.0.1` |
| `PORT` | `3210` | Node.js 监听端口 |
| `PUBLIC_ORIGIN` | 自动识别 | 牌友实际访问的完整来源，包含协议、主机及非标准端口，不含路径。用于邀请链接、二维码和请求来源检查 |

多网卡、虚拟网卡或 VPN 可能使二维码指向错误地址。把下面的示例 IP 改为手机能访问的电脑局域网地址，再启动服务。

**Windows PowerShell**

```powershell
$env:PUBLIC_ORIGIN = 'http://192.168.1.8:3210'
node server.js
```

**Linux / macOS**

```sh
PUBLIC_ORIGIN=http://192.168.1.8:3210 node server.js
```

如果手机打不开，先在手机浏览器中直接访问该地址。检查路由器的访客网络隔离和电脑防火墙。手机上的 `localhost` 指向手机自身。

## Docker 部署

安装 Docker 和 Compose，在仓库根目录执行以下命令。容器内运行一个 Node.js 进程，默认只向宿主机的 `127.0.0.1:3210` 发布端口。若已用 Node.js 占用 3210，请先停止原服务，或在启动 Compose 前修改端口。

```sh
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail 50 paidazi
```

**让同一局域网的手机加入**时，在 [compose.yaml](compose.yaml) 同级创建 `.env`，按实际网络替换地址。这里将端口绑定到电脑的局域网接口。

```dotenv
BIND_IP=192.168.1.8
PUBLISHED_PORT=3210
PUBLIC_ORIGIN=http://192.168.1.8:3210
```

保存后重新执行 `docker compose up -d --build --wait`，从 `PUBLIC_ORIGIN` 对应的地址进入大厅。直接运行 `node server.js` 时请通过终端设置环境变量，程序不会自动加载 Compose 的 `.env`。

- 容器内固定监听 3210。宿主机改端口时，同时修改 `PUBLISHED_PORT` 和邀请地址里的端口。
- 数据写入命名卷 `paidazi-data`，挂载到 `/app/data`。它和直接运行时的本地 `data/` 目录各自独立。切换运行方式前先备份。
- 更新版本可在备份后执行 `git pull --ff-only` 和 `docker compose up -d --build --wait`。停止并保留数据用 `docker compose down`。**加上 `-v` 会删除牌局数据卷。**

## 域名与反向代理

跨网络组局可使用一台有持久化磁盘的服务器。建议用独立域名的根路径，代理负责 HTTPS，Node.js 只监听本机。Compose 可采用以下配置。

```dotenv
BIND_IP=127.0.0.1
PUBLISHED_PORT=3210
PUBLIC_ORIGIN=https://score.example.com
```

将示例域名换成真实域名。在同一宿主机上已配置证书的 Nginx HTTPS `server` 块内加入以下配置，保留原始主机名，并让实时更新及时到达浏览器。

```nginx
location / {
    proxy_pass http://127.0.0.1:3210;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 90s;
}
```

使用 HTTPS 的 `PUBLIC_ORIGIN` 后，身份 Cookie 带有 `Secure` 标记，玩家应统一从 HTTPS 域名访问。部署后用两个独立浏览器分别创建和加入房间，给 1 分并确认双方实时刷新。

**部署边界**

- 当前面向熟人牌局。知道房间号的人可以加入未结束且未满员的房间。公开部署前建议在入口增加访问控制，并按需限制访问来源。
- 同步连接和频率统计保存在进程内。使用单实例，避免多个进程轮流接收同一房间的请求。静态网页托管无法独立运行此服务。
- 限流依据服务端 TCP 连接的来源地址，应用不解析 `X-Forwarded-For`。同一反向代理或 NAT 后的用户可能共用 IP 限额。若多人同时开桌，请留意下表。

## 使用上限

| 项目 | 当前规则 |
| --- | --- |
| 单个房间 | 最多 30 人，含房主。满员时拒绝新玩家，返回 HTTP 400 |
| 房间号 | 100000 至 999999，共 90 万个。结束的房间保留号码，用尽后新建返回 HTTP 503 |
| 单次给分 | 每位收分人 1 至 999,999 整分，最多同时给 29 位不同牌友，不能给自己 |
| 昵称和备注 | 昵称 1 至 12 个字符，同房间内唯一。备注最多 50 个字符 |
| 明细与历史牌局 | 界面每页 30 笔，明细接口每次最多 60 笔。无自动清理，长期容量受磁盘空间影响 |
| 每个来源 IP | 60 秒内创建房间最多 30 次、申请入房最多 100 次，分别计数 |
| 每个浏览器身份 | 房间操作 10 秒内最多 60 次，互动另限 4 秒内 5 次。超频返回 HTTP 429 |
| 服务端写入 | 等待队列最多 256 个请求，每批最多合并 32 个操作，队列满时返回 HTTP 503 |

若给分后网络中断，先核对积分明细再决定是否重新操作。请求编号可以防止同一请求重复扣分，重新打开给分窗口会产生新的请求编号。

## 压测结果

在 Windows、Node.js 24.24.0、6 核 12 线程的测试机上，通过本机 HTTP 和 SSE 模拟约 3 分钟持续负载。**281 个在线客户端是本次验证到的规模，最大并发尚未测定。**

| 指标 | 实测 |
| --- | ---: |
| 房间数 / 在线模拟客户端 | 68 / 281 |
| 给分操作 / 逐人明细 | 8,550 / 17,100 |
| 给分耗时中位数 / P95 | 56 / 162 毫秒 |
| 服务进程空闲内存 / 全程峰值 | 47.15 / 104.02 MiB |
| 持续压测平均 CPU 占整机比例 | 1.54% |
| 非预期请求失败 / 核账不符 | 0 / 0 |

独立容量测试写入 1,000 个房间和 40,000 条明细，重新打开数据库后逐人核对通过。网络、磁盘、代理和运行时长都会影响实际表现。详见 [压力测试报告](docs/压力测试报告.md) 和 [原始统计](docs/benchmark.json)。

## 备份与恢复

直接启动时，先停止服务，复制整个 `data/` 目录到项目外的安全位置。恢复时先保留现有目录，再将完整备份放回原路径并启动。**不要只复制 `paidazi.sqlite`**，刚写入的数据可能还在同目录下的 WAL 文件中。

Compose 用户可在项目根目录运行以下命令，把整个数据卷复制到仓库外的新目录。每次备份请使用不同的目录名。

```sh
docker compose stop paidazi
mkdir ../paidazi-backup-01
docker compose cp paidazi:/app/data/. ../paidazi-backup-01/
docker compose start paidazi
```

恢复时，在隔离的新部署中使用空卷，将备份内容复制到 `/app/data`，确保容器内的 `node` 用户可读写。确认房间、座位和明细后再切换访问入口。数据库能恢复账本，浏览器仍需原来的身份 Cookie 才能回到原座位。

## 开发与测试

原生 HTML、CSS 和 JavaScript 前端通过 HTTP 提交操作，通过 SSE 接收房间更新。后端使用 Node.js 内置 HTTP 服务和 SQLite。每笔给分、撤销和总分变更在同一事务中完成。

```sh
npm run dev            # 监听服务端文件变更
npm test               # 业务规则、并发、分页、持久化和房号边界
npm run test:browser   # 三个独立浏览器会话，含二维码解码
npm run test:scale     # 生成历史账本，写盘后重新核对
npm run test:load      # 突发并发写入和同步
npm run test:soak      # 额外持续约三分钟并增加房间与客户端
```

测试使用独立数据库。浏览器测试需要安装 Chrome，或将 `BROWSER_CHANNEL` 设为 `msedge` 使用 Edge。测试截图写入 `.test-results/`。

| 文件 | 用途 |
| --- | --- |
| [server.js](server.js) | HTTP API、临时身份、邀请二维码、实时推送和限流 |
| [game.js](game.js) | 房间与权限、SQLite 事务、积分账本 |
| [public/](public/) | 浏览器界面、头像和静态资源 |
| [tests/](tests/) | 自动化测试与本机压测 |

标题字体使用 Noto Sans SC 字形子集，见 [字体许可](public/OFL.txt)。二维码由 qrcode-generator 生成。首页插画见 [素材说明](docs/illustration.md)。
