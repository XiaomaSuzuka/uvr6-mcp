# 本地 UVR 6 MCP

Codex 使用 Node 26 通过 stdio 启动 server.mjs。默认程序目录为 H:\Ultimate Vocal Remover 6，可用 UVR_HOME 覆盖。需有 UVR 用户数据读写权限。首次注册后新开 Codex 会话，必要时重启客户端。

1. uvr_info 获取本机显示名、GUI 当前参数与预设。devices=true 可检测计算设备。
2. uvr_catalog 用 query 搜索 UVR 下载中心本地缓存。按 ID 复查来源、大小、散列后，用 uvr_install 的 id 安装可信模型。覆盖 MDX-Net、VR Arc、Demucs v3/v4。仅在目录提供 SHA-256 时比对，hashMatched=false 表示没有参考值。已存在的文件不会覆盖。安装后用 uvr_info 核对模型识别状态。缓存由 UVR 更新。
3. uvr_separate 接收 inputs 绝对路径数组，output 为可选父目录。默认写入音频旁 UVR-exports 的独立子目录。根目录为最终结果，Ensembled_Outputs 为单模型结果。preview=true 只生成参数。使用 CLI 默认设置和本次覆盖，不更改 GUI。
4. uvr_status 用 id 轮询。每个服务进程同时执行一个任务，重启后任务记录清空。日志末尾为最近进度。

| preset | 方法 |
|---|---|
| vocals | Kim 与 Viperx 双模型频谱平均 |
| backing | 加入 Inst HQ 5，三模型频谱中值 |
| four | htdemucs_ft 和 htdemucs_6s 波形平均，权重 2 比 1 |
| six | htdemucs_6s 单模型，含钢琴、吉他 |

自定义示例，weights 顺序与 models 一致。权重只适用于 Average 或 Average Spec。可用同一小段进行试听比较，再处理全曲。

```json
{"inputs":["I:/audio/example.wav"],"models":["MDX-Net: MB-Roformer-Kim","MDX-Net: BS-Roformer-Viperx-1297"],"pair":"Vocals/Instrumental","algorithm":"Average Spec/Average Spec","weights":[2,1],"settings":{"overlap_mdx23":"8"}}
```

在此目录执行 node test.mjs vocals backing four six 可用 noise.wav 验证 MCP 和四种预设。测试会实际运行推理并生成文件。移除注册可运行 codex mcp remove uvr6。

## 安装与测试

在 Windows 安装 Node.js 26 和 UVR 6.0.3 后，打开 UVR 下载中心更新模型目录。在项目目录运行以下 PowerShell 命令，按实际安装位置调整 UVR_HOME。

```powershell
codex mcp add uvr6 --env "UVR_HOME=H:\Ultimate Vocal Remover 6" -- node "$PWD\server.mjs"
```

测试需要已安装上述预设模型。测试音频不随仓库分发，可在项目目录用 FFmpeg 生成。

```powershell
ffmpeg -f lavfi -i "anoisesrc=d=3:r=44100:a=0.04" -ac 2 noise.wav
node test.mjs vocals backing four six
```
