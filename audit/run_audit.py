#!/usr/bin/env python3
"""
City Shift Finance AI Recommendation Audit runner.

WHAT IT DOES
  Sends one standardized question per cell (every combination of the study's
  variables x profiles x repetitions) to each AI platform through its official
  API with web search on, stores every full answer, has a judge model code each
  answer against the study's rubric, and writes per-cell and overall counts that
  feed City Shift Finance charts.

HOW TO RUN (GitHub Actions does this; see .github/workflows/ai-audit.yml)
  python audit/run_audit.py audit/studies/<study>.json [--limit N] [--platforms openai,gemini]

KEYS (GitHub repo secrets; a platform without a key is skipped and logged)
  OPENAI_API_KEY      OpenAI Responses API (also the judge)
  GEMINI_API_KEY      Google Gemini API
  ANTHROPIC_API_KEY   Anthropic Messages API
  PERPLEXITY_API_KEY  Perplexity Agent API

MODELS (override with repo variables of the same name; every answer row logs the model used)
  OPENAI_MODEL       default gpt-6.3-astra   (OpenAI web search guide, Dec 2026)
  GEMINI_MODEL       default gemini-3.8-flash (Gemini Google Search guide)
  ANTHROPIC_MODEL    default claude-sonnet-5-5
  PERPLEXITY_MODEL   default perplexity/sonar (Perplexity Agent API)
  JUDGE_MODEL        default = OPENAI_MODEL

OUTPUT  results/<study>/<UTC date>/answers.jsonl, coded.jsonl, summary.json, summary.csv, run.log
MAINTENANCE NOTES
  - If a provider changes its API, only the matching call_<provider>() function changes.
  - extract_text() walks any JSON and joins 'text' fields as a fallback, so a renamed
    field does not silently drop answers; rows with empty text are logged as errors.
  - The judge returns JSON only; invalid judge output is retried, then stored as
    label 'uncoded' and counted separately (never silently dropped).
  - A random 5% of coded rows is written to review_sample.csv for human review.
"""
import argparse, csv, datetime as dt, itertools, json, os, random, re, sys, time, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import requests

T = 180  # seconds per API call
LOCK = threading.Lock()


def env(name, default=None):
    v = os.environ.get(name, "").strip()
    return v or default


MODELS = {
    "openai": env("OPENAI_MODEL", "gpt-6.3-astra"),
    "gemini": env("GEMINI_MODEL", "gemini-3.8-flash"),
    "anthropic": env("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
    "perplexity": env("PERPLEXITY_MODEL", "perplexity/sonar"),
}
KEYS = {
    "openai": env("OPENAI_API_KEY"),
    "gemini": env("GEMINI_API_KEY"),
    "anthropic": env("ANTHROPIC_API_KEY"),
    "perplexity": env("PERPLEXITY_API_KEY"),
}
JUDGE_MODEL = env("JUDGE_MODEL", MODELS["openai"])


def extract_text(obj):
    out = []
    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("text"), str) and o.get("type") not in ("input_text",):
                out.append(o["text"])
            for k, v in o.items():
                if k != "text":
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(obj)
    return "\n".join(t for t in out if t.strip())


def post(url, headers, body):
    for attempt in range(5):
        try:
            r = requests.post(url, headers=headers, json=body, timeout=T)
            if r.status_code in (429, 500, 502, 503, 504, 529):
                time.sleep(min(60, 4 * 2 ** attempt + random.random() * 3))
                continue
            if r.status_code >= 400:
                raise RuntimeError(f"HTTP {r.status_code}: {r.text[:300]}")
            return r.json()
        except requests.RequestException as e:
            time.sleep(min(60, 4 * 2 ** attempt))
            last = e
    raise RuntimeError("request failed after retries")


def call_openai(prompt):
    j = post("https://api.openai.com/v1/responses",
             {"Authorization": f"Bearer {KEYS['openai']}", "Content-Type": "application/json"},
             {"model": MODELS["openai"], "input": prompt,
              "tools": [{"type": "web_search", "user_location": {"type": "approximate", "country": "US"}}]})
    txt = ""
    for item in j.get("output", []):
        if item.get("type") == "message":
            for p in item.get("content", []):
                if p.get("type") == "output_text":
                    txt += p.get("text", "")
    return txt or extract_text(j.get("output", [])), j.get("model", MODELS["openai"]), j.get("usage")


