# Cloud2Local 1.0.0 发布包

本目录存放 Windows 构建产物（体积较大，超过 GitHub 单文件 100MB 限制，**不入库**；请到 GitHub Release 下载）。

## 文件说明

| 文件 | 说明 |
|------|------|
| `Cloud2Local Setup 1.0.0.exe` | NSIS 安装包（推荐） |
| `Cloud2Local 1.0.0.exe` | 便携版（解压即用形态的单文件启动器） |
| `Cloud2Local-1.0.0-win.zip` | x64 解压版 |
| `Cloud2Local-1.0.0-ia32-win.zip` | ia32 解压版 |

## 本地重新打包

```bash
npm install
npm run build:electron:win
```

产物输出到 `release/<version>/`。
