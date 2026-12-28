import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Geen feeds ophalen: ook het expliciete urenvenster moet de uitvoer kunnen bouwen.
const controle = spawnSync("python3", ["-c", `
import contextlib, io, json, runpy, sys
sys.path.insert(0, "scripts/pipeline")
m = runpy.run_path("scripts/pipeline/filmpjes.py", run_name="controle")
m["main"].__globals__["YT_NIEUWS"] = {}
m["main"].__globals__["YT_POLITIEK"] = {}
for args in [[], ["--uren", "24"], ["--uren", "24", "--filmpjes"]]:
    sys.argv = ["filmpjes.py"] + args
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        m["main"]()
    assert json.loads(out.getvalue())["filmpjes"] == []
`], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
assert.equal(controle.status, 0, controle.stderr);
