import json
from typing import Optional

from fastapi import APIRouter, Depends, Request

from app.api.risks import _enrich_risk
from app.assistant import build_summary
from app.core.dependencies import get_current_user
from app.core.supabase import get_db

router = APIRouter(prefix="/mcp", tags=["mcp"])

SERVER_INFO = {"name": "gpp", "version": "1.0.0"}
PROTOCOL_VERSION = "2024-11-05"

TOOLS = [
    {
        "name": "get_summary",
        "description": (
            "Return a deterministic improvement summary for an owned evaluation, "
            "including metrics, highlights and priorities."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "evaluation_id": {
                    "type": "string",
                    "description": "Owned evaluation id; defaults to the latest by date.",
                }
            },
            "required": [],
        },
    },
    {
        "name": "list_nonconformities",
        "description": (
            "List owned nonconformities ordered by creation date (newest first), "
            "optionally filtered by status."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "description": "Case-insensitive exact status filter.",
                }
            },
            "required": [],
        },
    },
    {
        "name": "list_risks",
        "description": (
            "List owned risks ordered by creation date (newest first) with computed "
            "inherent and residual scores and levels."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "description": "Case-insensitive exact status filter.",
                },
                "type": {
                    "type": "string",
                    "description": "Case-insensitive exact risk type filter.",
                },
            },
            "required": [],
        },
    },
    {
        "name": "list_action_plans",
        "description": (
            "List owned action plans, optionally filtered by status or evaluation id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "description": "Case-insensitive exact status filter.",
                },
                "evaluation_id": {
                    "type": "string",
                    "description": "Exact evaluation id filter.",
                },
            },
            "required": [],
        },
    },
]

TOOL_ARGUMENTS = {
    "get_summary": ("evaluation_id",),
    "list_nonconformities": ("status",),
    "list_risks": ("status", "type"),
    "list_action_plans": ("status", "evaluation_id"),
}


def _rpc_error(req_id, code: int, message: str) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": req_id,
        "error": {"code": code, "message": message},
    }


def _rpc_result(req_id, result) -> dict:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _tool_content(text: str, is_error: bool) -> dict:
    return {
        "content": [{"type": "text", "text": text}],
        "isError": is_error,
    }


def _tool_success(result) -> dict:
    return _tool_content(json.dumps(result, ensure_ascii=False), False)


def _tool_domain_error(message: str) -> dict:
    return _tool_content(message, True)


def _owned_rows(supabase, table: str, owner_id: str):
    try:
        response = (
            supabase.table(table)
            .select("*")
            .eq("owner_id", owner_id)
            .execute()
        )
        return response.data or []
    except Exception:
        return []


def _find_owned_evaluation(
    supabase, owner_id: str, evaluation_id: Optional[str]
):
    if evaluation_id:
        response = (
            supabase.table("evaluations")
            .select("*")
            .eq("id", evaluation_id)
            .eq("owner_id", owner_id)
            .execute()
        )
        return response.data[0] if response.data else None
    response = (
        supabase.table("evaluations")
        .select("*")
        .eq("owner_id", owner_id)
        .order("fecha", desc=True)
        .execute()
    )
    return response.data[0] if response.data else None


def _status_matches(row: dict, value: str) -> bool:
    return str(row.get("status") or "").strip().lower() == value.strip().lower()


def _tool_get_summary(supabase, owner_id: str, arguments: dict) -> dict:
    evaluation = _find_owned_evaluation(
        supabase, owner_id, arguments.get("evaluation_id")
    )
    if evaluation is None:
        return _tool_domain_error("Evaluation not found")
    summary = build_summary(
        evaluation,
        risks=_owned_rows(supabase, "risks", owner_id),
        nonconformities=_owned_rows(supabase, "nonconformities", owner_id),
        action_plans=_owned_rows(supabase, "action_plans", owner_id),
        documents=_owned_rows(supabase, "documents", owner_id),
    )
    return _tool_success(summary)


