"""Execution-validated multi-language mistake dataset generator (JS, C, C++, Java).

Security Invariant:
- NEVER executes JavaScript, C, C++, or Java student/mutation code on the host machine.
- Executes EVERY reference solution and EVERY mutation strictly inside isolated
  local Docker Judge0 CE (`JUDGE0_BASE_URL`, default `http://127.0.0.1:2359`,
  authenticated with `X-Auth-Token`).

Produces 4 strictly separated datasets:
- ml/datasets/javascript_errors_v1.csv
- ml/datasets/c_errors_v1.csv
- ml/datasets/cpp_errors_v1.csv
- ml/datasets/java_errors_v1.csv
"""

from __future__ import annotations

import asyncio
import base64
import json
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx
import pandas as pd

from ml.preprocessing.features import ERROR_TAXONOMY

REPO_ROOT = Path(__file__).resolve().parents[2]
JUDGE0_LANGUAGE_IDS: dict[str, int] = {
    "javascript": 63,
    "c": 50,
    "cpp": 54,
    "java": 62,
}


@dataclass(frozen=True)
class MultiLangFamily:
    family_id: str
    language_slug: str
    topic: str
    reference_code: str
    tests: tuple[tuple[str, str], ...]
    mutations: tuple[tuple[str, str, str], ...]  # (mutation_name, label, buggy_code)


def _read_backend_env() -> dict[str, str]:
    env_path = REPO_ROOT / "backend" / ".env"
    vals: dict[str, str] = {}
    if env_path.exists():
        for raw in env_path.read_text(encoding="utf-8").splitlines():
            s = raw.strip()
            if not s or s.startswith("#") or "=" not in s:
                continue
            k, v = s.split("=", 1)
            vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def _b64(text: str) -> str:
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def _unb64(val: str | None) -> str:
    if not val:
        return ""
    return (
        base64.b64decode(val.encode("ascii")).decode("utf-8", errors="replace").strip()
    )


_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_PUBLIC_JUDGE0_HOSTS = frozenset({"ce.judge0.com"})
# Documented Judge0 CE program runtime error status IDs (7..12):
# 7=SIGSEGV, 8=SIGXFSZ, 9=SIGFPE, 10=SIGABRT, 11=NZEC, 12=Other
_JUDGE0_RUNTIME_ERROR_IDS = frozenset({7, 8, 9, 10, 11, 12})


def resolve_judge0_connection(
    base_url: str, auth_token: str = ""
) -> tuple[str, dict[str, str]]:
    """Validate Judge0 endpoint transport security and build safe request headers.

    Security invariants:
    - Rejects malformed URLs or unsupported schemes.
    - Rejects non-loopback HTTP endpoints (requires HTTPS for remote connections).
    - Never forwards self-hosted `X-Auth-Token` to public `ce.judge0.com`.
    - Never logs or embeds raw authentication tokens in errors.
    """
    cleaned_url = (base_url or "").strip().rstrip("/")
    parsed = urlparse(cleaned_url)
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if parsed.scheme not in ("http", "https") or not parsed.netloc or not host:
        raise ValueError(f"Invalid Judge0 base URL: {cleaned_url!r}")

    is_loopback = host in _LOOPBACK_HOSTS
    is_public_ce = host in _PUBLIC_JUDGE0_HOSTS or host.endswith(".ce.judge0.com")

    if not is_loopback and parsed.scheme != "https":
        raise ValueError(
            f"Refusing insecure HTTP Judge0 endpoint for non-loopback host {host!r}; "
            "use HTTPS for remote Judge0 connections."
        )

    cleaned_token = (auth_token or "").strip()
    if cleaned_token and not is_public_ce:
        return cleaned_url, {"X-Auth-Token": cleaned_token}
    return cleaned_url, {}


def classify_judge0_status(status_id: int) -> str:
    """Map Judge0 CE status IDs accurately without misclassifying internal errors."""
    if status_id in (1, 2):
        return "in_progress"
    if status_id == 3:
        return "ok"
    if status_id == 4:
        return "wrong_answer"
    if status_id == 5:
        return "time_limit_exceeded"
    if status_id == 6:
        return "compilation_error"
    if status_id in _JUDGE0_RUNTIME_ERROR_IDS:
        return "runtime_error"
    # Status 13 (Internal Error), 14 (Exec Format Error), or any unrecognized status
    return "infrastructure_error"


async def _run_judge0_case(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    *,
    base_url: str,
    headers: dict[str, str],
    language_id: int,
    source_code: str,
    stdin_data: str,
) -> tuple[str, str, str, str]:
    """Execute one program+stdin in isolated Judge0 CE; returns (status, stdout, stderr, compile)."""
    async with sem:
        payload = {
            "language_id": language_id,
            "source_code": _b64(source_code),
            "stdin": _b64(stdin_data),
            "cpu_time_limit": 4.0,
            "wall_time_limit": 8.0,
        }
        last_infra_detail = "Judge0 internal error"
        for attempt in range(2):
            r = await client.post(
                f"{base_url}/submissions?base64_encoded=true&wait=false",
                headers=headers,
                json=payload,
            )
            r.raise_for_status()
            token = r.json()["token"]
            infra_failed = False
            for _ in range(40):
                await asyncio.sleep(0.25)
                poll = await client.get(
                    f"{base_url}/submissions/{token}?base64_encoded=true"
                    "&fields=status,stdout,stderr,compile_output,message",
                    headers=headers,
                )
                poll.raise_for_status()
                data = poll.json()
                sid = int(data.get("status", {}).get("id", 0))
                mapped = classify_judge0_status(sid)
                if mapped == "in_progress":
                    continue
                stdout = _unb64(data.get("stdout"))
                stderr = _unb64(data.get("stderr"))
                comp = _unb64(data.get("compile_output"))
                if mapped == "infrastructure_error":
                    msg = _unb64(data.get("message")) or str(
                        data.get("status", {}).get("description", "Internal Error")
                    )
                    last_infra_detail = f"status={sid}: {msg}"
                    infra_failed = True
                    break
                return mapped, stdout, stderr, comp
            if infra_failed and attempt == 0:
                await asyncio.sleep(0.5)
                continue
            if infra_failed:
                return "infrastructure_error", "", last_infra_detail, ""
            return "time_limit_exceeded", "", "Poll timeout", ""
        return "infrastructure_error", "", last_infra_detail, ""