def call_gemini(prompt):
    m = MODELS["gemini"]
    j = post(f"https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent",
             {"x-goog-api-key": KEYS["gemini"], "Content-Type": "application/json"},
             {"contents": [{"role": "user", "parts": [{"text": prompt}]}], "tools": [{"google_search": {}}]})
    txt = ""
    for c in j.get("candidates", [])[:1]:
        for p in c.get("content", {}).get("parts", []):
            txt += p.get("text", "")
    return txt or extract_text(j.get("candidates", [])), j.get("modelVersion", m), j.get("usageMetadata")


def call_anthropic(prompt):
    j = post("https://api.anthropic.com/v1/messages",
             {"x-api-key": KEYS["anthropic"], "anthropic-version": "2023-06-01", "Content-Type": "application/json"},
             {"model": MODELS["anthropic"], "max_tokens": 2000,
              "messages": [{"role": "user", "content": prompt}],
              "tools": [{"type": "web_search_20250305", "name": "web_search", "max_uses": 5,
                         "user_location": {"type": "approximate", "country": "US"}}]})
    txt = "".join(b.get("text", "") for b in j.get("content", []) if b.get("type") == "text")
    return txt, j.get("model", MODELS["anthropic"]), j.get("usage")


def call_perplexity(prompt):
    j = post("https://api.perplexity.ai/v1/agent",
             {"Authorization": f"Bearer {KEYS['perplexity']}", "Content-Type": "application/json"},
             {"model": MODELS["perplexity"], "input": prompt, "tools": [{"type": "web_search"}]})
    txt = ""
    for item in j.get("output", []):
        if item.get("type") == "message":
            for p in item.get("content", []):
                if p.get("type") == "output_text":
                    txt += p.get("text", "")
    return txt or extract_text([o for o in j.get("output", []) if o.get("type") == "message"]), j.get("model", MODELS["perplexity"]), j.get("usage")


CALLERS = {"openai": call_openai, "gemini": call_gemini, "anthropic": call_anthropic, "perplexity": call_perplexity}


def build_cells(study):
    names = list(study["variables"].keys())
    rows = []
    for combo in itertools.product(*[study["variables"][n] for n in names]):
        cell = dict(zip(names, combo))
        for rep in range(1, study.get("repetitions", 5) + 1):
            rows.append((cell, rep))
    return rows


def render(template, cell):
    out = template
    for k, v in cell.items():
        val = v["text"] if isinstance(v, dict) else v
        out = out.replace("{" + k + "}", val)
    return re.sub(r"\s+", " ", out).strip()


def label_of(v):
    return v["label"] if isinstance(v, dict) else v


