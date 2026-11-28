"""Pure-Python multi-language feature extraction for JS, C, C++, and Java error diagnosis.

Zero train/serve skew: uses deterministic compiler/runtime diagnostic patterns,
structural source-code cues, and output-delta features without external parsers.
"""

from __future__ import annotations

import re

from ml.preprocessing.features import ExecutionSample, _extract_output_cues

_DIAG_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "diag_syntax_error",
        re.compile(
            r"syntaxerror|expected\s+['\";,)}]|before\s+['\"]|';'\s+expected|not a statement|illegal start",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_reference_or_undeclared",
        re.compile(
            r"referenceerror|undeclared|was not declared|cannot find symbol",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_type_error",
        re.compile(
            r"typeerror|incompatible types|invalid operands|cannot convert",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_sigsegv_or_oob",
        re.compile(
            r"sigsegv|segmentation fault|out_of_range|arrayindexoutofbounds|stringindexoutofbounds|indexoutofbounds",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_sigfpe_or_arith",
        re.compile(
            r"sigfpe|floating point|arithmeticexception|division by zero|/ by zero",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_null_pointer",
        re.compile(
            r"nullpointerexception|cannot read propert|of undefined|of null",
            re.IGNORECASE,
        ),
    ),
    (
        "diag_missing_return",
        re.compile(
            r"missing return statement|control reaches end of non-void", re.IGNORECASE
        ),
    ),
    (
        "diag_uninitialized",
        re.compile(r"might not have been initialized|uninitialized", re.IGNORECASE),
    ),
)


def extract_multilang_cues(
    source_code: str, language_slug: str, stderr: str, compile_output: str
) -> list[str]:
    cues: list[str] = [f"lang_{language_slug}"]
    diag_text = f"{compile_output}\n{stderr}"
    for name, pat in _DIAG_PATTERNS:
        if pat.search(diag_text):
            cues.append(name)

    src = source_code
    src_l = src.lower()

    # Loop boundary patterns
    if re.search(r"for\s*\([^)]*<\s*[a-zA-Z0-9_.\(\)]+\s*-\s*1", src):
        cues.append("for_stop_minus_one")
    if re.search(r"for\s*\([^)]*<=\s*[a-zA-Z0-9_.\(\)]*(length|size\(\)|len)", src_l):
        cues.append("for_lte_length_oob")
    if re.search(r"for\s*\([^)]*<\s*[a-zA-Z0-9_.\(\)]+\s*\+\s*1", src):
        cues.append("for_stop_plus_one")
    if re.search(r"for\s*\([^;]*=\s*1\s*;", src):
        cues.append("for_starts_at_one")
    if re.search(r"for\s*\([^;]*=\s*a\s*;\s*[a-z]\s*<\s*b\s*;", src):
        cues.append("for_exclusive_range_ab")
    if re.search(r"for\s*\([^;]*=\s*a\s*;\s*[a-z]\s*<=\s*b\s*;", src):
        cues.append("for_inclusive_range_ab")

    # Indexing patterns
    if re.search(r"\[\s*[a-zA-Z0-9_]+\s*\+\s*1\s*\]", src):
        cues.append("index_plus_one")
    if re.search(r"\[\s*[a-zA-Z0-9_]+\.(length|size\(\))\s*\]", src_l):
        cues.append("index_at_length_oob")
    if re.search(r"\[1\]", src):
        cues.append("index_const_one")

    # Initialization patterns
    if re.search(
        r"\b(best|max|maximum|low|min|minimum|prod|product|ans)\s*=\s*0\b", src_l
    ):
        cues.append("init_zero_extremum_or_prod")
    if re.search(r"\b(sum|total|count|cnt)\s*=\s*1\b", src_l):
        cues.append("init_one_accumulator")
    if re.search(
        r"\b(int|long|double)\s+(sum|total|count|cnt|prod|best|ans)\s*;", src_l
    ):
        cues.append("c_uninitialized_local")

    # Conditional patterns
    if "if" in src_l:
        cues.append("has_if")
        if re.search(r"if\s*\([^)]*!=\s*0", src):
            cues.append("if_neq_zero")
        if re.search(r"if\s*\([^)]*==\s*0", src):
            cues.append("if_eq_zero")
        if re.search(r"if\s*\([^)]*&&", src):
            cues.append("if_bool_and")
        if re.search(r"if\s*\([^)]*\|\|", src):
            cues.append("if_bool_or")
        if re.search(r"if\s*\([^)]*>=", src):
            cues.append("if_cmp_gte")
        if re.search(r"if\s*\([^)]*<=", src):
            cues.append("if_cmp_lte")
        if re.search(r"if\s*\([^)]*[^<>=!]=[^=]", src):
            cues.append("if_assignment_in_cond")
        if re.search(r"if\s*\([^)]*(best|max|largest)[^)]*<", src_l) or re.search(
            r"if\s*\([^)]*<\s*(best|max|largest)", src_l
        ):
            cues.append("if_max_uses_lt")
        if re.search(r"if\s*\([^)]*(min|low|small)[^)]*>", src_l) or re.search(
            r"if\s*\([^)]*>\s*(min|low|small)", src_l
        ):
            cues.append("if_min_uses_gt")

    # Function return patterns
    fn_matches = re.findall(
        r"\b(function\s+\w+|static\s+\w+\s+\w+\s*\(|(int|long|bool|double)\s+(?!main\b)\w+\s*\()",
        src,
    )
    ret_matches = re.findall(r"\breturn\b", src)
    if fn_matches and len(ret_matches) <= (1 if language_slug in ("c", "cpp") else 0):
        cues.append("helper_missing_return")
    if re.search(r"(for|while)\s*\([^)]*\)\s*\{[^{}]*\breturn\b", src, re.DOTALL):
        cues.append("return_inside_loop")

    # Arithmetic / logic cues
    if "+= 1" in src or "++" in src:
        cues.append("has_increment")
    if "-=" in src:
        cues.append("has_sub_assign")
    if "*=" in src:
        cues.append("has_mul_assign")

    return cues


def build_multilang_feature_document(
    sample: ExecutionSample, language_slug: str
) -> str:
    lang_cues = extract_multilang_cues(
        sample.source_code, language_slug, sample.stderr, sample.compile_output
    )
    out_cues = _extract_output_cues(sample.stdout_actual, sample.stdout_expected)
    act_s = sample.stdout_actual.strip().lower()
    if act_s == "undefined":
        out_cues.append("output_is_undefined")
    if act_s == "nan":
        out_cues.append("output_is_nan")

    pass_ratio = "pass_none"
    if sample.total_tests > 0:
        if sample.passed_tests == sample.total_tests:
            pass_ratio = "pass_all"
        elif sample.passed_tests > 0:
            pass_ratio = "pass_partial"

    signals = [f"verdict_{sample.verdict}", pass_ratio, *lang_cues, *out_cues]
    weighted = " ".join(signals * 2)
    return (
        f"{weighted}\n"
        f"STDERR: {sample.stderr[:400]}\n"
        f"COMPILE: {sample.compile_output[:400]}\n"
        f"CODE:\n{sample.source_code}"
    )
