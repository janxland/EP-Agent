#!/bin/bash
set -e

# ================================================
# MiniMax 前后端一键启动脚本
# ================================================

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}  MiniMax 前后端一键启动工具${NC}"
echo -e "${BLUE}========================================${NC}"

# 检查 Python
check_python() {
    if command -v python3 &> /dev/null; then
        PYTHON_CMD="python3"
    elif command -v python &> /dev/null; then
        PYTHON_CMD="python"
    else
        echo -e "${RED}❌ 未找到 Python${NC}"
        exit 1
    fi
    echo -e "${GREEN}✓ Python 已找到${NC}"
}

# 检查 .env
check_env() {
    if [ ! -f "$SCRIPT_DIR/backend/.env" ]; then
        if [ -f "$SCRIPT_DIR/backend/.env.example" ]; then
            cp "$SCRIPT_DIR/backend/.env.example" "$SCRIPT_DIR/backend/.env"
        fi
        echo -e "${YELLOW}⚠ 请编辑 backend/.env 填入 API Key${NC}"
    fi
}

# 启动后端
start_backend() {
    cd "$SCRIPT_DIR/backend"
    if [ ! -d ".venv" ]; then
        echo -e "${YELLOW}创建虚拟环境...${NC}"
        $PYTHON_CMD -m venv .venv
    fi
    source .venv/bin/activate
    pip install -r requirements.txt -q 2>/dev/null || true
    echo -e "${GREEN}🚀 启动后端 http://localhost:8000${NC}"
    uvicorn main:app --reload --host 0.0.0.0 --port 8000 &
}

# 启动前端
start_frontend() {
    cd "$SCRIPT_DIR/frontend"
    if ! command -v pnpm &> /dev/null; then
        echo -e "${YELLOW}⚠ 未安装 pnpm，使用 npm${NC}"
        if ! command -v npm &> /dev/null; then
            echo -e "${RED}❌ 未找到 npm${NC}"
            return 1
        fi
        npm install 2>/dev/null || true
        echo -e "${GREEN}🚀 启动前端 http://localhost:3000${NC}"
        npm run dev &
    else
        pnpm install 2>/dev/null || true
        echo -e "${GREEN}🚀 启动前端 http://localhost:3000${NC}"
        pnpm dev &
    fi
}

case "${1:-all}" in
    install)
        check_python
        check_env
        cd "$SCRIPT_DIR/backend"
        [ ! -d ".venv" ] && $PYTHON_CMD -m venv .venv
        source .venv/bin/activate
        pip install -r requirements.txt -q
        cd "$SCRIPT_DIR/frontend"
        pnpm install || npm install
        echo -e "${GREEN}✅ 安装完成${NC}"
        ;;
    backend)
        check_python
        check_env
        start_backend
        wait
        ;;
    frontend)
        start_frontend
        wait
        ;;
    all|*)
        check_python
        check_env
        start_backend
        sleep 2
        start_frontend
        echo ""
        echo -e "${GREEN}========================================${NC}"
        echo -e "${GREEN}  服务已启动！${NC}"
        echo -e "${GREEN}========================================${NC}"
        echo -e "后端: http://localhost:8000"
        echo -e "前端: http://localhost:3000"
        echo -e "测试: http://localhost:8000/test/music.html"
        echo ""
        echo -e "按 ${RED}Ctrl+C${NC} 停止"
        trap "pkill -f uvicorn; pkill -f 'next dev'; exit" INT TERM
        wait
        ;;
esac
