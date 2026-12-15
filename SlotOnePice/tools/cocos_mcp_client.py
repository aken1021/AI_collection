"""Local Cocos MCP client used for editor-only scene authoring."""
import json
import sys
import urllib.request

ENDPOINT = "http://127.0.0.1:3000/mcp"


def rpc(method, params=None):
    payload = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method,
                          "params": params or {}}, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(ENDPOINT, data=payload,
                                    headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=45) as response:
        result = json.load(response)
    if "error" in result:
        raise RuntimeError(result["error"])
    return result["result"]


def call(name, args=None):
    response = rpc("tools/call", {"name": name, "arguments": args or {}})
    texts = [item["text"] for item in response.get("content", []) if item["type"] == "text"]
    result = json.loads(texts[0]) if texts else response
    if result.get("success") is False:
        raise RuntimeError(f"{name}: {result}")
    return result


if __name__ == "__main__":
    if sys.argv[1] == "schemas":
        names = sys.argv[2:]
        result = [tool for tool in rpc("tools/list")["tools"]
                  if not names or tool["name"] in names]
    else:
        result = call(sys.argv[1], json.loads(sys.argv[2]) if len(sys.argv) > 2 else {})
    print(json.dumps(result, ensure_ascii=True, indent=2))