def _tool_list_nonconformities(supabase, owner_id: str, arguments: dict) -> dict:
    response = (
        supabase.table("nonconformities")
        .select("*")
        .eq("owner_id", owner_id)
        .order("created_at", desc=True)
        .execute()
    )
    rows = response.data or []
    status = arguments.get("status")
    if status is not None:
        rows = [row for row in rows if _status_matches(row, status)]
    return _tool_success(rows)


def _tool_list_risks(supabase, owner_id: str, arguments: dict) -> dict:
    response = (
        supabase.table("risks")
        .select("*")
        .eq("owner_id", owner_id)
        .order("created_at", desc=True)
        .execute()
    )
    rows = response.data or []
    status = arguments.get("status")
    if status is not None:
        rows = [row for row in rows if _status_matches(row, status)]
    risk_type = arguments.get("type")
    if risk_type is not None:
        normalized = risk_type.strip().lower()
        rows = [
            row
            for row in rows
            if str(row.get("type") or "").strip().lower() == normalized
        ]
    return _tool_success([_enrich_risk(row) for row in rows])


def _tool_list_action_plans(supabase, owner_id: str, arguments: dict) -> dict:
    response = (
        supabase.table("action_plans")
        .select("*")
        .eq("owner_id", owner_id)
        .execute()
    )
    rows = response.data or []
    status = arguments.get("status")
    if status is not None:
        rows = [row for row in rows if _status_matches(row, status)]
    evaluation_id = arguments.get("evaluation_id")
    if evaluation_id is not None:
        rows = [row for row in rows if row.get("evaluation_id") == evaluation_id]
    return _tool_success(rows)


TOOL_HANDLERS = {
    "get_summary": _tool_get_summary,
    "list_nonconformities": _tool_list_nonconformities,
    "list_risks": _tool_list_risks,
    "list_action_plans": _tool_list_action_plans,
}


def _validate_arguments(tool_name: str, arguments: dict):
    for key in TOOL_ARGUMENTS[tool_name]:
        if key in arguments and not isinstance(arguments[key], str):
            return None
    return arguments


@router.post("")
async def mcp_endpoint(request: Request, user: dict = Depends(get_current_user)):
    """JSON-RPC 2.0 MCP endpoint over HTTP (read-only tools)."""
    try:
        body = await request.json()
    except Exception:
        return _rpc_error(None, -32600, "Invalid Request")

    if not isinstance(body, dict):
        return _rpc_error(None, -32600, "Invalid Request")
    if body.get("jsonrpc") != "2.0":
        return _rpc_error(None, -32600, "Invalid Request")
    method = body.get("method")
    if not isinstance(method, str):
        return _rpc_error(None, -32600, "Invalid Request")

    req_id = body.get("id")

    if method == "initialize":
        return _rpc_result(
            req_id,
            {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": dict(SERVER_INFO),
            },
        )
    if method in ("notifications/initialized", "ping"):
        return _rpc_result(req_id, {})
    if method == "tools/list":
        return _rpc_result(req_id, {"tools": TOOLS})
    if method != "tools/call":
        return _rpc_error(req_id, -32601, "Method not found")

    params = body.get("params")
    if not isinstance(params, dict):
        return _rpc_error(req_id, -32602, "Invalid arguments")
    tool_name = params.get("name")
    if not isinstance(tool_name, str):
        return _rpc_error(req_id, -32602, "Invalid arguments")
    arguments = params.get("arguments", {})
    if not isinstance(arguments, dict):
        return _rpc_error(req_id, -32602, "Invalid arguments")
    if tool_name not in TOOL_HANDLERS:
        return _rpc_error(req_id, -32602, f"Unknown tool: {tool_name}")
    if _validate_arguments(tool_name, arguments) is None:
        return _rpc_error(req_id, -32602, "Invalid arguments")

    supabase = get_db()
    result = TOOL_HANDLERS[tool_name](supabase, user["id"], arguments)
    return _rpc_result(req_id, result)
