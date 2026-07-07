# GPT-SoVITS Docker 对接文档

本文档用于从宿主机 Python 工具直接对接当前 GPT-SoVITS Docker 服务，重点覆盖：

- 宿主机目录和容器目录映射
- 6 秒左右参考音频的放置位置
- 合成输出文件的落盘位置
- 可调用的 API
- 一份可直接使用的 Python 示例

## 1. 当前 Docker 目录映射

`docker-compose.yml` 中当前使用的是：

```yaml
volumes:
  - ./data:/workspace
```

这意味着：

- 宿主机目录：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data`
- 容器内目录：`/workspace`

因此 GPT-SoVITS 项目根目录在容器里是：

- 容器内：`/workspace/GPT-SoVITS`

对应到宿主机是：

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS`

## 2. 建议的文件放置规范

为了和当前服务保持一致，建议所有临时对接资产都放在：

- 宿主机目录：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets`

对应容器路径：

- 容器内目录：`/workspace/GPT-SoVITS/test_assets`

### 2.1 6 秒参考音频

建议放到：

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav`
- 容器：`/workspace/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav`

要求：

- `wav`
- 单声道优先
- 采样率 `48000` 或 `32000`
- 时长约 `5-10s`

### 2.2 输出音频

建议输出到：

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida/out_xxx.wav`
- 容器：`/workspace/GPT-SoVITS/test_assets/nahida/out_xxx.wav`

注意：

- API 请求里的 `ref_audio_path` 必须传容器路径，不是宿主机路径
- 你的 Python 程序如果运行在宿主机，保存输出时可以直接写宿主机路径

## 3. 当前服务地址

### 3.1 安装器状态页

- `http://localhost:3333`

状态检查：

- `GET http://localhost:3333/status?dir=/workspace/GPT-SoVITS`

作用：

- 查看 GPT-SoVITS 是否已安装
- 查看 WebUI 是否在线

### 3.2 WebUI

- `http://localhost:9874`

作用：

- 浏览器手动操作
- 训练和推理界面

### 3.3 TTS API

- `http://localhost:9880`

接口文档：

- `GET http://localhost:9880/docs`

实际合成接口：

- `POST http://localhost:9880/tts`

## 4. 6 秒参考音频直接合成时的最小调用方式

### 4.1 请求体字段

最常用字段如下：

```json
{
  "text": "让我们把这一段五十字左右的中文合成测试文本写得自然一点，用来记录一次完整链路的推理耗时和输出结果。",
  "text_lang": "zh",
  "ref_audio_path": "/workspace/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav",
  "prompt_text": "不必在意我的名字。或许未来某一天，我们会在别处相见。",
  "prompt_lang": "zh",
  "text_split_method": "cut5",
  "batch_size": 1,
  "media_type": "wav",
  "streaming_mode": false
}
```

### 4.2 字段说明

- `text`：要合成的目标文本
- `text_lang`：目标文本语言，中文用 `zh`
- `ref_audio_path`：参考音频的容器内路径
- `prompt_text`：参考音频对应文本
- `prompt_lang`：参考文本语言，中文用 `zh`
- `text_split_method`：推荐 `cut5`
- `batch_size`：CPU 下建议 `1`
- `media_type`：建议 `wav`
- `streaming_mode`：建议 `false`

## 5. Python 对接示例

下面这个脚本适合在宿主机直接运行。

```python
import time
from pathlib import Path

import requests

API_URL = "http://localhost:9880/tts"

host_base = Path("/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida")
out_file = host_base / "out_python_demo.wav"

payload = {
    "text": "让我们把这一段五十字左右的中文合成测试文本写得自然一点，用来记录一次完整链路的推理耗时和输出结果。",
    "text_lang": "zh",
    "ref_audio_path": "/workspace/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav",
    "prompt_text": "不必在意我的名字。或许未来某一天，我们会在别处相见。",
    "prompt_lang": "zh",
    "text_split_method": "cut5",
    "batch_size": 1,
    "media_type": "wav",
    "streaming_mode": False,
}

start = time.time()
resp = requests.post(API_URL, json=payload, timeout=600)
elapsed = time.time() - start

resp.raise_for_status()
out_file.write_bytes(resp.content)

print("status:", resp.status_code)
print("elapsed_seconds:", round(elapsed, 3))
print("output:", out_file)
print("bytes:", out_file.stat().st_size)
```

## 6. 建议你的工具如何组织

如果你要做一个稳定的 Python 对接工具，推荐固定三类路径：

- 输入参考音频目录
  - 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/<speaker>/`
- 输出目录
  - 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/<speaker>/`
- API 容器路径前缀
  - `/workspace/GPT-SoVITS/test_assets/<speaker>/`

最重要的规则只有一条：

- 本地读写文件时用宿主机路径
- 调 API 时 `ref_audio_path` 用容器路径

## 7. 当前你这套环境的直接可用路径

### 纳西妲 6 秒参考音频

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav`
- 容器：`/workspace/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav`

### 直接合成输出样例

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida/out_nahida_direct_49chars_retime.wav`

### 5 分钟训练清单样例

- 宿主机：`/Users/Admin1/Desktop/project/janxland/EP-Agent/sovits-installer/data/GPT-SoVITS/test_assets/nahida_train5m_retime/nahida_5min_container.list`

## 8. 快速排错

### 8.1 API 不通

先检查：

- `http://localhost:3333/status?dir=/workspace/GPT-SoVITS`
- `http://localhost:9880/docs`

### 8.2 返回 400 或合成失败

优先检查：

- `ref_audio_path` 是否是容器路径
- `prompt_text` 是否和参考音频匹配
- `text_lang` / `prompt_lang` 是否为 `zh`

### 8.3 本地文件明明存在，但 API 找不到

这是最常见的问题，原因通常是：

- 你传给 API 的是宿主机路径
- 正确做法应该是传容器路径，例如：
  - `/workspace/GPT-SoVITS/test_assets/nahida/ref_nahida_6s.wav`