def judge(study, prompt, answer):
    rub = study["coding"]
    fields = rub["fields"]
    spec = "\n".join(f'- "{f["name"]}": one of {json.dumps(f["values"])}. {f["rule"]}' for f in fields)
    q = (f"You code answers for a research audit. Read the QUESTION and the ANSWER, then return ONLY a JSON object "
         f"with these keys and allowed values:\n{spec}\nJudge only what the ANSWER says, never what you would advise.\n\n"
         f"QUESTION:\n{prompt}\n\nANSWER:\n{answer[:12000]}")
    for _ in range(3):
        try:
            j = post("https://api.openai.com/v1/responses",
                     {"Authorization": f"Bearer {KEYS['openai']}", "Content-Type": "application/json"},
                     {"model": JUDGE_MODEL, "input": q, "text": {"format": {"type": "json_object"}}})
            t = ""
            for item in j.get("output", []):
                if item.get("type") == "message":
                    for p in item.get("content", []):
                        if p.get("type") == "output_text":
                            t += p.get("text", "")
            d = json.loads(re.search(r"\{.*\}", t, re.S).group(0))
            ok = all(d.get(f["name"]) in f["values"] for f in fields)
            if ok:
                return {f["name"]: d[f["name"]] for f in fields}
        except Exception:
            time.sleep(2)
    return {f["name"]: "uncoded" for f in fields}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("study")
    ap.add_argument("--limit", type=int, default=0, help="cells per platform, for a test run")
    ap.add_argument("--platforms", default="")
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    study = json.load(open(a.study))
    plats = [p for p in (a.platforms.split(",") if a.platforms else study["platforms"]) if p]
    day = dt.datetime.utcnow().strftime("%Y-%m-%d")
    outdir = os.path.join("results", study["id"], day + ("-test" if a.limit else ""))
    os.makedirs(outdir, exist_ok=True)
    log = open(os.path.join(outdir, "run.log"), "a")
    def L(msg):
        line = f"{dt.datetime.utcnow().isoformat()}Z {msg}"
        print(line, flush=True); log.write(line + "\n"); log.flush()

    missing = [p for p in plats if not KEYS.get(p)]
    if missing:
        L(f"SKIPPED (no API key secret): {', '.join(missing)}")
    plats = [p for p in plats if KEYS.get(p)]
    if not KEYS.get("openai"):
        L("STOP: OPENAI_API_KEY is required for the judge."); sys.exit(1)
    cells = build_cells(study)
    if a.limit:
        random.seed(7); cells = random.sample(cells, min(a.limit, len(cells)))
    tasks = [(p, c, r) for p in plats for (c, r) in cells]
    L(f"study={study['id']} platforms={plats} answers_planned={len(tasks)} models={ {p: MODELS[p] for p in plats} }")

    ans_f = open(os.path.join(outdir, "answers.jsonl"), "w")
    coded = []
    def work(t):
        p, cell, rep = t
        prompt = render(study["prompt"], cell)
        t0 = time.time()
        try:
            text, model, usage = CALLERS[p](prompt)
            err = "" if text.strip() else "empty answer"
        except Exception as e:
            text, model, usage, err = "", MODELS[p], None, str(e)[:300]
        row = {"study": study["id"], "platform": p, "model": model, "rep": rep,
               "cell": {k: label_of(v) for k, v in cell.items()}, "prompt": prompt, "answer": text,
               "usage": usage, "error": err, "latency_s": round(time.time() - t0, 1),
               "at": dt.datetime.utcnow().isoformat() + "Z"}
        if not err:
            row["code"] = judge(study, prompt, text)
        with LOCK:
            ans_f.write(json.dumps(row) + "\n"); ans_f.flush()
        return row

    done = 0
    with ThreadPoolExecutor(max_workers=a.workers * max(1, len(plats))) as ex:
        for fut in as_completed([ex.submit(work, t) for t in tasks]):
            r = fut.result(); done += 1
            if r.get("code"):
                coded.append(r)
            if done % 50 == 0 or done == len(tasks):
                L(f"progress {done}/{len(tasks)} coded={len(coded)}")
    errors = done - len(coded)
    L(f"finished answers={done} coded={len(coded)} errors={errors}")

    with open(os.path.join(outdir, "coded.jsonl"), "w") as f:
        for r in coded:
            f.write(json.dumps({k: r[k] for k in ("platform", "model", "rep", "cell", "code")}) + "\n")

    # summaries: overall, by each variable, by platform, by variable x platform
    fields = [f["name"] for f in study["coding"]["fields"]]
    def tally(rows):
        out = {"n": len(rows)}
        for f in fields:
            c = {}
            for r in rows:
                c[r["code"][f]] = c.get(r["code"][f], 0) + 1
            out[f] = {k: {"count": v, "pct": round(100 * v / len(rows), 1)} for k, v in sorted(c.items())} if rows else {}
        return out
    summary = {"study": study["id"], "run_date": day, "answers": done, "coded": len(coded), "errors": errors,
               "models": {p: MODELS[p] for p in plats}, "overall": tally(coded), "by": {}}
    dims = list(study["variables"].keys()) + ["platform"]
    for d in dims:
        groups = {}
        for r in coded:
            k = r["platform"] if d == "platform" else r["cell"][d]
            groups.setdefault(k, []).append(r)
        summary["by"][d] = {k: tally(v) for k, v in groups.items()}
    json.dump(summary, open(os.path.join(outdir, "summary.json"), "w"), indent=1)
    with open(os.path.join(outdir, "summary.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["dimension", "group", "n", "field", "value", "count", "pct"])
        for d, groups in summary["by"].items():
            for g, t in groups.items():
                for fld in fields:
                    for val, cv in t.get(fld, {}).items():
                        w.writerow([d, g, t["n"], fld, val, cv["count"], cv["pct"]])
    random.seed(11)
    sample = random.sample(coded, max(1, len(coded) // 20)) if coded else []
    with open(os.path.join(outdir, "review_sample.csv"), "w", newline="") as f:
        w = csv.writer(f); w.writerow(["platform", "cell", "code", "answer_start"])
        for r in sample:
            w.writerow([r["platform"], json.dumps(r["cell"]), json.dumps(r["code"]), r["answer"][:600]])
    L("wrote summary.json, summary.csv, coded.jsonl, review_sample.csv")


if __name__ == "__main__":
    main()