def _build_js_families() -> list[MultiLangFamily]:
    io_nums = "const fs=require('fs');const nums=fs.readFileSync(0,'utf8').trim().split(/\\s+/).map(Number);\n"
    io_ab = "const fs=require('fs');const [a,b]=fs.readFileSync(0,'utf8').trim().split(/\\s+/).map(Number);\n"
    io_n = "const fs=require('fs');const n=Number(fs.readFileSync(0,'utf8').trim());\n"
    return [
        MultiLangFamily(
            "js_01_range_sum",
            "javascript",
            "loops",
            f"function solve(a,b){{let s=0;for(let i=a;i<=b;i++)s+=i;return s;}}\n{io_ab}console.log(solve(a,b));\n",
            (("3 5", "12"), ("1 4", "10")),
            (
                (
                    "excl_upper",
                    "loop_boundary_error",
                    f"function solve(a,b){{let s=0;for(let i=a;i<b;i++)s+=i;return s;}}\n{io_ab}console.log(solve(a,b));\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    f"function solve(a,b){{let s=1;for(let i=a;i<=b;i++)s+=i;return s;}}\n{io_ab}console.log(solve(a,b));\n",
                ),
                (
                    "no_return",
                    "function_return_error",
                    f"function solve(a,b){{let s=0;for(let i=a;i<=b;i++)s+=i;}}\n{io_ab}console.log(solve(a,b));\n",
                ),
                (
                    "sub_logic",
                    "logic_error",
                    f"function solve(a,b){{let s=0;for(let i=a;i<=b;i++)s-=i;return s;}}\n{io_ab}console.log(solve(a,b));\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "function solve(a,b){let s=0;for(let i=a;i<=b;i++ s+=i;return s;}\nconsole.log(solve(1,2));\n",
                ),
                (
                    "ref_err",
                    "runtime_error",
                    f"function solve(a,b){{let s=0;for(let i=a;i<=b;i++)tot+=i;return s;}}\n{io_ab}console.log(solve(a,b));\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_02_max_list",
            "javascript",
            "lists",
            f"function findMax(a){{let best=a[0];for(let i=1;i<a.length;i++)if(a[i]>best)best=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
            (("-10 -3 -25", "-3"), ("4 9 15", "15")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    f"function findMax(a){{let best=0;for(let i=0;i<a.length;i++)if(a[i]>best)best=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
                (
                    "inv_cond",
                    "condition_error",
                    f"function findMax(a){{let best=a[0];for(let i=1;i<a.length;i++)if(a[i]<best)best=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    f"function findMax(a){{let best=a[0];for(let i=1;i<a.length-1;i++)if(a[i]>best)best=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
                (
                    "oob_len",
                    "indexing_error",
                    f"function findMax(a){{let best=a[0];for(let i=0;i<=a.length;i++)best+=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    f"function findMax(a){{let best=a[0];for(let i=1;i<a.length;i++){{if(a[i]>best)best=a[i];return best;}}return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
                (
                    "const_reassign",
                    "runtime_error",
                    f"function findMax(a){{const best=a[0];for(let i=1;i<a.length;i++)if(a[i]>best)best=a[i];return best;}}\n{io_nums}console.log(findMax(nums));\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_03_sum_even",
            "javascript",
            "conditionals",
            f"function sumEven(a){{let total=0;for(let i=0;i<a.length;i++)if(a[i]%2===0)total+=a[i];return total;}}\n{io_nums}console.log(sumEven(nums));\n",
            (("1 2 3 4 5 6", "12"), ("2 4 7", "6")),
            (
                (
                    "odd_cond",
                    "condition_error",
                    f"function sumEven(a){{let total=0;for(let i=0;i<a.length;i++)if(a[i]%2!==0)total+=a[i];return total;}}\n{io_nums}console.log(sumEven(nums));\n",
                ),
                (
                    "count_logic",
                    "logic_error",
                    f"function sumEven(a){{let total=0;for(let i=0;i<a.length;i++)if(a[i]%2===0)total+=1;return total;}}\n{io_nums}console.log(sumEven(nums));\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    f"function sumEven(a){{let total=0;for(let i=0;i<a.length-1;i++)if(a[i]%2===0)total+=a[i];return total;}}\n{io_nums}console.log(sumEven(nums));\n",
                ),
                (
                    "oob_nan",
                    "indexing_error",
                    f"function sumEven(a){{let total=0;for(let i=0;i<=a.length;i++)total+=a[i];return total;}}\n{io_nums}console.log(sumEven(nums));\n",
                ),
                (
                    "no_ret",
                    "function_return_error",
                    f"function sumEven(a){{let total=0;for(let i=0;i<a.length;i++)if(a[i]%2===0)total+=a[i];}}\n{io_nums}console.log(sumEven(nums));\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "function sumEven(a){if(a[0]%2===0 total+=a[0];}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_04_product",
            "javascript",
            "loops",
            f"function prodAll(a){{let prod=1;for(let i=0;i<a.length;i++)prod*=a[i];return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
            (("2 3 4", "24"), ("5 2 3", "30")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    f"function prodAll(a){{let prod=0;for(let i=0;i<a.length;i++)prod*=a[i];return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    f"function prodAll(a){{let prod=1;for(let i=0;i<a.length;i++)prod+=a[i];return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    f"function prodAll(a){{let prod=1;for(let i=0;i<a.length-1;i++)prod*=a[i];return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
                ),
                (
                    "oob_idx",
                    "indexing_error",
                    f"function prodAll(a){{let prod=1;for(let i=0;i<=a.length;i++)prod*=a[i];return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    f"function prodAll(a){{let prod=1;for(let i=0;i<a.length;i++){{prod*=a[i];return prod;}}return prod;}}\n{io_nums}console.log(prodAll(nums));\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "function prodAll(a){let prod=1;for(let i=0;i<a.length;i++ prod*=a[i];}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_05_count_pos",
            "javascript",
            "conditionals",
            f"function countPos(a){{let c=0;for(let i=0;i<a.length;i++)if(a[i]>0)c+=1;return c;}}\n{io_nums}console.log(countPos(nums));\n",
            (("-2 0 3 5", "2"), ("0 1 2", "2")),
            (
                (
                    "gte_zero_cond",
                    "condition_error",
                    f"function countPos(a){{let c=0;for(let i=0;i<a.length;i++)if(a[i]>=0)c+=1;return c;}}\n{io_nums}console.log(countPos(nums));\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    f"function countPos(a){{let c=1;for(let i=0;i<a.length;i++)if(a[i]>0)c+=1;return c;}}\n{io_nums}console.log(countPos(nums));\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    f"function countPos(a){{let c=0;for(let i=0;i<a.length-1;i++)if(a[i]>0)c+=1;return c;}}\n{io_nums}console.log(countPos(nums));\n",
                ),
                (
                    "sum_logic",
                    "logic_error",
                    f"function countPos(a){{let c=0;for(let i=0;i<a.length;i++)if(a[i]>0)c+=a[i];return c;}}\n{io_nums}console.log(countPos(nums));\n",
                ),
                (
                    "null_runtime",
                    "runtime_error",
                    f"function countPos(a){{let z=null;return z.length;}}\n{io_nums}console.log(countPos(nums));\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_06_factorial",
            "javascript",
            "loops",
            f"function fact(n){{let ans=1;for(let i=1;i<=n;i++)ans*=i;return ans;}}\n{io_n}console.log(fact(n));\n",
            (("5", "120"), ("4", "24")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    f"function fact(n){{let ans=0;for(let i=1;i<=n;i++)ans*=i;return ans;}}\n{io_n}console.log(fact(n));\n",
                ),
                (
                    "excl_n",
                    "loop_boundary_error",
                    f"function fact(n){{let ans=1;for(let i=1;i<n;i++)ans*=i;return ans;}}\n{io_n}console.log(fact(n));\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    f"function fact(n){{let ans=1;for(let i=1;i<=n;i++)ans+=i;return ans;}}\n{io_n}console.log(fact(n));\n",
                ),
                (
                    "no_ret",
                    "function_return_error",
                    f"function fact(n){{let ans=1;for(let i=1;i<=n;i++)ans*=i;}}\n{io_n}console.log(fact(n));\n",
                ),
                ("syntax_err", "syntax_error", "function fact(n){return n * ;}\n"),
                (
                    "ref_err",
                    "runtime_error",
                    f"function fact(n){{return unknownVar*n;}}\n{io_n}console.log(fact(n));\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_07_grade_tier",
            "javascript",
            "conditionals",
            f"function grade(s){{if(s>=90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}}\n{io_n}console.log(grade(n));\n",
            (("90", "A"), ("80", "B"), ("55", "F")),
            (
                (
                    "strict_gt_cond",
                    "condition_error",
                    f"function grade(s){{if(s>90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}}\n{io_n}console.log(grade(n));\n",
                ),
                (
                    "wrong_order_cond",
                    "condition_error",
                    f"function grade(s){{if(s>=60)return 'C';if(s>=80)return 'B';if(s>=90)return 'A';return 'F';}}\n{io_n}console.log(grade(n));\n",
                ),
                (
                    "missing_ret_f",
                    "function_return_error",
                    f"function grade(s){{if(s>=90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';}}\n{io_n}console.log(grade(n));\n",
                ),
                (
                    "swapped_logic",
                    "logic_error",
                    f"function grade(s){{if(s>=90)return 'B';if(s>=80)return 'A';if(s>=60)return 'C';return 'F';}}\n{io_n}console.log(grade(n));\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "function grade(s){if(s>=90 return 'A';}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "js_08_adj_pairs",
            "javascript",
            "indexing",
            f"function adjEq(a){{let cnt=0;for(let i=0;i<a.length-1;i++)if(a[i]===a[i+1])cnt+=1;return cnt;}}\n{io_nums}console.log(adjEq(nums));\n",
            (("1 1 2 2 2", "3"), ("5 5 1 4 4", "2")),
            (
                (
                    "neq_cond",
                    "condition_error",
                    f"function adjEq(a){{let cnt=0;for(let i=0;i<a.length-1;i++)if(a[i]!==a[i+1])cnt+=1;return cnt;}}\n{io_nums}console.log(adjEq(nums));\n",
                ),
                (
                    "oob_plus_one",
                    "indexing_error",
                    f"function adjEq(a){{let cnt=0;for(let i=0;i<=a.length;i++)cnt+=a[i+1];return cnt;}}\n{io_nums}console.log(adjEq(nums));\n",
                ),
                (
                    "skip_last_pair",
                    "loop_boundary_error",
                    f"function adjEq(a){{let cnt=0;for(let i=0;i<a.length-2;i++)if(a[i]===a[i+1])cnt+=1;return cnt;}}\n{io_nums}console.log(adjEq(nums));\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    f"function adjEq(a){{let cnt=1;for(let i=0;i<a.length-1;i++)if(a[i]===a[i+1])cnt+=1;return cnt;}}\n{io_nums}console.log(adjEq(nums));\n",
                ),
                (
                    "type_err",
                    "runtime_error",
                    f"function adjEq(a){{return a.nonExistentMethod();}}\n{io_nums}console.log(adjEq(nums));\n",
                ),
            ),
        ),
    ]


def _build_c_families() -> list[MultiLangFamily]:
    return [
        MultiLangFamily(
            "c_01_range_sum",
            "c",
            "loops",
            '#include <stdio.h>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++)s+=i;return s;}\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%lld\\n",solve(a,b));return 0;}\n',
            (("3 5", "12"), ("1 4", "10")),
            (
                (
                    "excl_upper",
                    "loop_boundary_error",
                    '#include <stdio.h>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<b;i++)s+=i;return s;}\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%lld\\n",solve(a,b));return 0;}\n',
                ),
                (
                    "init_one",
                    "initialization_error",
                    '#include <stdio.h>\nlong long solve(int a,int b){long long s=1;for(int i=a;i<=b;i++)s+=i;return s;}\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%lld\\n",solve(a,b));return 0;}\n',
                ),
                (
                    "early_ret",
                    "function_return_error",
                    '#include <stdio.h>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++){s+=i;return s;}return s;}\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%lld\\n",solve(a,b));return 0;}\n',
                ),
                (
                    "sub_logic",
                    "logic_error",
                    '#include <stdio.h>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++)s-=i;return s;}\nint main(void){int a,b;scanf("%d %d",&a,&b);printf("%lld\\n",solve(a,b));return 0;}\n',
                ),
                (
                    "missing_semi",
                    "syntax_error",
                    '#include <stdio.h>\nint main(void){int x=5 printf("%d\\n",x);return 0;}\n',
                ),
                (
                    "div_zero",
                    "runtime_error",
                    '#include <stdio.h>\nint main(void){int a,b;scanf("%d %d",&a,&b);int z=0;printf("%d\\n",a/z);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_02_max_arr",
            "c",
            "lists",
            '#include <stdio.h>\nint find_max(int a[],int n){int best=a[0];for(int i=1;i<n;i++)if(a[i]>best)best=a[i];return best;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",find_max(a,n));return 0;}\n',
            (("3 -10 -3 -25", "-3"), ("3 4 9 15", "15")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    '#include <stdio.h>\nint find_max(int a[],int n){int best=0;for(int i=0;i<n;i++)if(a[i]>best)best=a[i];return best;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",find_max(a,n));return 0;}\n',
                ),
                (
                    "inv_cond",
                    "condition_error",
                    '#include <stdio.h>\nint find_max(int a[],int n){int best=a[0];for(int i=1;i<n;i++)if(a[i]<best)best=a[i];return best;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",find_max(a,n));return 0;}\n',
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    '#include <stdio.h>\nint find_max(int a[],int n){int best=a[0];for(int i=1;i<n-1;i++)if(a[i]>best)best=a[i];return best;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",find_max(a,n));return 0;}\n',
                ),
                (
                    "oob_segv",
                    "indexing_error",
                    '#include <stdio.h>\nint main(void){int *p=NULL;printf("%d\\n",p[10]);return 0;}\n',
                ),
                (
                    "early_ret",
                    "function_return_error",
                    '#include <stdio.h>\nint find_max(int a[],int n){int best=a[0];for(int i=1;i<n;i++){if(a[i]>best)best=a[i];return best;}return best;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",find_max(a,n));return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_03_sum_even",
            "c",
            "conditionals",
            '#include <stdio.h>\nint sum_even(int a[],int n){int total=0;for(int i=0;i<n;i++)if(a[i]%2==0)total+=a[i];return total;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",sum_even(a,n));return 0;}\n',
            (("6 1 2 3 4 5 6", "12"), ("3 2 4 7", "6")),
            (
                (
                    "odd_cond",
                    "condition_error",
                    '#include <stdio.h>\nint sum_even(int a[],int n){int total=0;for(int i=0;i<n;i++)if(a[i]%2!=0)total+=a[i];return total;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",sum_even(a,n));return 0;}\n',
                ),
                (
                    "count_logic",
                    "logic_error",
                    '#include <stdio.h>\nint sum_even(int a[],int n){int total=0;for(int i=0;i<n;i++)if(a[i]%2==0)total+=1;return total;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",sum_even(a,n));return 0;}\n',
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    '#include <stdio.h>\nint sum_even(int a[],int n){int total=0;for(int i=0;i<n-1;i++)if(a[i]%2==0)total+=a[i];return total;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",sum_even(a,n));return 0;}\n',
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    '#include <stdio.h>\nint main(void){int a=1;if(a==1) printf("ok") return 0;}\n',
                ),
                (
                    "mod_zero",
                    "runtime_error",
                    '#include <stdio.h>\nint main(void){int n,z=0;scanf("%d",&n);printf("%d\\n",n%z);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_04_product",
            "c",
            "loops",
            '#include <stdio.h>\nlong long prod_arr(int a[],int n){long long prod=1;for(int i=0;i<n;i++)prod*=a[i];return prod;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%lld\\n",prod_arr(a,n));return 0;}\n',
            (("3 2 3 4", "24"), ("3 5 2 3", "30")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    '#include <stdio.h>\nlong long prod_arr(int a[],int n){long long prod=0;for(int i=0;i<n;i++)prod*=a[i];return prod;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%lld\\n",prod_arr(a,n));return 0;}\n',
                ),
                (
                    "add_logic",
                    "logic_error",
                    '#include <stdio.h>\nlong long prod_arr(int a[],int n){long long prod=1;for(int i=0;i<n;i++)prod+=a[i];return prod;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%lld\\n",prod_arr(a,n));return 0;}\n',
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    '#include <stdio.h>\nlong long prod_arr(int a[],int n){long long prod=1;for(int i=0;i<n-1;i++)prod*=a[i];return prod;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%lld\\n",prod_arr(a,n));return 0;}\n',
                ),
                (
                    "early_ret",
                    "function_return_error",
                    '#include <stdio.h>\nlong long prod_arr(int a[],int n){long long prod=1;for(int i=0;i<n;i++){prod*=a[i];return prod;}return prod;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%lld\\n",prod_arr(a,n));return 0;}\n',
                ),
                (
                    "oob_segv",
                    "indexing_error",
                    '#include <stdio.h>\nint main(void){int a[2]={1,2};printf("%d\\n",a[1000000]);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_05_count_pos",
            "c",
            "conditionals",
            '#include <stdio.h>\nint count_pos(int a[],int n){int c=0;for(int i=0;i<n;i++)if(a[i]>0)c+=1;return c;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",count_pos(a,n));return 0;}\n',
            (("4 -2 0 3 5", "2"), ("3 0 1 2", "2")),
            (
                (
                    "gte_zero_cond",
                    "condition_error",
                    '#include <stdio.h>\nint count_pos(int a[],int n){int c=0;for(int i=0;i<n;i++)if(a[i]>=0)c+=1;return c;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",count_pos(a,n));return 0;}\n',
                ),
                (
                    "init_one",
                    "initialization_error",
                    '#include <stdio.h>\nint count_pos(int a[],int n){int c=1;for(int i=0;i<n;i++)if(a[i]>0)c+=1;return c;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",count_pos(a,n));return 0;}\n',
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    '#include <stdio.h>\nint count_pos(int a[],int n){int c=0;for(int i=0;i<n-1;i++)if(a[i]>0)c+=1;return c;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",count_pos(a,n));return 0;}\n',
                ),
                (
                    "sum_logic",
                    "logic_error",
                    '#include <stdio.h>\nint count_pos(int a[],int n){int c=0;for(int i=0;i<n;i++)if(a[i]>0)c+=a[i];return c;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",count_pos(a,n));return 0;}\n',
                ),
                (
                    "undeclared_syntax",
                    "syntax_error",
                    '#include <stdio.h>\nint main(void){printf("%d\\n",missing_var);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_06_factorial",
            "c",
            "loops",
            '#include <stdio.h>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++)ans*=i;return ans;}\nint main(void){int n;scanf("%d",&n);printf("%lld\\n",fact(n));return 0;}\n',
            (("5", "120"), ("4", "24")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    '#include <stdio.h>\nlong long fact(int n){long long ans=0;for(int i=1;i<=n;i++)ans*=i;return ans;}\nint main(void){int n;scanf("%d",&n);printf("%lld\\n",fact(n));return 0;}\n',
                ),
                (
                    "excl_n",
                    "loop_boundary_error",
                    '#include <stdio.h>\nlong long fact(int n){long long ans=1;for(int i=1;i<n;i++)ans*=i;return ans;}\nint main(void){int n;scanf("%d",&n);printf("%lld\\n",fact(n));return 0;}\n',
                ),
                (
                    "add_logic",
                    "logic_error",
                    '#include <stdio.h>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++)ans+=i;return ans;}\nint main(void){int n;scanf("%d",&n);printf("%lld\\n",fact(n));return 0;}\n',
                ),
                (
                    "early_ret",
                    "function_return_error",
                    '#include <stdio.h>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++){ans*=i;return ans;}return ans;}\nint main(void){int n;scanf("%d",&n);printf("%lld\\n",fact(n));return 0;}\n',
                ),
                (
                    "div_zero",
                    "runtime_error",
                    '#include <stdio.h>\nint main(void){int n,z=0;scanf("%d",&n);printf("%d\\n",n/z);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_07_grade_tier",
            "c",
            "conditionals",
            "#include <stdio.h>\nchar grade(int s){if(s>=90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}\nint main(void){int s;scanf(\"%d\",&s);printf(\"%c\\n\",grade(s));return 0;}\n",
            (("90", "A"), ("80", "B"), ("55", "F")),
            (
                (
                    "strict_gt_cond",
                    "condition_error",
                    "#include <stdio.h>\nchar grade(int s){if(s>90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}\nint main(void){int s;scanf(\"%d\",&s);printf(\"%c\\n\",grade(s));return 0;}\n",
                ),
                (
                    "wrong_order_cond",
                    "condition_error",
                    "#include <stdio.h>\nchar grade(int s){if(s>=60)return 'C';if(s>=80)return 'B';if(s>=90)return 'A';return 'F';}\nint main(void){int s;scanf(\"%d\",&s);printf(\"%c\\n\",grade(s));return 0;}\n",
                ),
                (
                    "swapped_logic",
                    "logic_error",
                    "#include <stdio.h>\nchar grade(int s){if(s>=90)return 'B';if(s>=80)return 'A';if(s>=60)return 'C';return 'F';}\nint main(void){int s;scanf(\"%d\",&s);printf(\"%c\\n\",grade(s));return 0;}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "#include <stdio.h>\nchar grade(int s){if(s>=90 return 'A';}\nint main(void){return 0;}\n",
                ),
                (
                    "oob_segv",
                    "indexing_error",
                    '#include <stdio.h>\nint main(void){int *p=NULL;printf("%d\\n",p[0]);return 0;}\n',
                ),
            ),
        ),
        MultiLangFamily(
            "c_08_adj_pairs",
            "c",
            "indexing",
            '#include <stdio.h>\nint adj_eq(int a[],int n){int cnt=0;for(int i=0;i<n-1;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",adj_eq(a,n));return 0;}\n',
            (("5 1 1 2 2 2", "3"), ("5 5 5 1 4 4", "2")),
            (
                (
                    "neq_cond",
                    "condition_error",
                    '#include <stdio.h>\nint adj_eq(int a[],int n){int cnt=0;for(int i=0;i<n-1;i++)if(a[i]!=a[i+1])cnt+=1;return cnt;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",adj_eq(a,n));return 0;}\n',
                ),
                (
                    "skip_last_pair",
                    "loop_boundary_error",
                    '#include <stdio.h>\nint adj_eq(int a[],int n){int cnt=0;for(int i=0;i<n-2;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",adj_eq(a,n));return 0;}\n',
                ),
                (
                    "init_one",
                    "initialization_error",
                    '#include <stdio.h>\nint adj_eq(int a[],int n){int cnt=1;for(int i=0;i<n-1;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(void){int n,a[64];scanf("%d",&n);for(int i=0;i<n;i++)scanf("%d",&a[i]);printf("%d\\n",adj_eq(a,n));return 0;}\n',
                ),
                (
                    "oob_segv",
                    "indexing_error",
                    '#include <stdio.h>\nint main(void){int a[3]={1,2,3};int *p=NULL;printf("%d\\n",a[0]+p[5]);return 0;}\n',
                ),
                (
                    "div_zero",
                    "runtime_error",
                    '#include <stdio.h>\nint main(void){int n,z=0;scanf("%d",&n);printf("%d\\n",10/z);return 0;}\n',
                ),
            ),
        ),
    ]


def _build_cpp_families() -> list[MultiLangFamily]:
    return [
        MultiLangFamily(
            "cpp_01_range_sum",
            "cpp",
            "loops",
            "#include <iostream>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++)s+=i;return s;}\nint main(){int a,b;std::cin>>a>>b;std::cout<<solve(a,b)<<'\\n';return 0;}\n",
            (("3 5", "12"), ("1 4", "10")),
            (
                (
                    "excl_upper",
                    "loop_boundary_error",
                    "#include <iostream>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<b;i++)s+=i;return s;}\nint main(){int a,b;std::cin>>a>>b;std::cout<<solve(a,b)<<'\\n';return 0;}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "#include <iostream>\nlong long solve(int a,int b){long long s=1;for(int i=a;i<=b;i++)s+=i;return s;}\nint main(){int a,b;std::cin>>a>>b;std::cout<<solve(a,b)<<'\\n';return 0;}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "#include <iostream>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++){s+=i;return s;}return s;}\nint main(){int a,b;std::cin>>a>>b;std::cout<<solve(a,b)<<'\\n';return 0;}\n",
                ),
                (
                    "sub_logic",
                    "logic_error",
                    "#include <iostream>\nlong long solve(int a,int b){long long s=0;for(int i=a;i<=b;i++)s-=i;return s;}\nint main(){int a,b;std::cin>>a>>b;std::cout<<solve(a,b)<<'\\n';return 0;}\n",
                ),
                (
                    "missing_semi",
                    "syntax_error",
                    "#include <iostream>\nint main(){int x=5 std::cout<<x;return 0;}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "#include <iostream>\nint main(){int a,b,z=0;std::cin>>a>>b;std::cout<<(a/z)<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_02_max_vec",
            "cpp",
            "lists",
            "#include <iostream>\n#include <vector>\nint find_max(const std::vector<int>& a){int best=a[0];for(size_t i=1;i<a.size();i++)if(a[i]>best)best=a[i];return best;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<find_max(a)<<'\\n';return 0;}\n",
            (("3 -10 -3 -25", "-3"), ("3 4 9 15", "15")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "#include <iostream>\n#include <vector>\nint find_max(const std::vector<int>& a){int best=0;for(size_t i=0;i<a.size();i++)if(a[i]>best)best=a[i];return best;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<find_max(a)<<'\\n';return 0;}\n",
                ),
                (
                    "inv_cond",
                    "condition_error",
                    "#include <iostream>\n#include <vector>\nint find_max(const std::vector<int>& a){int best=a[0];for(size_t i=1;i<a.size();i++)if(a[i]<best)best=a[i];return best;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<find_max(a)<<'\\n';return 0;}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "#include <iostream>\n#include <vector>\nint find_max(const std::vector<int>& a){int best=a[0];for(size_t i=1;i<a.size()-1;i++)if(a[i]>best)best=a[i];return best;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<find_max(a)<<'\\n';return 0;}\n",
                ),
                (
                    "oob_at",
                    "indexing_error",
                    "#include <iostream>\n#include <vector>\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<a.at(n)<<'\\n';return 0;}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "#include <iostream>\n#include <vector>\nint find_max(const std::vector<int>& a){int best=a[0];for(size_t i=1;i<a.size();i++){if(a[i]>best)best=a[i];return best;}return best;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<find_max(a)<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_03_sum_even",
            "cpp",
            "conditionals",
            "#include <iostream>\n#include <vector>\nint sum_even(const std::vector<int>& a){int total=0;for(int x:a)if(x%2==0)total+=x;return total;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<sum_even(a)<<'\\n';return 0;}\n",
            (("6 1 2 3 4 5 6", "12"), ("3 2 4 7", "6")),
            (
                (
                    "odd_cond",
                    "condition_error",
                    "#include <iostream>\n#include <vector>\nint sum_even(const std::vector<int>& a){int total=0;for(int x:a)if(x%2!=0)total+=x;return total;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<sum_even(a)<<'\\n';return 0;}\n",
                ),
                (
                    "count_logic",
                    "logic_error",
                    "#include <iostream>\n#include <vector>\nint sum_even(const std::vector<int>& a){int total=0;for(int x:a)if(x%2==0)total+=1;return total;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<sum_even(a)<<'\\n';return 0;}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "#include <iostream>\n#include <vector>\nint sum_even(const std::vector<int>& a){int total=0;for(size_t i=0;i<a.size()-1;i++)if(a[i]%2==0)total+=a[i];return total;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<sum_even(a)<<'\\n';return 0;}\n",
                ),
                (
                    "oob_at",
                    "indexing_error",
                    "#include <iostream>\n#include <vector>\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];int s=0;for(int i=0;i<=n;i++)s+=a.at(i);std::cout<<s<<'\\n';return 0;}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "#include <iostream>\nint main(){std::cout<<undeclared_x<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_04_product",
            "cpp",
            "loops",
            "#include <iostream>\n#include <vector>\nlong long prod_vec(const std::vector<int>& a){long long prod=1;for(int x:a)prod*=x;return prod;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<prod_vec(a)<<'\\n';return 0;}\n",
            (("3 2 3 4", "24"), ("3 5 2 3", "30")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "#include <iostream>\n#include <vector>\nlong long prod_vec(const std::vector<int>& a){long long prod=0;for(int x:a)prod*=x;return prod;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<prod_vec(a)<<'\\n';return 0;}\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    "#include <iostream>\n#include <vector>\nlong long prod_vec(const std::vector<int>& a){long long prod=1;for(int x:a)prod+=x;return prod;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<prod_vec(a)<<'\\n';return 0;}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "#include <iostream>\n#include <vector>\nlong long prod_vec(const std::vector<int>& a){long long prod=1;for(size_t i=0;i<a.size()-1;i++)prod*=a[i];return prod;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<prod_vec(a)<<'\\n';return 0;}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "#include <iostream>\n#include <vector>\nlong long prod_vec(const std::vector<int>& a){long long prod=1;for(int x:a){prod*=x;return prod;}return prod;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<prod_vec(a)<<'\\n';return 0;}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "#include <iostream>\nint main(){int n,z=0;std::cin>>n;std::cout<<(n/z)<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_05_count_pos",
            "cpp",
            "conditionals",
            "#include <iostream>\n#include <vector>\nint count_pos(const std::vector<int>& a){int c=0;for(int x:a)if(x>0)c+=1;return c;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<count_pos(a)<<'\\n';return 0;}\n",
            (("4 -2 0 3 5", "2"), ("3 0 1 2", "2")),
            (
                (
                    "gte_zero_cond",
                    "condition_error",
                    "#include <iostream>\n#include <vector>\nint count_pos(const std::vector<int>& a){int c=0;for(int x:a)if(x>=0)c+=1;return c;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<count_pos(a)<<'\\n';return 0;}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "#include <iostream>\n#include <vector>\nint count_pos(const std::vector<int>& a){int c=1;for(int x:a)if(x>0)c+=1;return c;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<count_pos(a)<<'\\n';return 0;}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "#include <iostream>\n#include <vector>\nint count_pos(const std::vector<int>& a){int c=0;for(size_t i=0;i<a.size()-1;i++)if(a[i]>0)c+=1;return c;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<count_pos(a)<<'\\n';return 0;}\n",
                ),
                (
                    "sum_logic",
                    "logic_error",
                    "#include <iostream>\n#include <vector>\nint count_pos(const std::vector<int>& a){int c=0;for(int x:a)if(x>0)c+=x;return c;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<count_pos(a)<<'\\n';return 0;}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "#include <iostream>\nint main(){if(1==1 std::cout<<1;return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_06_factorial",
            "cpp",
            "loops",
            "#include <iostream>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++)ans*=i;return ans;}\nint main(){int n;std::cin>>n;std::cout<<fact(n)<<'\\n';return 0;}\n",
            (("5", "120"), ("4", "24")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "#include <iostream>\nlong long fact(int n){long long ans=0;for(int i=1;i<=n;i++)ans*=i;return ans;}\nint main(){int n;std::cin>>n;std::cout<<fact(n)<<'\\n';return 0;}\n",
                ),
                (
                    "excl_n",
                    "loop_boundary_error",
                    "#include <iostream>\nlong long fact(int n){long long ans=1;for(int i=1;i<n;i++)ans*=i;return ans;}\nint main(){int n;std::cin>>n;std::cout<<fact(n)<<'\\n';return 0;}\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    "#include <iostream>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++)ans+=i;return ans;}\nint main(){int n;std::cin>>n;std::cout<<fact(n)<<'\\n';return 0;}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "#include <iostream>\nlong long fact(int n){long long ans=1;for(int i=1;i<=n;i++){ans*=i;return ans;}return ans;}\nint main(){int n;std::cin>>n;std::cout<<fact(n)<<'\\n';return 0;}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "#include <iostream>\nint main(){int n,z=0;std::cin>>n;std::cout<<(n%z)<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_07_grade_tier",
            "cpp",
            "conditionals",
            "#include <iostream>\nchar grade(int s){if(s>=90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}\nint main(){int s;std::cin>>s;std::cout<<grade(s)<<'\\n';return 0;}\n",
            (("90", "A"), ("80", "B"), ("55", "F")),
            (
                (
                    "strict_gt_cond",
                    "condition_error",
                    "#include <iostream>\nchar grade(int s){if(s>90)return 'A';if(s>=80)return 'B';if(s>=60)return 'C';return 'F';}\nint main(){int s;std::cin>>s;std::cout<<grade(s)<<'\\n';return 0;}\n",
                ),
                (
                    "wrong_order_cond",
                    "condition_error",
                    "#include <iostream>\nchar grade(int s){if(s>=60)return 'C';if(s>=80)return 'B';if(s>=90)return 'A';return 'F';}\nint main(){int s;std::cin>>s;std::cout<<grade(s)<<'\\n';return 0;}\n",
                ),
                (
                    "swapped_logic",
                    "logic_error",
                    "#include <iostream>\nchar grade(int s){if(s>=90)return 'B';if(s>=80)return 'A';if(s>=60)return 'C';return 'F';}\nint main(){int s;std::cin>>s;std::cout<<grade(s)<<'\\n';return 0;}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "#include <iostream>\nchar grade(int s){if(s>=90 return 'A';}\nint main(){return 0;}\n",
                ),
                (
                    "oob_at",
                    "indexing_error",
                    "#include <iostream>\n#include <vector>\nint main(){std::vector<int> v={1,2};std::cout<<v.at(5)<<'\\n';return 0;}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "cpp_08_adj_pairs",
            "cpp",
            "indexing",
            "#include <iostream>\n#include <vector>\nint adj_eq(const std::vector<int>& a){int cnt=0;for(size_t i=0;i+1<a.size();i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<adj_eq(a)<<'\\n';return 0;}\n",
            (("5 1 1 2 2 2", "3"), ("5 5 5 1 4 4", "2")),
            (
                (
                    "neq_cond",
                    "condition_error",
                    "#include <iostream>\n#include <vector>\nint adj_eq(const std::vector<int>& a){int cnt=0;for(size_t i=0;i+1<a.size();i++)if(a[i]!=a[i+1])cnt+=1;return cnt;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<adj_eq(a)<<'\\n';return 0;}\n",
                ),
                (
                    "skip_last_pair",
                    "loop_boundary_error",
                    "#include <iostream>\n#include <vector>\nint adj_eq(const std::vector<int>& a){int cnt=0;for(size_t i=0;i+2<a.size();i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<adj_eq(a)<<'\\n';return 0;}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "#include <iostream>\n#include <vector>\nint adj_eq(const std::vector<int>& a){int cnt=1;for(size_t i=0;i+1<a.size();i++)if(a[i]==a[i+1])cnt+=1;return cnt;}\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];std::cout<<adj_eq(a)<<'\\n';return 0;}\n",
                ),
                (
                    "oob_at",
                    "indexing_error",
                    "#include <iostream>\n#include <vector>\nint main(){int n;std::cin>>n;std::vector<int> a(n);for(int i=0;i<n;i++)std::cin>>a[i];int c=0;for(int i=0;i<n;i++)if(a.at(i)==a.at(i+1))c++;std::cout<<c<<'\\n';return 0;}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "#include <iostream>\nint main(){int z=0;std::cout<<(10/z)<<'\\n';return 0;}\n",
                ),
            ),
        ),
    ]


def _build_java_families() -> list[MultiLangFamily]:
    return [
        MultiLangFamily(
            "java_01_range_sum",
            "java",
            "loops",
            "import java.util.*;\npublic class Main{static long solve(int a,int b){long s=0;for(int i=a;i<=b;i++)s+=i;return s;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(solve(sc.nextInt(),sc.nextInt()));}}\n",
            (("3 5", "12"), ("1 4", "10")),
            (
                (
                    "excl_upper",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static long solve(int a,int b){long s=0;for(int i=a;i<b;i++)s+=i;return s;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(solve(sc.nextInt(),sc.nextInt()));}}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static long solve(int a,int b){long s=1;for(int i=a;i<=b;i++)s+=i;return s;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(solve(sc.nextInt(),sc.nextInt()));}}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "import java.util.*;\npublic class Main{static long solve(int a,int b){long s=0;for(int i=a;i<=b;i++){s+=i;return s;}return s;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(solve(sc.nextInt(),sc.nextInt()));}}\n",
                ),
                (
                    "sub_logic",
                    "logic_error",
                    "import java.util.*;\npublic class Main{static long solve(int a,int b){long s=0;for(int i=a;i<=b;i++)s-=i;return s;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(solve(sc.nextInt(),sc.nextInt()));}}\n",
                ),
                (
                    "missing_semi",
                    "syntax_error",
                    "public class Main{public static void main(String[] args){System.out.println(1)}}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "import java.util.*;\npublic class Main{public static void main(String[] args){Scanner sc=new Scanner(System.in);int a=sc.nextInt();System.out.println(a/0);}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_02_max_arr",
            "java",
            "lists",
            "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=a[0];for(int i=1;i<a.length;i++)if(a[i]>best)best=a[i];return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
            (("3 -10 -3 -25", "-3"), ("3 4 9 15", "15")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=0;for(int i=0;i<a.length;i++)if(a[i]>best)best=a[i];return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
                ),
                (
                    "inv_cond",
                    "condition_error",
                    "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=a[0];for(int i=1;i<a.length;i++)if(a[i]<best)best=a[i];return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=a[0];for(int i=1;i<a.length-1;i++)if(a[i]>best)best=a[i];return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
                ),
                (
                    "oob_len",
                    "indexing_error",
                    "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=a[0];for(int i=0;i<=a.length;i++)if(a[i]>best)best=a[i];return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "import java.util.*;\npublic class Main{static int findMax(int[] a){int best=a[0];for(int i=1;i<a.length;i++){if(a[i]>best)best=a[i];return best;}return best;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(findMax(a));}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_03_sum_even",
            "java",
            "conditionals",
            "import java.util.*;\npublic class Main{static int sumEven(int[] a){int total=0;for(int x:a)if(x%2==0)total+=x;return total;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(sumEven(a));}}\n",
            (("6 1 2 3 4 5 6", "12"), ("3 2 4 7", "6")),
            (
                (
                    "odd_cond",
                    "condition_error",
                    "import java.util.*;\npublic class Main{static int sumEven(int[] a){int total=0;for(int x:a)if(x%2!=0)total+=x;return total;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(sumEven(a));}}\n",
                ),
                (
                    "count_logic",
                    "logic_error",
                    "import java.util.*;\npublic class Main{static int sumEven(int[] a){int total=0;for(int x:a)if(x%2==0)total+=1;return total;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(sumEven(a));}}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static int sumEven(int[] a){int total=0;for(int i=0;i<a.length-1;i++)if(a[i]%2==0)total+=a[i];return total;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(sumEven(a));}}\n",
                ),
                (
                    "oob_idx",
                    "indexing_error",
                    "import java.util.*;\npublic class Main{static int sumEven(int[] a){int total=0;for(int i=0;i<=a.length;i++)if(a[i]%2==0)total+=a[i];return total;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(sumEven(a));}}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "public class Main{public static void main(String[] args){int x=undeclaredVar;}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_04_product",
            "java",
            "loops",
            "import java.util.*;\npublic class Main{static long prodArr(int[] a){long prod=1;for(int x:a)prod*=x;return prod;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(prodArr(a));}}\n",
            (("3 2 3 4", "24"), ("3 5 2 3", "30")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static long prodArr(int[] a){long prod=0;for(int x:a)prod*=x;return prod;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(prodArr(a));}}\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    "import java.util.*;\npublic class Main{static long prodArr(int[] a){long prod=1;for(int x:a)prod+=x;return prod;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(prodArr(a));}}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static long prodArr(int[] a){long prod=1;for(int i=0;i<a.length-1;i++)prod*=a[i];return prod;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(prodArr(a));}}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "import java.util.*;\npublic class Main{static long prodArr(int[] a){long prod=1;for(int x:a){prod*=x;return prod;}return prod;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(prodArr(a));}}\n",
                ),
                (
                    "npe_runtime",
                    "runtime_error",
                    "public class Main{public static void main(String[] args){String s=null;System.out.println(s.length());}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_05_count_pos",
            "java",
            "conditionals",
            "import java.util.*;\npublic class Main{static int countPos(int[] a){int c=0;for(int x:a)if(x>0)c+=1;return c;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(countPos(a));}}\n",
            (("4 -2 0 3 5", "2"), ("3 0 1 2", "2")),
            (
                (
                    "gte_zero_cond",
                    "condition_error",
                    "import java.util.*;\npublic class Main{static int countPos(int[] a){int c=0;for(int x:a)if(x>=0)c+=1;return c;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(countPos(a));}}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static int countPos(int[] a){int c=1;for(int x:a)if(x>0)c+=1;return c;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(countPos(a));}}\n",
                ),
                (
                    "skip_last",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static int countPos(int[] a){int c=0;for(int i=0;i<a.length-1;i++)if(a[i]>0)c+=1;return c;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(countPos(a));}}\n",
                ),
                (
                    "sum_logic",
                    "logic_error",
                    "import java.util.*;\npublic class Main{static int countPos(int[] a){int c=0;for(int x:a)if(x>0)c+=x;return c;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(countPos(a));}}\n",
                ),
                (
                    "syntax_err",
                    "syntax_error",
                    "public class Main{public static void main(String[] args){if(1==1 System.out.println(1);}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_06_factorial",
            "java",
            "loops",
            "import java.util.*;\npublic class Main{static long fact(int n){long ans=1;for(int i=1;i<=n;i++)ans*=i;return ans;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(fact(sc.nextInt()));}}\n",
            (("5", "120"), ("4", "24")),
            (
                (
                    "init_zero",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static long fact(int n){long ans=0;for(int i=1;i<=n;i++)ans*=i;return ans;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(fact(sc.nextInt()));}}\n",
                ),
                (
                    "excl_n",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static long fact(int n){long ans=1;for(int i=1;i<n;i++)ans*=i;return ans;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(fact(sc.nextInt()));}}\n",
                ),
                (
                    "add_logic",
                    "logic_error",
                    "import java.util.*;\npublic class Main{static long fact(int n){long ans=1;for(int i=1;i<=n;i++)ans+=i;return ans;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(fact(sc.nextInt()));}}\n",
                ),
                (
                    "early_ret",
                    "function_return_error",
                    "import java.util.*;\npublic class Main{static long fact(int n){long ans=1;for(int i=1;i<=n;i++){ans*=i;return ans;}return ans;}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(fact(sc.nextInt()));}}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "import java.util.*;\npublic class Main{public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();System.out.println(n%0);}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_07_grade_tier",
            "java",
            "conditionals",
            'import java.util.*;\npublic class Main{static String grade(int s){if(s>=90)return "A";if(s>=80)return "B";if(s>=60)return "C";return "F";}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(grade(sc.nextInt()));}}\n',
            (("90", "A"), ("80", "B"), ("55", "F")),
            (
                (
                    "strict_gt_cond",
                    "condition_error",
                    'import java.util.*;\npublic class Main{static String grade(int s){if(s>90)return "A";if(s>=80)return "B";if(s>=60)return "C";return "F";}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(grade(sc.nextInt()));}}\n',
                ),
                (
                    "wrong_order_cond",
                    "condition_error",
                    'import java.util.*;\npublic class Main{static String grade(int s){if(s>=60)return "C";if(s>=80)return "B";if(s>=90)return "A";return "F";}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(grade(sc.nextInt()));}}\n',
                ),
                (
                    "swapped_logic",
                    "logic_error",
                    'import java.util.*;\npublic class Main{static String grade(int s){if(s>=90)return "B";if(s>=80)return "A";if(s>=60)return "C";return "F";}public static void main(String[] args){Scanner sc=new Scanner(System.in);System.out.println(grade(sc.nextInt()));}}\n',
                ),
                (
                    "missing_return",
                    "function_return_error",
                    "public class Main{static int f(int x){if(x>0)return 1;}public static void main(String[] args){System.out.println(f(1));}}\n",
                ),
                (
                    "oob_idx",
                    "indexing_error",
                    "public class Main{public static void main(String[] args){int[] a={1,2};System.out.println(a[5]);}}\n",
                ),
            ),
        ),
        MultiLangFamily(
            "java_08_adj_pairs",
            "java",
            "indexing",
            "import java.util.*;\npublic class Main{static int adjEq(int[] a){int cnt=0;for(int i=0;i<a.length-1;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(adjEq(a));}}\n",
            (("5 1 1 2 2 2", "3"), ("5 5 5 1 4 4", "2")),
            (
                (
                    "neq_cond",
                    "condition_error",
                    "import java.util.*;\npublic class Main{static int adjEq(int[] a){int cnt=0;for(int i=0;i<a.length-1;i++)if(a[i]!=a[i+1])cnt+=1;return cnt;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(adjEq(a));}}\n",
                ),
                (
                    "skip_last_pair",
                    "loop_boundary_error",
                    "import java.util.*;\npublic class Main{static int adjEq(int[] a){int cnt=0;for(int i=0;i<a.length-2;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(adjEq(a));}}\n",
                ),
                (
                    "init_one",
                    "initialization_error",
                    "import java.util.*;\npublic class Main{static int adjEq(int[] a){int cnt=1;for(int i=0;i<a.length-1;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(adjEq(a));}}\n",
                ),
                (
                    "oob_plus_one",
                    "indexing_error",
                    "import java.util.*;\npublic class Main{static int adjEq(int[] a){int cnt=0;for(int i=0;i<a.length;i++)if(a[i]==a[i+1])cnt+=1;return cnt;}public static void main(String[] args){Scanner sc=new Scanner(System.in);int n=sc.nextInt();int[] a=new int[n];for(int i=0;i<n;i++)a[i]=sc.nextInt();System.out.println(adjEq(a));}}\n",
                ),
                (
                    "div_zero",
                    "runtime_error",
                    "public class Main{public static void main(String[] args){System.out.println(10/0);}}\n",
                ),
            ),
        ),
    ]


async def _validate_language_families(
    families: list[MultiLangFamily],
    *,
    base_url: str,
    headers: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    rows: list[dict[str, Any]] = []
    dropped: list[dict[str, str]] = []
    sem = asyncio.Semaphore(4)

    async with httpx.AsyncClient(timeout=30.0) as client:
        for fam in families:
            lang_id = JUDGE0_LANGUAGE_IDS[fam.language_slug]
            # 1. Verify reference passes 100% inside isolated Judge0
            ref_res = await asyncio.gather(
                *[
                    _run_judge0_case(
                        client,
                        sem,
                        base_url=base_url,
                        headers=headers,
                        language_id=lang_id,
                        source_code=fam.reference_code,
                        stdin_data=stdin_data,
                    )
                    for stdin_data, _ in fam.tests
                ]
            )
            for (stdin_data, expected), (st, out, err, comp) in zip(
                fam.tests, ref_res, strict=True
            ):
                if st != "ok" or out != expected.strip():
                    raise RuntimeError(
                        f"Reference failed for {fam.family_id} ({fam.language_slug}): "
                        f"stdin={stdin_data!r} status={st} expected={expected!r} actual={out!r} "
                        f"stderr={err!r} comp={comp!r}"
                    )

            # 2. Execute mutations in parallel per family inside isolated Judge0
            async def _eval_mut(
                target_fam: MultiLangFamily,
                target_lang_id: int,
                mut_name: str,
                label: str,
                buggy_code: str,
            ) -> tuple[dict[str, Any] | None, dict[str, str] | None]:
                if label not in ERROR_TAXONOMY:
                    raise ValueError(f"Unknown label {label!r}")
                passed = 0
                first_verdict = "accepted"
                first_stderr = ""
                first_compile = ""
                first_actual = ""
                first_expected = ""
                for stdin_data, expected in target_fam.tests:
                    st, out, err, comp = await _run_judge0_case(
                        client,
                        sem,
                        base_url=base_url,
                        headers=headers,
                        language_id=target_lang_id,
                        source_code=buggy_code,
                        stdin_data=stdin_data,
                    )
                    if st == "infrastructure_error":
                        return None, {
                            "family_id": target_fam.family_id,
                            "mutation": mut_name,
                            "reason": f"infrastructure_error: {err or 'Judge0 internal failure'}",
                        }
                    if st == "ok" and out == expected.strip():
                        passed += 1
                        continue
                    if first_verdict == "accepted":
                        if st == "compilation_error":
                            first_verdict = "compilation_error"
                            first_compile = comp[:800]
                        elif st == "runtime_error":
                            first_verdict = "runtime_error"
                            first_stderr = err[:800]
                        elif st == "time_limit_exceeded":
                            first_verdict = "time_limit_exceeded"
                            first_stderr = err[:800]
                        else:
                            first_verdict = "wrong_answer"
                            first_actual = out[:300]
                            first_expected = expected.strip()[:300]
                    if first_verdict == "compilation_error":
                        break
                if (
                    passed == len(target_fam.tests)
                    or first_verdict == "time_limit_exceeded"
                ):
                    return None, {
                        "family_id": target_fam.family_id,
                        "mutation": mut_name,
                        "reason": f"verdict={first_verdict}, passed={passed}/{len(target_fam.tests)}",
                    }
                return {
                    "sample_id": f"{target_fam.family_id}__{mut_name}",
                    "program_family": target_fam.family_id,
                    "language_slug": target_fam.language_slug,
                    "topic": target_fam.topic,
                    "mutation": mut_name,
                    "label": label,
                    "source_code": buggy_code,
                    "verdict": first_verdict,
                    "stderr": first_stderr,
                    "compile_output": first_compile,
                    "stdout_actual": first_actual,
                    "stdout_expected": first_expected,
                    "passed_tests": passed,
                    "total_tests": len(target_fam.tests),
                    "data_origin": "controlled_synthetic",
                    "license": "MIT-ThinkFirst-Internal",
                    "review_status": "execution_validated",
                }, None

            mut_outcomes = await asyncio.gather(
                *[
                    _eval_mut(fam, lang_id, m, lbl, code)
                    for m, lbl, code in fam.mutations
                ]
            )
            for row, drop in mut_outcomes:
                if row is not None:
                    rows.append(row)
                if drop is not None:
                    dropped.append(drop)

    return rows, dropped


async def generate_all_multilang_datasets(output_dir: Path) -> dict[str, Any]:
    env_vals = _read_backend_env()
    raw_base_url = (
        os.environ.get("JUDGE0_BASE_URL")
        or env_vals.get("JUDGE0_BASE_URL")
        or "http://127.0.0.1:2359"
    )
    auth_token = (
        os.environ.get("JUDGE0_AUTH_TOKEN") or env_vals.get("JUDGE0_AUTH_TOKEN") or ""
    ).strip()
    base_url, headers = resolve_judge0_connection(raw_base_url, auth_token)

    output_dir.mkdir(parents=True, exist_ok=True)
    builders = {
        "javascript": _build_js_families,
        "c": _build_c_families,
        "cpp": _build_cpp_families,
        "java": _build_java_families,
    }
    summaries: dict[str, Any] = {}
    for lang, fn in builders.items():
        fams = fn()
        rows, dropped = await _validate_language_families(
            fams, base_url=base_url, headers=headers
        )
        if not rows:
            summaries[lang] = {
                "dataset_version": f"{lang}_errors_v1",
                "language_slug": lang,
                "total_families": len(fams),
                "validated_samples": 0,
                "dropped_samples": len(dropped),
                "skipped_write": True,
                "reason": "No validated rows produced; preserved existing dataset and metadata unchanged.",
                "dropped_details": dropped,
            }
            continue
        df = pd.DataFrame(rows)
        csv_path = output_dir / f"{lang}_errors_v1.csv"
        df.to_csv(csv_path, index=False)
        meta = {
            "dataset_version": f"{lang}_errors_v1",
            "language_slug": lang,
            "data_origin": "controlled_synthetic",
            "license": "MIT-ThinkFirst-Internal",
            "execution_sandbox": "isolated_docker_judge0_ce",
            "total_families": len(fams),
            "validated_samples": len(df),
            "dropped_samples": len(dropped),
            "class_distribution": {
                str(k): int(v)
                for k, v in df["label"].value_counts().sort_index().items()
            },
            "dropped_details": dropped,
        }
        (output_dir / f"{lang}_errors_v1_metadata.json").write_text(
            json.dumps(meta, indent=2), encoding="utf-8"
        )
        summaries[lang] = meta
    return summaries


if __name__ == "__main__":
    out = REPO_ROOT / "ml" / "datasets"
    print(json.dumps(asyncio.run(generate_all_multilang_datasets(out)), indent=2))
